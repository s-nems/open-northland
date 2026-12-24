import {
  type ExportSaveOptions,
  exportSaveGame,
  type LoggedCommand,
  type SaveGame,
  type Simulation,
} from '@open-northland/sim';
import { TickDriver, type TickDriverOptions } from './driver.js';
import type { SessionTransport, TickCommand, TickFrame } from './transport.js';

/**
 * What a recorded log holds. `applied`: every command the recording world applied, the ones its own
 * systems emitted (computer and map AI seats) among them, as a client's queue logs them. `relayed`:
 * only what came in the session's frames, as a relay sees it, so the playing world must emit the rest
 * again.
 */
export type ReplayLogKind = 'applied' | 'relayed';

/** The input of a session that is over. */
export interface ReplaySource extends Pick<SessionTransport, 'take'> {
  /** The last tick the recording covers: the clock stops there, not at the last command. */
  readonly endTick: number;
}

/** The recorded input of a session, served tick by tick. */
export class ReplayTransport implements ReplaySource {
  /** Recorded commands per tick, in recording order within the tick. */
  private readonly byTick = new Map<number, TickCommand[]>();
  private readonly fromTick: number;
  private readonly recordingEnd: number;

  /**
   * @param log the recorded commands, ascending in `(applyTick, sequence)`.
   * @param fromTick the tick the replayed world stands at once built; entries at or before it belong
   *   to the world build the replay re-runs, never to the recording.
   * @param endTick the last tick the recording covers, the capturing session's tick. Ticks without a
   *   command are part of the recording as empty frames; a command past `endTick` is a broken capture.
   */
  constructor(log: readonly LoggedCommand[], fromTick: number, endTick: number) {
    if (!Number.isSafeInteger(fromTick) || fromTick < 0) {
      throw new Error(`ReplayTransport: fromTick must be a non-negative integer, got ${fromTick}`);
    }
    if (!Number.isSafeInteger(endTick) || endTick < fromTick) {
      throw new Error(`ReplayTransport: endTick ${endTick} must be an integer of at least ${fromTick}`);
    }
    this.fromTick = fromTick;
    this.recordingEnd = endTick;
    for (const entry of log) {
      if (entry.applyTick <= fromTick) continue;
      if (entry.applyTick > endTick) {
        throw new Error(
          `ReplayTransport: a command applies at tick ${entry.applyTick}, past the recording's end ${endTick}`,
        );
      }
      const held = this.byTick.get(entry.applyTick);
      const command: TickCommand = { envelope: entry, sequence: entry.sequence };
      if (held === undefined) this.byTick.set(entry.applyTick, [command]);
      else held.push(command);
    }
  }

  get endTick(): number {
    return this.recordingEnd;
  }

  /** The recorded input frame for `tick`, or null past the recording's end. A tick the recording holds
   *  no command for is an empty frame. */
  take(tick: number): TickFrame | null {
    if (tick <= this.fromTick || tick > this.recordingEnd) return null;
    return { tick, commands: this.byTick.get(tick) ?? [] };
  }
}

export interface ReplayDriverOptions extends TickDriverOptions {
  readonly sim: Simulation;
  readonly transport: ReplaySource;
  readonly logKind: ReplayLogKind;
}

/**
 * One client of a recorded session: the live driver's clock over a transport that serves a finished
 * run's input, each command on the tick and in the order it originally took. An `applied` log carries
 * the commands the replaying sim emits again itself, so each tick discards those first, or they would
 * apply twice; over a `relayed` one they stay, as in the live client's sim.
 */
export class ReplayDriver extends TickDriver {
  private readonly sim: Simulation;
  private readonly transport: ReplaySource;
  private readonly logKind: ReplayLogKind;

  constructor(options: ReplayDriverOptions) {
    super(options);
    this.sim = options.sim;
    this.transport = options.transport;
    this.logKind = options.logKind;
  }

  /** The last tick the recording covers. */
  get endTick(): number {
    return this.transport.endTick;
  }

  /** True once the replay has run its last tick; the clock stands paused from there on. */
  get ended(): boolean {
    return this.sim.tick >= this.endTick;
  }

  override setPaused(paused: boolean): void {
    if (this.ended && !paused) return;
    super.setPaused(paused);
  }

  /** A watched state is savable as any world's: no future input accompanies it, for the recording
   *  already decided every command. */
  captureSave(options: ExportSaveOptions = {}): SaveGame {
    return exportSaveGame(this.sim, options);
  }

  /** A replay takes no live commands: its input was recorded, and a new one would diverge every
   *  client of the original run. */
  submit(): void {
    throw new Error('a replay accepts no live commands');
  }

  runTick(): boolean {
    if (this.paused) return false;
    const tick = this.sim.tick + 1;
    if (tick > this.endTick) {
      this.setPaused(true);
      return false;
    }
    const frame = this.transport.take(tick);
    if (frame === null) return false;
    if (this.logKind === 'applied') this.sim.commands.discardPending();
    for (const command of frame.commands) this.sim.enqueueAt(command.envelope, tick, command.sequence);
    this.sim.step();
    if (tick === this.endTick) this.setPaused(true);
    return true;
  }
}
