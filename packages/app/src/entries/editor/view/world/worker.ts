import type { Simulation } from '@open-northland/sim';
import { type DiagEntry, diag } from '../../../../diag/log.js';
import { captureWorkerFaults, type FaultScope } from '../../../../session/worker/fault-capture.js';
import { endpointPort, type MessageEndpoint } from '../../../../session/worker/port.js';
import { wireError } from '../../../../session/worker/protocol.js';
import type { EditorWorld } from './build.js';
import type { EditorWorldAnswers, EditorWorldQuery, FromEditorWorld, ToEditorWorld } from './index.js';
import { createEditorWorldBuilder } from './rebuild.js';

// A dedicated worker's global scope posts and listens as its `Worker` does from the other side; the
// DOM typings the app compiles against describe a window instead.
const scope = globalThis as unknown as MessageEndpoint & FaultScope & { close(): void };
const port = endpointPort(scope, () => scope.close());
const post = (message: FromEditorWorld): void => port.post(message);
// A throw outside a build reaches the view as a fault with the worker's stack.
captureWorkerFaults(scope, post);
let build: ReturnType<typeof createEditorWorldBuilder> | null = null;
/** The simulation of the world just built, and the newest world posted by its number, which answers
 *  the view's questions; a refused build leaves the one before. */
let made: Simulation | null = null;
let builds = 0;
let answering: { readonly build: number; readonly sim: Simulation } | null = null;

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
  const message = data as ToEditorWorld;
  if (message.kind === 'open') {
    build = createEditorWorldBuilder(message, (sim) => {
      made = sim;
    });
    return;
  }
  if (message.kind === 'ask') {
    try {
      const answer = answering === null ? null : answerOf(answering.sim, message.query);
      post({ kind: 'answer', id: message.id, build: answering?.build ?? null, answer });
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
  made = null;
  try {
    world = build(message.request);
  } catch (error) {
    // The worker stays for the next documents, which may build.
    post({ kind: 'refused', error: wireError(error), log: log() });
    return;
  }
  builds += 1;
  if (made !== null) answering = { build: builds, sim: made };
  post({ kind: 'built', world, build: builds, buildMs: performance.now() - startMs, log: log() });
});
