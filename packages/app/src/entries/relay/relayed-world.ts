import { type GameSession, isSpectator, localPlayerOf } from '@open-northland/lockstep';
import { hasDebugFlag } from '@open-northland/platform/debug-flags';
import { HASH_TRACE_DEBUG_FLAG } from '@open-northland/world/diag/session';
import type { MapWorldDocuments } from '@open-northland/world/session/worker/map-world-boot';
import type { WorkerSessionOptions } from '@open-northland/world/session/worker/protocol';
import type { RelayedMapSession, RelayedWorldHosting } from '../../net/connection.js';
import { freeWorldRenderer } from '../../view/runtime/world/teardown.js';
import type { AssembledMapWorld, HostedMapWorld } from '../map/boot.js';

/** A relayed world, its sim run by the network worker's client. */
export interface RelayedMapWorld extends HostedMapWorld {
  readonly worker: RelayedMapSession;
}

/** The save a world starts from, verified on this thread: its text crosses in the world's inputs. */
export interface VerifiedStart {
  readonly text: string;
  readonly fingerprint: string;
}

/** Hand the documents to the network worker, which builds the world and serves it once its client
 *  adopted it. */
export async function hostRelayedWorld(
  host: RelayedWorldHosting,
  inputs: MapWorldDocuments,
  params: URLSearchParams,
  start: VerifiedStart | null,
): Promise<RelayedMapWorld> {
  const worker = await host(
    { ...inputs, saveText: start?.text ?? null, replayText: null },
    relayedSessionOptions(inputs.session, params),
    start?.fingerprint,
  );
  return {
    worker,
    host: worker.host,
    placements: worker.extras,
    matchRules: worker.matchRules,
    seed: worker.seed,
    workerLog: worker.workerLog,
  };
}

function relayedSessionOptions(session: GameSession, params: URLSearchParams): WorkerSessionOptions {
  return {
    speed: session.speed,
    paused: false,
    // A spectator sees the whole map; its seat pick asks for its masks.
    fogSeat: isSpectator(session) ? null : localPlayerOf(session),
    diagnostics: hasDebugFlag(params, HASH_TRACE_DEBUG_FLAG),
    pauseOnSubMission: false,
  };
}

/** End the world's worker session and free its renderer. */
export function releaseRelayedWorld(world: AssembledMapWorld<RelayedMapWorld>): void {
  world.hosted.worker.dispose();
  freeWorldRenderer(world.app, world.renderer);
}
