import { type DiagEntry, diag, relayWorkerLog } from '@open-northland/platform/log';
import type { NodeArea, NodeGridAnswer, ReachArea, SignpostReachPost } from '@open-northland/sim';
import { endpointPort, type SessionPort } from '@open-northland/world/session/worker/port';
import {
  errorFromWire,
  type WireError,
  type WorkerFault,
} from '@open-northland/world/session/worker/protocol';
import { recordSettleTiming } from '../settle-timings.js';
import type { EditorWorld } from './build.js';
import type { EditorWorldContent, EditorWorldRequest } from './rebuild.js';
import { transferablesOf } from './terrain-post.js';
import { appliedDelta, type EditorWorldDelta } from './world-delta.js';

/** What the view asks the newest world built, as a match's view asks its host: a seat's signposts
 *  with what each one's goods search reaches, where a player of the seat could raise a signpost over a
 *  node area, and what a signpost raised on a node would reach. */
export type EditorWorldQuery =
  | { readonly about: 'networks'; readonly seat: number }
  | { readonly about: 'erect'; readonly seat: number; readonly area: NodeArea }
  | { readonly about: 'reachAt'; readonly hx: number; readonly hy: number };

/** What each question is answered with; null where the world has no map. */
export interface EditorWorldAnswers {
  readonly networks: readonly SignpostReachPost[] | null;
  readonly erect: NodeGridAnswer | null;
  readonly reachAt: ReachArea | null;
}

type About = EditorWorldQuery['about'];

/** An answer with the number of the build that gave it, null before the first. */
export interface EditorWorldAnswer<A extends About> {
  readonly build: number | null;
  readonly answer: EditorWorldAnswers[A] | null;
}

/** What the view posts its world's worker: the content once, then each world's documents, and its
 *  questions, each with its number; a view built anew that takes over a worker, or one that lost the
 *  world posted last, hands over, which posts the next world whole. */
export type ToEditorWorld =
  | ({ readonly kind: 'open' } & EditorWorldContent)
  | { readonly kind: 'handover' }
  | { readonly kind: 'build'; readonly request: EditorWorldRequest }
  /** Whether the view goes on asking, for which the worker holds the simulation that answers. */
  | { readonly kind: 'questions'; readonly expected: boolean }
  | { readonly kind: 'ask'; readonly id: number; readonly query: EditorWorldQuery };

/** What the world's worker posts: a world, as its change from the world it posted before, with how long
 *  it took, the failure of a build the documents refused, or a fault of the worker itself, each build
 *  with the log it wrote; and the answer to a question by its number, or why it has none. */
export type FromEditorWorld =
  | {
      readonly kind: 'built';
      readonly delta: EditorWorldDelta;
      /** The number of the build whose world `delta` changes, null for a world whole: it applies only
       *  onto that world. */
      readonly base: number | null;
      /** The build's number, which the answers about the world name. */
      readonly build: number;
      readonly buildMs: number;
      readonly log: readonly DiagEntry[];
    }
  | { readonly kind: 'refused'; readonly error: WireError; readonly log: readonly DiagEntry[] }
  | { readonly kind: 'fault'; readonly fault: WorkerFault }
  | ({ readonly kind: 'answer'; readonly id: number } & EditorWorldAnswer<About>)
  | { readonly kind: 'unanswered'; readonly id: number; readonly error: WireError };

export interface EditorWorldHostDeps extends EditorWorldContent {
  /** The documents as they stand when the worker is free to build them. */
  readonly read: () => EditorWorldRequest;
  /** A world, with the request it was built from. */
  readonly onWorld: (world: EditorWorld, request: EditorWorldRequest) => void;
  /** The documents built no world, or the worker failed: the view keeps the world it draws. */
  readonly onFailure: (error: Error) => void;
}

/** The editor's world, built in a worker of its own each time the map's documents ask for it. */
export interface EditorWorldHost {
  /** Ask for the world of the documents as they stand. While a world builds, later asks wait and are
   *  answered together by one build of the newest documents. */
  request(): void;
  /** Resolves once no world builds or waits to. */
  idle(): Promise<void>;
  /** Whether the newest world asked for left out its script, which the content could not lower, or
   *  was refused: a change of what a world does not read may then still change the world drawn. */
  behind(): boolean;
  /** Ask the newest world built `query`, answered after every build asked for before it. */
  ask<Q extends EditorWorldQuery>(query: Q): Promise<EditorWorldAnswer<Q['about']>>;
  /** Say whether questions go on being asked, which a host starts without: while they do the worker holds
   *  the newest world's simulation, and otherwise each question builds one and lets it go. */
  expectQuestions(expected: boolean): void;
  /** The number of the build that gave `world`, which its answers name; undefined for a world of none. */
  buildOf(world: EditorWorld): number | undefined;
  /** End the worker; nothing is told after, and no question is answered. */
  dispose(): void;
  /** End this host as {@link dispose} does, but a worker that builds and owes nothing stays with what
   *  it holds, for a host of the same content to take over; null when it ended. */
  park(): ParkedWorker | null;
}

/** A world worker a host let go of while idle, opened on `content`. */
export interface ParkedWorker {
  readonly content: EditorWorldContent;
  readonly port: SwitchingPort;
}

/** A port whose listeners a later host replaces, so a host never hears what the worker tells another. */
type SwitchingPort = SessionPort;

/** Ends a parked worker no host took over. */
export function closeParkedWorker(parked: ParkedWorker): void {
  parked.port.close();
}

/** A world worker started before its map, which the next host takes. */
let spare: SwitchingPort | null = null;

/** A port to a new world worker that listens for its failure from the start: a worker's `error` event
 *  is not buffered, and the host listens only once the map is open. Each `listen` and `listenFailure`
 *  replaces the one before. */
function startWorker(): SwitchingPort {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const port = endpointPort(worker, () => worker.terminate());
  // Kept past the listener of its moment: a parked worker's listener belongs to a host that is gone.
  let failure: Error | null = null;
  let failListener: ((error: Error) => void) | null = null;
  let listener: ((message: unknown, receiveMs: number) => void) | null = null;
  port.listenFailure((error) => {
    failure ??= error;
    failListener?.(error);
  });
  port.listen((message, receiveMs) => listener?.(message, receiveMs));
  return {
    ...port,
    listen(receive) {
      listener = receive;
    },
    listenFailure(fail) {
      failListener = fail;
      const failed = failure;
      // Told as the event would have been, after the host's own start.
      if (failed !== null) queueMicrotask(() => fail(failed));
    },
  };
}

/** Starts the world's worker ahead of the map it will build, so its code loads while the map does. */
export function prestartEditorWorld(): void {
  spare ??= startWorker();
}

/** Ends a worker started ahead of a map that will not open. */
export function dropEditorWorldPrestart(): void {
  spare?.close();
  spare = null;
}

/** The world host of `deps`, on `parked` where its content is that of `deps`, else on a worker of its
 *  own, started ahead or now. */
export function createEditorWorldHost(deps: EditorWorldHostDeps, parked?: ParkedWorker): EditorWorldHost {
  const taken =
    parked !== undefined && parked.content.ir === deps.ir && parked.content.content === deps.content
      ? parked.port
      : null;
  if (parked !== undefined && taken === null) closeParkedWorker(parked);
  const port = taken ?? spare ?? startWorker();
  if (taken === null) spare = null;
  /** The request the worker builds now. */
  let building: EditorWorldRequest | null = null;
  /** Whether a world was asked for since the worker took its request, and since when. */
  let waiting = false;
  let askedAt = 0;
  /** The page's times of the request the worker builds now, for its settle timing. */
  let sent = { askedAt: 0, readMs: 0, postMs: 0, postedAt: 0 };
  let behind = false;
  let idle: (() => void)[] = [];
  let disposed = false;
  /** Whether the worker failed or faulted, after which no later host takes it over. */
  let failed = false;
  let asked = 0;
  const builds = new WeakMap<EditorWorld, number>();
  /** The world the worker posted last with its build's number, which the next one's post changes; null
   *  before the first and once the page lost track of it. */
  let received: { readonly world: EditorWorld; readonly build: number } | null = null;
  /** The questions not yet answered, by number. */
  const unanswered = new Map<
    number,
    { readonly resolve: (answer: EditorWorldAnswer<About>) => void; readonly reject: (error: Error) => void }
  >();

  const post = (message: ToEditorWorld, transfer?: readonly ArrayBuffer[]): void =>
    port.post(message, transfer);
  const next = (): void => {
    if (!waiting) {
      for (const resolve of idle) resolve();
      idle = [];
      return;
    }
    waiting = false;
    const readAt = performance.now();
    building = deps.read();
    behind = building.script === null;
    const { terrain } = building;
    const postAt = performance.now();
    post({ kind: 'build', request: building }, terrain === null ? [] : transferablesOf(terrain));
    const postedAt = performance.now();
    sent = { askedAt, readMs: postAt - readAt, postMs: postedAt - postAt, postedAt };
  };
  const fail = (error: Error): void => {
    building = null;
    behind = true;
    deps.onFailure(error);
    next();
  };
  /** What {@link EditorWorldHost.expectQuestions} was told last. */
  let expecting = false;
  /** Forgets the world the worker posted last and has it post the next whole, once a post may have
   *  been lost. */
  const resync = (): void => {
    received = null;
    post({ kind: 'handover' });
    // The worker takes a handover for a new host, which expects to ask nothing.
    if (expecting) post({ kind: 'questions', expected: true });
  };
  port.listenFailure((error) => {
    if (disposed) return;
    // A worker that failed answers nothing it was asked.
    for (const { reject } of unanswered.values()) reject(error);
    unanswered.clear();
    failed = true;
    resync();
    fail(error);
  });
  port.listen((data, receiveMs) => {
    if (disposed) return;
    const receivedAt = performance.now() - receiveMs;
    const message = data as FromEditorWorld;
    if (message.kind === 'answer' || message.kind === 'unanswered') {
      const asker = unanswered.get(message.id);
      unanswered.delete(message.id);
      if (message.kind === 'answer') asker?.resolve({ build: message.build, answer: message.answer });
      else asker?.reject(errorFromWire(message.error));
      return;
    }
    if (message.kind === 'fault') {
      failed = true;
      resync();
      fail(errorFromWire(message.fault.error));
      return;
    }
    relayWorkerLog(message.log);
    if (message.kind === 'refused') {
      fail(errorFromWire(message.error));
      return;
    }
    if (message.base !== (received?.build ?? null)) {
      // A change of a world this page never got: the documents are built again and posted whole.
      resync();
      if (building !== null && !waiting) {
        waiting = true;
        askedAt = sent.askedAt;
      }
      building = null;
      next();
      return;
    }
    const world = appliedDelta(received?.world ?? null, message.delta);
    received = { world, build: message.build };
    const request = building;
    if (request === null) return;
    building = null;
    diag.info('boot', 'editor world built', {
      buildMs: Math.round(message.buildMs),
      receiveMs: Math.round(receiveMs),
      entities: world.snapshot.entities.length,
      terrain: request.terrain !== null,
    });
    builds.set(world, message.build);
    const showAt = performance.now();
    deps.onWorld(world, request);
    recordSettleTiming({
      kind: 'world',
      ...sent,
      buildMs: message.buildMs,
      receivedAt,
      receiveMs,
      showMs: performance.now() - showAt,
    });
    next();
  });
  if (taken === null) post({ kind: 'open', ir: deps.ir, content: deps.content });
  else post({ kind: 'handover' });

  return {
    request() {
      if (!waiting) askedAt = performance.now();
      waiting = true;
      if (building === null) next();
    },
    idle: () =>
      building === null && !waiting ? Promise.resolve() : new Promise<void>((resolve) => idle.push(resolve)),
    behind: () => behind,
    ask<Q extends EditorWorldQuery>(query: Q): Promise<EditorWorldAnswer<Q['about']>> {
      asked += 1;
      const id = asked;
      // The worker answers a question with the answer of the question's own kind.
      const landed = new Promise<EditorWorldAnswer<About>>((resolve, reject) =>
        unanswered.set(id, { resolve, reject }),
      ) as Promise<EditorWorldAnswer<Q['about']>>;
      post({ kind: 'ask', id, query });
      return landed;
    },
    expectQuestions(expected) {
      if (expected === expecting) return;
      expecting = expected;
      post({ kind: 'questions', expected });
    },
    buildOf: (world) => builds.get(world),
    dispose() {
      disposed = true;
      port.close();
    },
    park() {
      if (disposed) return null;
      disposed = true;
      // A worker still building or answering would tell its answer to the host that takes it over, and
      // one that failed may answer none.
      if (failed || building !== null || waiting || unanswered.size > 0) {
        port.close();
        return null;
      }
      return { content: { ir: deps.ir, content: deps.content }, port };
    },
  };
}
