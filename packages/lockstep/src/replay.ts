import {
  type ExportSaveOptions,
  exportSaveGame,
  type LoggedCommand,
  type SaveGame,
  type Simulation,
} from '@open-northland/sim';
import { TickDriver, type TickDriverOptions } from './driver.js';
import type { SessionTransport, TickCommand, TickFrame } from './transport.js';

/** The complete recorded input of a session, served tick by tick. */
export class ReplayTransport implements SessionTransport {
  /** Recorded commands per tick, in recording order within the tick. */
  private readonly byTick = new Map<number, TickCommand[]>();
  private readonly fromTick: number;
  private readonly recordingEnd: number;

  /**
   * @param log the recorded commands, ascending in `(applyTick, sequence)` as the queue logged them.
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

  /** The last tick the recording covers: the clock stops there, not at the last command. */
  get endTick(): number {
    return this.recordingEnd;
  }

  /** The complete input frame for `tick`, or null past the recording's end. A replayed tick's own
   *  re-emissions are the sim's business, never the transport's: the recording carries every command
   *  the original run applied, so it is the only source a replayed tick admits. */
  take(tick: number): TickFrame | null {
    if (tick <= this.fromTick || tick > this.recordingEnd) return null;
    return { tick, commands: this.byTick.get(tick) ?? [] };
  }

  submit(): void {
    throw new Error('a replay accepts no live commands');
  }
}

export interface ReplayDriverOptions extends TickDriverOptions {
  readonly sim: Simulation;
  readonly transport: ReplayTransport;
}

/**
 * One client of a recorded session: the live driver's clock over a transport that serves a finished
 * run's input. Each tick discards the replaying sim's own re-emissions first - the recording carries
 * the applied copies verbatim, so a re-emitted command would double-apply - then admits the recorded
 * frame, which restores every command to the tick and sequence it originally took.
 */
export class ReplayDriver extends TickDriver {
  private readonly sim: Simulation;
  private readonly transport: ReplayTransport;

  constructor(options: ReplayDriverOptions) {
    super(options);
    this.sim = options.sim;
    this.transport = options.transport;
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
    this.transport.submit();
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
    this.sim.commands.discardPending();
    for (const command of frame.commands) this.sim.enqueueAt(command.envelope, tick, command.sequence);
    this.sim.step();
    if (tick === this.endTick) this.setPaused(true);
    return true;
  }
}
