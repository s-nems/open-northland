import type { LoweredMapScript } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../../../src/content/ir/rows.js';
import type { EditorWorld } from '../../../../../src/entries/editor/view/world/build.js';
import {
  createEditorWorldHost,
  type FromEditorWorld,
} from '../../../../../src/entries/editor/view/world/index.js';
import type { EditorWorldRequest } from '../../../../../src/entries/editor/view/world/rebuild.js';
import { wireError } from '../../../../../src/session/worker/protocol.js';

/** The worker the host starts, which answers as the test says. */
class FakeWorker {
  static made: FakeWorker[] = [];
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(): void {}
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  terminate(): void {}
  answer(data: FromEditorWorld): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data });
  }
}

const SCRIPT = { players: [] } as unknown as LoweredMapScript;
const WORLD = { snapshot: { tick: 0, entities: [], events: [] } } as unknown as EditorWorld;
const built: FromEditorWorld = { kind: 'built', world: WORLD, build: 1, buildMs: 1, log: [] };

beforeEach(() => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

/** A host whose documents are `requests`, one a build. */
function hostOf(requests: readonly EditorWorldRequest[]) {
  let at = 0;
  const host = createEditorWorldHost({
    ir: {} as ContentIr,
    content: null,
    read: () =>
      requests[Math.min(at++, requests.length - 1)] ?? { terrain: null, script: null, entities: null },
    onWorld: () => {},
    onFailure: () => {},
  });
  const [worker] = FakeWorker.made;
  if (worker === undefined) throw new Error('the host starts a worker');
  return { host, worker };
}

describe("the editor world's host", () => {
  it('is behind while the newest world asked for leaves out a script the content could not lower', () => {
    const { host, worker } = hostOf([
      { terrain: null, script: null, entities: null },
      { terrain: null, script: SCRIPT, entities: null },
    ]);
    expect(host.behind()).toBe(false);
    host.request();
    expect(host.behind()).toBe(true);
    worker.answer(built);
    expect(host.behind()).toBe(true);
    // The next build asked for reads the script whole again.
    host.request();
    expect(host.behind()).toBe(false);
  });

  it('is behind once a build was refused, until the next one is asked for', () => {
    const { host, worker } = hostOf([{ terrain: null, script: SCRIPT, entities: null }]);
    host.request();
    expect(host.behind()).toBe(false);
    worker.answer({ kind: 'refused', error: wireError(new Error('no seat')), log: [] });
    expect(host.behind()).toBe(true);
    host.request();
    expect(host.behind()).toBe(false);
  });

  it('answers each question by its number from the newest world, whose build it names', async () => {
    const { host, worker } = hostOf([{ terrain: null, script: SCRIPT, entities: null }]);
    host.request();
    worker.answer(built);
    expect(host.buildOf(WORLD)).toBe(1);
    const reach = host.ask({ about: 'reachAt', hx: 1, hy: 2 });
    const networks = host.ask({ about: 'networks', seat: 1 });
    worker.answer({ kind: 'unanswered', id: 2, error: wireError(new Error('no map')) });
    worker.answer({ kind: 'answer', id: 1, build: 1, answer: null });
    await expect(reach).resolves.toEqual({ build: 1, answer: null });
    await expect(networks).rejects.toThrow('no map');
  });
});
