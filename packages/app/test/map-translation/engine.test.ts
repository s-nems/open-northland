import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMapTextTranslator } from '../../src/map-translation/engine.js';
import { fetchModelFile } from '../../src/map-translation/model-store.js';

// The model cache answers from memory: no IndexedDB, no download.
vi.mock('../../src/map-translation/model-store.js', () => ({
  fetchModelFile: vi.fn(async (file: { name: string }) => new TextEncoder().encode(file.name).buffer),
}));

interface Call {
  readonly id: number;
  readonly name: string;
  readonly args: unknown[];
}

/**
 * A stand-in for the Bergamot worker. While `auto` is on it answers each call a microtask later:
 * setup with null, a translate with one text per request text. Off, the calls stay open and the
 * test answers or crashes by hand.
 */
class FakeWorker {
  static auto = true;
  static instances: FakeWorker[] = [];
  readonly received: Call[] = [];
  terminated = false;
  private readonly listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();

  constructor() {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  postMessage(call: Call): void {
    this.received.push(call);
    if (FakeWorker.auto) queueMicrotask(() => this.answer(call));
  }

  terminate(): void {
    this.terminated = true;
  }

  answer(call: Call): void {
    const request = call.args[0] as { texts?: { text: string }[] };
    const result =
      call.name === 'translate'
        ? (request.texts ?? []).map(({ text }) => ({ target: { text: `<${text}>` } }))
        : null;
    this.reply(call.id, { result });
  }

  reply(id: number, reply: { result?: unknown; error?: { message: string } }): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: { id, ...reply } });
  }

  crash(): void {
    for (const listener of this.listeners.get('error') ?? []) listener({});
  }

  open(name: string): Call {
    const call = this.received.findLast((received) => received.name === name);
    if (call === undefined) throw new Error(`no ${name} call`);
    return call;
  }
}

/** Lets the engine run to its next worker call. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const worker = (index = -1): FakeWorker => {
  const found = FakeWorker.instances.at(index);
  if (found === undefined) throw new Error('no fake worker spawned');
  return found;
};

/** The model loads and frees a worker saw, in order. */
const modelEvents = (of: FakeWorker): string[] =>
  of.received
    .filter((call) => call.name === 'loadTranslationModel' || call.name === 'freeTranslationModel')
    .map((call) => {
      const { from, to } = call.args[0] as { from: string; to: string };
      return `${call.name === 'freeTranslationModel' ? 'free' : 'load'} ${from}-${to}`;
    });

describe('createMapTextTranslator', () => {
  afterEach(() => {
    FakeWorker.auto = true;
    FakeWorker.instances.length = 0;
    vi.unstubAllGlobals();
    vi.mocked(fetchModelFile).mockClear();
  });

  it('boots the engine, loads the route model and translates in order', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const translator = createMapTextTranslator();
    expect(await translator.translate(['Hello.', 'Bye.'], 'eng', 'ger')).toEqual(['<Hello.>', '<Bye.>']);
    expect(worker().received.map((call) => call.name)).toEqual([
      'bootstrap',
      'initialize',
      'loadTranslationModel',
      'translate',
    ]);
    expect(modelEvents(worker())).toEqual(['load en-de']);
    translator.release();
  });

  it('holds two models at most, freeing the least recently used before a new route loads', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const translator = createMapTextTranslator();
    await translator.translate(['Hello.'], 'eng', 'ger');
    await translator.translate(['Cześć.'], 'pol', 'chs');
    await translator.translate(['Hello.'], 'eng', 'ger');
    expect(modelEvents(worker())).toEqual([
      'load en-de',
      'free en-de',
      'load pl-en',
      'load en-zh',
      'free pl-en',
      'load en-de',
    ]);
    translator.release();
  });

  it('rejects the running batch when the worker crashes, and answers the next on a fresh one', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.auto = false;
    const translator = createMapTextTranslator();
    const pending = translator.translate(['Hello.'], 'eng', 'ger');
    await settle();
    worker().crash();
    await expect(pending).rejects.toThrow('bergamot worker crashed');
    expect(worker().terminated).toBe(true);

    FakeWorker.auto = true;
    expect(await translator.translate(['Hello.'], 'eng', 'ger')).toEqual(['<Hello.>']);
    expect(FakeWorker.instances).toHaveLength(2);
    translator.release();
  });

  it('rejects every waiting batch with a failed one, so a dead server is asked once', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.mocked(fetchModelFile).mockRejectedValueOnce(new Error('HTTP 503'));
    const translator = createMapTextTranslator();
    const batches = [
      translator.translate(['One.'], 'eng', 'ger'),
      translator.translate(['Two.'], 'eng', 'ger'),
      translator.translate(['Three.'], 'eng', 'ger'),
    ];
    for (const batch of batches) await expect(batch).rejects.toThrow('HTTP 503');
    // One attempt: the three files of the one model, not three attempts.
    expect(vi.mocked(fetchModelFile)).toHaveBeenCalledTimes(3);
    expect(worker().terminated).toBe(true);

    expect(await translator.translate(['One.'], 'eng', 'ger')).toEqual(['<One.>']);
    translator.release();
  });

  it('rejects a batch the engine answers short, instead of blanking its texts', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.auto = false;
    const translator = createMapTextTranslator();
    const pending = translator.translate(['Hello.', 'Bye.'], 'eng', 'ger');
    for (const name of ['bootstrap', 'initialize', 'loadTranslationModel']) {
      await settle();
      worker().answer(worker().open(name));
    }
    await settle();
    worker().reply(worker().open('translate').id, { result: [{ target: { text: 'Hallo.' } }] });
    await expect(pending).rejects.toThrow('malformed');
  });

  it('frees an idle engine and answers the next batch on a fresh one', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const translator = createMapTextTranslator({ idleShutdownMs: 20 });
    await translator.translate(['Hello.'], 'eng', 'ger');
    const first = worker();
    await wait(40);
    expect(first.terminated).toBe(true);
    expect(await translator.translate(['Hello.'], 'eng', 'ger')).toEqual(['<Hello.>']);
    expect(FakeWorker.instances).toHaveLength(2);
    translator.release();
  });

  it('never counts a running or waiting batch as idle time', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const translator = createMapTextTranslator({ idleShutdownMs: 20 });
    await translator.translate(['Hello.'], 'eng', 'ger');
    FakeWorker.auto = false;
    const slow = translator.translate(['Slow.'], 'eng', 'ger');
    const waiting = translator.translate(['Next.'], 'eng', 'ger');
    await wait(40);
    expect(worker().terminated).toBe(false);

    FakeWorker.auto = true;
    worker().answer(worker().open('translate'));
    expect(await slow).toEqual(['<Slow.>']);
    expect(await waiting).toEqual(['<Next.>']);
    expect(FakeWorker.instances).toHaveLength(1);
    translator.release();
  });

  it('on release finishes the work at hand, then stops without idling', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.auto = false;
    const translator = createMapTextTranslator();
    const pending = translator.translate(['Hello.'], 'eng', 'ger');
    await settle();
    translator.release();
    expect(worker().terminated).toBe(false);

    FakeWorker.auto = true;
    worker().answer(worker().open('bootstrap'));
    expect(await pending).toEqual(['<Hello.>']);
    await settle();
    expect(worker().terminated).toBe(true);
    expect(FakeWorker.instances).toHaveLength(1);
  });

  it('rejects the batch when no worker can start, and stays usable', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new Error('no workers here');
        }
      },
    );
    const translator = createMapTextTranslator();
    await expect(translator.translate(['Hello.'], 'eng', 'ger')).rejects.toThrow('no workers here');
    vi.stubGlobal('Worker', FakeWorker);
    expect(await translator.translate(['Hello.'], 'eng', 'ger')).toEqual(['<Hello.>']);
    translator.release();
  });

  it('rejects a pair no pinned model answers without starting the engine', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const translator = createMapTextTranslator();
    await expect(translator.translate(['Hello.'], 'eng', 'eng')).rejects.toThrow('no translation model');
    expect(FakeWorker.instances).toHaveLength(0);
  });
});
