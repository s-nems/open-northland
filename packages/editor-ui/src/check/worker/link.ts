import type { Finding } from '@open-northland/editor/check';
import { changesOf, type MapModel, postedMap, trackLaneBoxes } from '@open-northland/editor/model';
import { diag } from '@open-northland/platform/log';
import { recordSettleTiming } from '../../view/settle-timings.js';
import type { CheckRequest, CheckResponse, WorkerCheckContent } from './protocol.js';

/** The page's end of the check worker. */
export interface CheckLink {
  post(request: CheckRequest): void;
  /** `receive` takes each answer; `failed` is told once when the worker died. */
  listen(receive: (response: CheckResponse) => void, failed: (error: Error) => void): void;
  close(): void;
}

/** The game's stages and the checks of the ground over the open map, read in the check worker. */
export interface GameStageCheck {
  /** The findings of the last answer; none before the first. */
  readonly findings: readonly Finding[];
  /** The model's generation the last answer read; null before the first. */
  readonly checkedAt: number | null;
  /** At least how many more findings the last answer's stages found past the most a result lists. */
  readonly omitted: number;
  /** Whether the last check did not run: the worker could not start, could not be posted to, failed
   *  or died. The findings stay those of the last answer. */
  readonly failed: boolean;
  /** Asks for the map as it stands now and resolves once that answer is in, or failed. */
  check(): Promise<void>;
  dispose(): void;
}

/** How long the map rests after a check before its worker ends, letting its copy of the map go: an
 *  editor design value. The next check starts a worker with the map as it stands. */
export const CHECK_WORKER_REST_MS = 60_000;

/**
 * The game's stages and the checks of the ground over `model` against `content`, off the page's
 * thread. Each request posts only what changed since the one before, a lane as the rows it changed in,
 * and a worker that died, or ended once the map rested {@link CHECK_WORKER_REST_MS}, is started again
 * with the map as it stands. A check that cannot run leaves the editor as it was: it keeps the last
 * findings and says it failed.
 */
export function createGameStageCheck(
  model: MapModel,
  content: WorkerCheckContent,
  connect: () => CheckLink,
): GameStageCheck {
  let link: CheckLink | null = null;
  let postedAt = 0;
  let nextId = 0;
  let findings: readonly Finding[] = [];
  let checkedAt: number | null = null;
  let omitted = 0;
  let failed = false;
  /** Each check asked for and not yet answered: the generation it reads, its settle, and when it was
   *  asked, how long its post took and whether it started the worker, for its settle timing. */
  const pending = new Map<
    number,
    {
      readonly at: number;
      readonly settle: () => void;
      readonly askedAt: number;
      postMs: number;
      readonly opened: boolean;
    }
  >();
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** The boxes the lanes changed in since the last post, which the next one sends as rows. */
  const boxes = trackLaneBoxes(model);

  /** End the worker once the map has rested with no check asked for. */
  const rest = (): void => {
    clearTimeout(resting);
    resting = setTimeout(() => {
      if (pending.size > 0) return;
      link?.close();
      link = null;
    }, CHECK_WORKER_REST_MS);
  };

  const connected = (): CheckLink => {
    if (link !== null) return link;
    const opened = connect();
    link = opened;
    opened.listen(
      (response) => {
        const waiting = pending.get(response.id);
        pending.delete(response.id);
        if (waiting === undefined) return;
        failed = response.kind === 'failed';
        if (response.kind === 'checked') {
          ({ findings, omitted } = response);
          checkedAt = waiting.at;
          const { askedAt, postMs, opened } = waiting;
          recordSettleTiming({ kind: 'check', askedAt, postMs, opened, answeredAt: performance.now() });
        } else diag.warn('content', 'the map check failed', { message: response.message });
        waiting.settle();
        if (pending.size === 0) rest();
      },
      (error) => {
        diag.warn('content', 'the map check worker died', { message: error.message });
        failed = true;
        if (link === opened) link = null;
        opened.close();
        for (const { settle } of pending.values()) settle();
        pending.clear();
      },
    );
    opened.post({ kind: 'open', map: postedMap(model), content });
    postedAt = model.generation;
    boxes.take();
    return opened;
  };

  return {
    get findings() {
      return findings;
    },
    get checkedAt() {
      return checkedAt;
    },
    get omitted() {
      return omitted;
    },
    get failed() {
      return failed;
    },
    check() {
      const id = nextId++;
      const at = model.generation;
      clearTimeout(resting);
      return new Promise((resolve) => {
        try {
          const askedAt = performance.now();
          const started = link === null;
          const opened = connected();
          const changes = changesOf(model, model.edited(postedAt), undefined, boxes.take());
          // Set before the post, which a link may answer at once.
          const waiting = { at, settle: resolve, askedAt, postMs: 0, opened: started };
          pending.set(id, waiting);
          opened.post({ kind: 'check', id, changes });
          waiting.postMs = performance.now() - askedAt;
          postedAt = at;
        } catch (error) {
          // A build whose worker the host dropped, or a post the browser refused: the checks the
          // closed link held end with it, and the next check starts a worker with the map as it stands.
          diag.warn('content', 'the map check did not run', { error: String(error) });
          link?.close();
          link = null;
          failed = true;
          for (const { settle } of pending.values()) settle();
          pending.clear();
          resolve();
        }
      });
    },
    dispose() {
      boxes.dispose();
      clearTimeout(resting);
      link?.close();
      link = null;
      for (const { settle } of pending.values()) settle();
      pending.clear();
    },
  };
}

/** A check worker of this page. */
export function workerCheckLink(): CheckLink {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return {
    post: (request) => worker.postMessage(request),
    listen(receive, failed) {
      worker.onmessage = (event: MessageEvent<CheckResponse>) => receive(event.data);
      worker.onerror = (event) => failed(new Error(event.message || 'The check worker failed'));
      worker.onmessageerror = () => failed(new Error('A check answer could not be read'));
    },
    close: () => worker.terminate(),
  };
}
