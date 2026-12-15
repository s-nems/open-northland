import type { LoweredMapScript } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../../src/content/ir/rows.js';
import type { EditorWorld } from '../../../../src/editor/view/world/build.js';
import {
  createEditorWorldHost,
  dropEditorWorldPrestart,
  type FromEditorWorld,
  type ParkedWorker,
  prestartEditorWorld,
} from '../../../../src/editor/view/world/index.js';
import type { EditorWorldRequest } from '../../../../src/editor/view/world/rebuild.js';
import { worldDelta } from '../../../../src/editor/view/world/world-delta.js';
import { wireError } from '../../../../src/session/worker/protocol.js';

/** The worker the host starts, which answers as the test says. */
class FakeWorker {
  static made: FakeWorker[] = [];
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  constructor() {
    FakeWorker.made.push(this);
  }
  readonly posted: unknown[] = [];
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  terminated = false;
  terminate(): void {
    this.terminated = true;
  }
  answer(data: FromEditorWorld): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data });
  }
  /** The worker's code did not load, which the browser tells with a bare `Event`. */
  failToLoad(): void {
    for (const listener of this.listeners.get('error') ?? []) listener(new Event('error'));
  }
}

const SCRIPT = { players: [] } as unknown as LoweredMapScript;
const WORLD: EditorWorld = {
  snapshot: { tick: 0, entities: [], events: [] },
  pooledNodes: new Uint32Array(0),
  sandboxLooks: null,
  missions: undefined,
  landscapeEdits: { revision: 0, removed: [], added: [], tints: new Uint32Array(0), tintColumns: 0 },
  hexes: {
    width: 0,
    height: 0,
    facts: new Uint8Array(0),
    ground: new Uint8Array(0),
    taken: new Uint32Array(0),
    takerEntities: new Int32Array(0),
    takerLandscapes: new Int32Array(0),
  },
  groundEdges: new Uint8Array(0),
  resourceGoods: new Int32Array(0),
  resourceGraphics: new Int32Array(0),
  minimapObjects: { types: [], placements: new Int32Array(0) },
};
const built: FromEditorWorld = {
  kind: 'built',
  delta: worldDelta(null, WORLD),
  build: 1,
  buildMs: 1,
  log: [],
};

beforeEach(() => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

const IR = {} as ContentIr;

/** A host whose documents are `requests`, one a build, and which hands `onWorld` each world. */
function hostOf(
  requests: readonly EditorWorldRequest[],
  onWorld: (world: EditorWorld) => void = () => {},
  parked?: ParkedWorker,
  ir: ContentIr = IR,
) {
  let at = 0;
  const host = createEditorWorldHost(
    {
      ir,
      content: null,
      read: () =>
        requests[Math.min(at++, requests.length - 1)] ?? { terrain: null, script: null, entities: null },
      onWorld,
      onFailure: () => {},
    },
    parked,
  );
  const worker = FakeWorker.made.at(-1);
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
    const worlds: EditorWorld[] = [];
    const { host, worker } = hostOf([{ terrain: null, script: SCRIPT, entities: null }], (world) =>
      worlds.push(world),
    );
    host.request();
    worker.answer(built);
    expect(worlds).toEqual([WORLD]);
    expect(host.buildOf(worlds[0] ?? WORLD)).toBe(1);
    const reach = host.ask({ about: 'reachAt', hx: 1, hy: 2 });
    const networks = host.ask({ about: 'networks', seat: 1 });
    worker.answer({ kind: 'unanswered', id: 2, error: wireError(new Error('no map')) });
    worker.answer({ kind: 'answer', id: 1, build: 1, answer: null });
    await expect(reach).resolves.toEqual({ build: 1, answer: null });
    await expect(networks).rejects.toThrow('no map');
  });

  it('tells a host the failure of a worker started ahead of it, which failed before the host listened', async () => {
    prestartEditorWorld();
    const [worker] = FakeWorker.made;
    if (worker === undefined) throw new Error('the prestart starts a worker');
    worker.failToLoad();
    const failures: Error[] = [];
    createEditorWorldHost({
      ir: {} as ContentIr,
      content: null,
      read: () => ({ terrain: null, script: null, entities: null }),
      onWorld: () => {},
      onFailure: (error) => failures.push(error),
    });
    expect(FakeWorker.made).toHaveLength(1);
    await Promise.resolve();
    expect(failures.map((error) => error.message)).toEqual(['the sim worker failed to load']);
  });

  it('ends a worker started ahead of a map that does not open', () => {
    prestartEditorWorld();
    dropEditorWorldPrestart();
    expect(FakeWorker.made.map((worker) => worker.terminated)).toEqual([true]);
    // The next host starts a worker of its own.
    hostOf([]);
    expect(FakeWorker.made).toHaveLength(2);
  });

  it('hands an idle worker to the next host of its content, which alone hears it from then', () => {
    const before: EditorWorld[] = [];
    const after: EditorWorld[] = [];
    const first = hostOf([{ terrain: null, script: SCRIPT, entities: null }], (world) => before.push(world));
    first.host.request();
    first.worker.answer(built);
    const parked = first.host.park();
    if (parked === null) throw new Error('an idle host parks its worker');
    const next = hostOf(
      [{ terrain: null, script: SCRIPT, entities: null }],
      (world) => after.push(world),
      parked,
    );
    expect(FakeWorker.made).toHaveLength(1);
    expect(next.worker.terminated).toBe(false);
    expect(next.worker.posted.map((message) => (message as { kind: string }).kind)).toEqual([
      'open',
      'build',
      'handover',
    ]);
    next.host.request();
    next.worker.answer(built);
    expect(before).toHaveLength(1);
    expect(after).toEqual([WORLD]);
  });

  it('ends a worker parked while it builds, and one parked for other content', () => {
    const building = hostOf([{ terrain: null, script: SCRIPT, entities: null }]);
    building.host.request();
    expect(building.host.park()).toBeNull();
    expect(building.worker.terminated).toBe(true);
    const idle = hostOf([]);
    const parked = idle.host.park();
    if (parked === null) throw new Error('an idle host parks its worker');
    hostOf([], () => {}, parked, {} as ContentIr);
    expect(idle.worker.terminated).toBe(true);
    expect(FakeWorker.made).toHaveLength(3);
  });
});
