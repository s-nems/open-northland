import { type GameSession, ReplayDriver, ReplayTransport } from '@open-northland/lockstep';
import type { Recording, RefusedCommand } from '@open-northland/net-protocol';
import type { DuelCause, Simulation } from '@open-northland/sim';
import { recordedSession, relayedLogOf } from './read.js';

/** How a recorded match ended in the run. */
export interface RecordedEnding {
  /** The first tick that left the match ended. */
  readonly tick: number;
  /** A duel's winner; null for a duel nobody won and for any other match. */
  readonly winner: number | null;
  /** What decided a duel; null for any other match. */
  readonly cause: DuelCause | null;
}

export interface RecordingRun {
  /** The last tick that ran whole. */
  readonly tick: number;
  /** The full state hash there; null once a tick threw, which leaves its writes half done. */
  readonly hash: string | null;
  /** Null for a match still open at the recording's end. */
  readonly ending: RecordedEnding | null;
  /** What the simulation threw on the tick after `tick`, where the run stops; null when it did not. */
  readonly failure: string | null;
  /** The commands the run left out, as the players' clients did. The game's own client never sends one,
   *  yet the run stands. */
  readonly refused: readonly RefusedCommand[];
}

export interface RecordingRunOptions {
  /** Runs after each tick; the world is the run's own, to read. An error thrown here ends the run and
   *  reaches the caller, which is how one with a time limit gives up. */
  readonly onTick?: (sim: Simulation) => void;
}

/**
 * Play a recording to its end with no display and no clock, on the world `buildWorld` assembles from
 * its session, and say how it ended. The world must be the one the players' clients built: the build,
 * content and map the header's `identity` names are the caller's to hold to, and the footer's hash is its
 * to compare. A recording cut short runs to the last tick it vouches for.
 */
export async function runRecording(
  recording: Recording,
  buildWorld: (session: GameSession) => Simulation | Promise<Simulation>,
  { onTick }: RecordingRunOptions = {},
): Promise<RecordingRun> {
  const { log, untilTick, refused } = relayedLogOf(recording);
  const sim = await buildWorld(recordedSession(recording));
  const driver = new ReplayDriver({
    sim,
    // The world is built at a tick of its own, which a recording cut short may not have reached.
    transport: new ReplayTransport(log, sim.tick, Math.max(untilTick, sim.tick)),
    logKind: 'relayed',
  });
  let ending: RecordedEnding | null = null;
  let tick = sim.tick;
  for (;;) {
    try {
      if (!driver.runTick()) break;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { tick, hash: null, ending, failure: reason, refused };
    }
    tick = sim.tick;
    if (ending === null && sim.matchEnded()) {
      ending = { tick, winner: sim.duelWinner(), cause: sim.duelCause() };
    }
    onTick?.(sim);
  }
  return { tick, hash: sim.hashState(), ending, failure: null, refused };
}
