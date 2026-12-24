import { type GameSession, ReplayDriver, ReplayTransport } from '@open-northland/lockstep';
import type { Recording } from '@open-northland/net-protocol';
import type { DuelCause, Simulation } from '@open-northland/sim';
import { type RefusedCommand, recordedSession, relayedLogOf } from './read.js';

/** What makes a run no proof of the recorded game: the first such thing it met. */
export type RecordingProblem =
  /** The simulation threw while it ran `tick`; the run stops there. */
  | { readonly kind: 'failed'; readonly tick: number; readonly reason: string }
  /** The end state is not the one the players' clients reported. */
  | { readonly kind: 'hashMismatch'; readonly tick: number; readonly expected: string };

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
  readonly problem: RecordingProblem | null;
  /** The commands the run left out, as the players' clients did. The game's own client never sends one,
   *  yet the run stands: they are apart from `problem`, so that none covers a wrong end. */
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
 * content and map the header's `identity` names are the caller's to hold to. A recording cut short
 * runs to the last tick it vouches for.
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
      return { tick, hash: null, ending, problem: { kind: 'failed', tick: tick + 1, reason }, refused };
    }
    tick = sim.tick;
    if (ending === null && sim.matchEnded()) {
      ending = { tick, winner: sim.duelWinner(), cause: sim.duelCause() };
    }
    onTick?.(sim);
  }
  const hash = sim.hashState();
  const expected = recording.footer?.hash ?? null;
  const problem =
    expected === null || expected === hash ? null : { kind: 'hashMismatch' as const, tick, expected };
  return { tick, hash, ending, problem, refused };
}
