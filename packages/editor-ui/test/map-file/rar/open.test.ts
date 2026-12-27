import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MapRarAnswer, openMapRar } from '../../../src/map-file/rar/open.js';

/** A worker that answers only when a test tells it to. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { readonly data: MapRarAnswer }) => void) | null = null;
  readonly posted: Uint8Array[] = [];
  readonly terminate = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(rar: Uint8Array): void {
    this.posted.push(rar);
  }
}

const RAR = new Blob([new Uint8Array([1, 2, 3])]);
const working = (): Promise<FakeWorker> =>
  vi.waitFor(() => {
    expect(FakeWorker.last.posted).toHaveLength(1);
    return FakeWorker.last;
  });

beforeEach(() => {
  FakeWorker.last = new FakeWorker();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe('the worker that opens a RAR', () => {
  it('ends with its answer', async () => {
    const opened = openMapRar(RAR, new AbortController().signal);
    const worker = await working();
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.onmessage?.({ data: { ok: false, refusal: 'locked' } });
    expect(await opened).toEqual({ ok: false, refusal: 'locked' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('ends at once when the author cancels', async () => {
    const cancel = new AbortController();
    const opened = openMapRar(RAR, cancel.signal);
    const worker = await working();
    cancel.abort();
    await expect(opened).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('tells a decoder that did not start from a refused file', async () => {
    const opened = openMapRar(RAR, new AbortController().signal);
    (await working()).onmessage?.({ data: { failed: 'offline' } });
    await expect(opened).rejects.toMatchObject({ failure: 'worker-failed', message: 'offline' });
  });
});
