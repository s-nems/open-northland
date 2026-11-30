import glueUrl from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js?url';
import wasmUrl from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?url';
import wrapperUrl from '@browsermt/bergamot-translator/worker/translator-worker.js?url';
import type { Language } from '@open-northland/data';
import { diag } from '../diag/index.js';
import { TRANSLATE_MODELS } from './model-files.js';
import { fetchModelFile } from './model-store.js';
import { type TranslateRoute, translateRoute } from './pairs.js';

/**
 * The main-thread client of the Bergamot worker. It gathers the pinned model files a route needs,
 * loads them into the engine and answers batch translations; the texts never leave the device.
 */

export interface MapTextTranslator {
  /**
   * The translations of `texts`, same order, from `from` into `to`. Rejects when no pinned model
   * chain answers the pair, or when a download or the engine failed; a failure also rejects every
   * batch waiting behind it, so one dead server is asked once, not once per batch.
   */
  translate(texts: readonly string[], from: Language, to: Language): Promise<readonly string[]>;
  /** Nobody reads translations now: the engine stops when its queue is empty instead of idling. */
  release(): void;
}

export interface MapTextTranslatorOptions {
  /** How long the engine idles with an empty queue before its worker and models are freed. */
  readonly idleShutdownMs?: number;
}

/** The engine's workspace is measured in hundreds of megabytes, so it does not outlive its use. */
const DEFAULT_IDLE_SHUTDOWN_MS = 60_000;

/**
 * How many models one worker holds. The wasm heap never shrinks and a model's first translation
 * costs it roughly half a gigabyte (measured against the pinned build); a fourth model aborts the
 * engine. Two cover one pivoted route, and a freed model's memory serves the next load.
 */
const MAX_LOADED_MODELS = 2;

interface PendingCall {
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
}

/** One worker and what it holds; a session that closed never answers again. */
interface Session {
  readonly worker: Worker;
  readonly calls: Map<number, PendingCall>;
  /** The pairs in the engine, least recently used first. */
  readonly loaded: string[];
  ready: Promise<unknown> | null;
  closed: boolean;
}

interface Job {
  readonly route: TranslateRoute;
  readonly texts: readonly string[];
  readonly resolve: (texts: readonly string[]) => void;
  readonly reject: (error: Error) => void;
}

/** The engine's `{from, to}` for a registry pair id such as `en-zh_hant`. */
function directionOf(pair: string): { readonly from: string; readonly to: string } {
  const dash = pair.indexOf('-');
  return { from: pair.slice(0, dash), to: pair.slice(dash + 1) };
}

/** The engine's answer to a `translate` call, one text per request text, or null when malformed. */
function translatedTexts(reply: unknown, count: number): readonly string[] | null {
  if (!Array.isArray(reply) || reply.length !== count) return null;
  const texts: string[] = [];
  for (const item of reply as readonly unknown[]) {
    const target = typeof item === 'object' && item !== null && 'target' in item ? item.target : null;
    const text = typeof target === 'object' && target !== null && 'text' in target ? target.text : null;
    if (typeof text !== 'string') return null;
    texts.push(text);
  }
  return texts;
}

const errorOf = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)));

export function createMapTextTranslator(options: MapTextTranslatorOptions = {}): MapTextTranslator {
  const idleShutdownMs = options.idleShutdownMs ?? DEFAULT_IDLE_SHUTDOWN_MS;
  let session: Session | null = null;
  let callSerial = 0;
  /** Batches run one at a time: the engine holds one workspace per model. */
  const queue: Job[] = [];
  let running = false;
  let released = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const close = (closing: Session, why: Error): void => {
    if (closing.closed) return;
    closing.closed = true;
    closing.worker.terminate();
    for (const call of closing.calls.values()) call.reject(why);
    closing.calls.clear();
    if (session === closing) session = null;
  };

  const open = (): Session => {
    const worker = new Worker(new URL('./bergamot-worker.ts', import.meta.url));
    const opened: Session = { worker, calls: new Map(), loaded: [], ready: null, closed: false };
    worker.addEventListener('message', ({ data }: MessageEvent) => {
      const reply = data as { id: number; result?: unknown; error?: { message?: string } };
      const call = opened.calls.get(reply.id);
      if (call === undefined) return;
      opened.calls.delete(reply.id);
      if (reply.error !== undefined) call.reject(new Error(reply.error.message ?? 'bergamot worker error'));
      else call.resolve(reply.result);
    });
    worker.addEventListener('error', (event: ErrorEvent) => {
      close(opened, new Error(`bergamot worker crashed: ${event.message || 'unknown error'}`));
    });
    return opened;
  };

  const call = (
    on: Session,
    name: string,
    args: unknown[],
    transfer: Transferable[] = [],
  ): Promise<unknown> => {
    if (on.closed) return Promise.reject(new Error('bergamot worker closed'));
    const id = ++callSerial;
    return new Promise((resolve, reject) => {
      on.calls.set(id, { resolve, reject });
      on.worker.postMessage({ id, name, args }, transfer);
    });
  };

  /** The bootstrap carries the hashed asset URLs the package's wrapper cannot resolve itself. */
  const ready = (on: Session): Promise<unknown> => {
    on.ready ??= call(on, 'bootstrap', [{ glueUrl, wrapperUrl, wasmUrl }]).then(() =>
      call(on, 'initialize', [{ cacheSize: 0 }]),
    );
    return on.ready;
  };

  /** Loads the route's models, freeing the least recently used others first. Every file is in hand
   *  before the engine changes, so a failed download leaves the loaded models alone. */
  const loadRoute = async (on: Session, route: TranslateRoute): Promise<void> => {
    const missing = route.pairs.filter((pair) => !on.loaded.includes(pair));
    const files = await Promise.all(
      missing.map(async (pair) => {
        const model = TRANSLATE_MODELS[pair];
        if (model === undefined) throw new Error(`no pinned model for ${pair}`);
        const [weights, shortlist, vocabs] = await Promise.all([
          fetchModelFile(model.model),
          fetchModelFile(model.shortlist),
          Promise.all(model.vocabs.map(fetchModelFile)),
        ]);
        return { pair, weights, shortlist, vocabs };
      }),
    );
    await ready(on);
    while (on.loaded.length + missing.length > MAX_LOADED_MODELS) {
      const victim = on.loaded.find((pair) => !route.pairs.includes(pair));
      if (victim === undefined) break;
      on.loaded.splice(on.loaded.indexOf(victim), 1);
      await call(on, 'freeTranslationModel', [directionOf(victim)]);
    }
    for (const { pair, weights, shortlist, vocabs } of files) {
      await call(
        on,
        'loadTranslationModel',
        [directionOf(pair), { model: weights, shortlist, vocabs }],
        [weights, shortlist, ...vocabs],
      );
      on.loaded.push(pair);
    }
    for (const pair of route.pairs) {
      on.loaded.splice(on.loaded.indexOf(pair), 1);
      on.loaded.push(pair);
    }
  };

  const run = async (on: Session, job: Job): Promise<readonly string[]> => {
    await loadRoute(on, job.route);
    const reply = await call(on, 'translate', [
      { models: job.route.pairs.map(directionOf), texts: job.texts.map((text) => ({ text, html: false })) },
    ]);
    const texts = translatedTexts(reply, job.texts.length);
    if (texts === null) throw new Error('the engine answered a malformed batch');
    return texts;
  };

  const stopIdleTimer = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  };

  const shutDownIdle = (): void => {
    stopIdleTimer();
    if (session === null) return;
    diag.info('translate', 'freeing the idle translation engine');
    close(session, new Error('bergamot worker closed'));
  };

  const drain = async (): Promise<void> => {
    if (running) return;
    running = true;
    stopIdleTimer();
    for (let job = queue[0]; job !== undefined; job = queue[0]) {
      session ??= open();
      const on = session;
      try {
        const texts = await run(on, job);
        queue.shift();
        job.resolve(texts);
      } catch (cause) {
        const error = errorOf(cause);
        diag.warn('translate', `translating ${job.route.from} to ${job.route.to} failed: ${error.message}`);
        // The engine's state is unknown after a failed call; the next batch starts a fresh worker.
        close(on, error);
        for (const failed of queue.splice(0)) failed.reject(error);
      }
    }
    running = false;
    if (released) shutDownIdle();
    else idleTimer = setTimeout(shutDownIdle, idleShutdownMs);
  };

  return {
    translate(texts, from, to) {
      if (texts.length === 0) return Promise.resolve([]);
      const route = translateRoute(from, to);
      if (route === null) return Promise.reject(new Error(`no translation model for ${from} to ${to}`));
      released = false;
      return new Promise((resolve, reject) => {
        queue.push({ route, texts, resolve, reject });
        void drain();
      });
    },
    release() {
      released = true;
      if (!running) shutDownIdle();
    },
  };
}

/** The one engine the menu and the game share, so the models load once per use. */
export const mapTextTranslator: MapTextTranslator = createMapTextTranslator();
