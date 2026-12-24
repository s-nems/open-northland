import { ReplayDriver, ReplayTransport } from '@open-northland/lockstep';
import type { BuiltWorld } from '../../game/world/setup.js';
import type { ReplayDocument } from '../save-files/replay.js';
import type { WorkerSessionOptions } from './protocol.js';
import type { HostedBuild } from './serve.js';

/** A recorded world played back: the replay driver clocks it over the recording's transport, and no
 *  off-clock run exists, for the recording alone decides what applies. */
export function servedOverReplay<E>(
  world: BuiltWorld<E>,
  clock: Pick<WorkerSessionOptions, 'speed' | 'paused'>,
  replay: Pick<ReplayDocument, 'log' | 'logKind' | 'untilTick' | 'stateHash'>,
): HostedBuild<E> {
  const { sim } = world;
  const { log, logKind, untilTick, stateHash } = replay;
  const transport = new ReplayTransport(log, sim.tick, untilTick);
  const driver = new ReplayDriver({ sim, transport, logKind, speed: clock.speed, paused: clock.paused });
  return {
    ...world,
    driver,
    ...(stateHash === null ? {} : { replayEnd: { endTick: untilTick, stateHash } }),
  };
}
