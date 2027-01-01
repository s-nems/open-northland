import { type DiagEntry, diag } from '@open-northland/platform/log';
import type { Simulation } from '@open-northland/sim';
import { captureWorkerFaults, type FaultScope } from '@open-northland/world/session/worker/fault-capture';
import { endpointPort, type MessageEndpoint } from '@open-northland/world/session/worker/port';
import { wireError } from '@open-northland/world/session/worker/protocol';
import type { EditorWorld } from './build.js';
import type { EditorWorldAnswers, EditorWorldQuery, FromEditorWorld, ToEditorWorld } from './index.js';
import { createEditorWorldBuilder, type EditorWorldBuilder } from './rebuild.js';
import { worldDelta } from './world-delta.js';

/** Editor design value: how long the worker rests after a message before it lets the builder's scratch
 *  go; edits in a row reuse it, and the build after a rest makes it again in a few ms. */
const SCRATCH_REST_MS = 5000;

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
const post = (message: FromEditorWorld): void => port.post(message);
// A throw outside a build reaches the view as a fault with the worker's stack.
captureWorkerFaults(scope, post);
let build: EditorWorldBuilder | null = null;
/** The number of the newest world posted, whose simulation answers the view's questions; a refused
 *  build leaves the one before. */
let builds = 0;
let answering: number | null = null;
/** The world posted last with its build's number, which the next post carries its change from; null
 *  before the first and after a handover. */
let posted: { readonly world: EditorWorld; readonly build: number } | null = null;
/** The rest after the last message, which lets the builder's scratch go when no message came since. */
let resting: ReturnType<typeof setTimeout> | undefined;

/** `query` answered by `sim`, as a match's host answers its view. */
function answerOf(sim: Simulation, query: EditorWorldQuery): EditorWorldAnswers[EditorWorldQuery['about']] {
  switch (query.about) {
    case 'networks':
      return sim.signpostReach(query.seat)?.posts ?? null;
    case 'erect':
      return sim.signpostAnswer(query.seat, query.area);
    case 'reachAt':
      return sim.signpostReachAt(query.hx, query.hy);
    default: {
      const unreachable: never = query;
      throw new Error(`unhandled question: ${JSON.stringify(unreachable)}`);
    }
  }
}

port.listen((data) => {
  clearTimeout(resting);
  receive(data as ToEditorWorld);
  const rested = build;
  if (rested !== null) resting = setTimeout(() => rested.rest(), SCRATCH_REST_MS);
});

function receive(message: ToEditorWorld): void {
  if (message.kind === 'open') {
    build = createEditorWorldBuilder(message);
    return;
  }
  if (message.kind === 'handover') {
    // The new host has no world yet: the next goes whole, no world answers before it, and it says itself
    // once it expects to ask.
    posted = null;
    answering = null;
    build?.hold(false);
    return;
  }
  if (message.kind === 'questions') {
    build?.hold(message.expected);
    return;
  }
  if (message.kind === 'ask') {
    try {
      // A world whose simulation is not held builds it on its first question.
      const answer =
        answering === null || build === null ? null : answerOf(build.simulation(), message.query);
      post({ kind: 'answer', id: message.id, build: answering, answer });
    } catch (error) {
      post({ kind: 'unanswered', id: message.id, error: wireError(error) });
    }
    return;
  }
  if (build === null) throw new Error('the editor world was asked for before its content');
  const startMs = performance.now();
  const logged = diag.written;
  const log = (): readonly DiagEntry[] => diag.tail(diag.written - logged);
  let world: EditorWorld;
  try {
    world = build(message.request);
  } catch (error) {
    // The worker stays for the next documents, which may build.
    post({ kind: 'refused', error: wireError(error), log: log() });
    return;
  }
  builds += 1;
  answering = builds;
  const delta = worldDelta(posted?.world ?? null, world);
  const base = posted?.build ?? null;
  post({ kind: 'built', delta, base, build: builds, buildMs: performance.now() - startMs, log: log() });
  // Only once posted: a post that throws leaves the page the world before.
  posted = { world, build: builds };
}
