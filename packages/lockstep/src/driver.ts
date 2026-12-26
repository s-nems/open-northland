import {
  type CommandEnvelope,
  type ExportSaveOptions,
  exportSaveGame,
  FixedTimestep,
  type SaveGame,
  type Simulation,
} from '@open-northland/sim';
import type { SessionTransport } from './transport.js';

/** Tempo and pause as the session owns them, so a server clock can replace this without the HUD
 *  changing. */
export interface SessionClock {
  readonly paused: boolean;
  readonly speed: number;
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
}

/** What a frame loop drives: elapsed display time in, the interpolation alpha out, and the way to hand
 *  the session a command. A relayed client stands in for the plain driver behind this. */
export interface SessionDriver extends SessionClock {
  /** Ticks the per-frame cap has discarded over the session. */
  readonly droppedTicks: number;
  readonly maxStepsPerFrame: number;
  advance(elapsedMs: number, onTick?: () => void): number;
  submit(envelope: CommandEnvelope): void;
  captureSave(options?: ExportSaveOptions): SaveGame | Promise<SaveGame>;
}

/** What a {@link TickDriver} is made with. */
export interface TickDriverOptions {
  /** Wall-clock multiplier the session starts at; default 1. */
  readonly speed?: number;
  readonly paused?: boolean;
}

/**
 * The clock every session driver runs on: it turns elapsed display time into whole ticks, at the
 * session's speed, and runs them through `runTick` until that refuses one.
 */
export abstract class TickDriver implements SessionDriver {
  private readonly timestep: FixedTimestep;
  private speedMultiplier = 1;
  private pausedFlag: boolean;
  /** Held across frames so a session that stands still keeps drawing at the fraction it stopped on. */
  private alpha = 1;
  /** Bound once, so a frame never mints a fresh closure for the timestep. */
  private onTick: (() => void) | undefined;
  private readonly stepTick = (): boolean => {
    if (!this.runTick()) return false;
    this.onTick?.();
    return true;
  };

  /** `owedTicksOnRefusal` is the owed time a refused tick keeps, in ticks; default one frame's worth. */
  protected constructor(options: TickDriverOptions, owedTicksOnRefusal?: number) {
    this.timestep = new FixedTimestep(undefined, owedTicksOnRefusal);
    this.pausedFlag = options.paused ?? false;
    if (options.speed !== undefined) this.setSpeed(options.speed);
  }

  get paused(): boolean {
    return this.pausedFlag;
  }

  get speed(): number {
    return this.speedMultiplier;
  }

  /** Ticks the per-frame cap has discarded; the session ran slower than the requested speed. */
  get droppedTicks(): number {
    return this.timestep.droppedTicks;
  }

  get maxStepsPerFrame(): number {
    return this.timestep.maxSteps;
  }

  setPaused(paused: boolean): void {
    this.pausedFlag = paused;
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new Error(`session speed must be a positive number, got ${speed}`);
    }
    this.speedMultiplier = speed;
  }

  /**
   * Feed elapsed real time and run the ticks it earns, as far as `runTick` admits them. `onTick` runs
   * after each applied tick. Returns the renderer's interpolation alpha, which a paused session holds
   * where it stood.
   */
  advance(elapsedMs: number, onTick?: () => void): number {
    if (this.pausedFlag) return this.alpha;
    this.onTick = onTick;
    this.alpha = this.timestep.advanceWhile(elapsedMs * this.speedMultiplier, this.stepTick);
    return this.alpha;
  }

  /** Run the next tick if its input is there and the session is not paused, reporting whether it ran:
   *  tick admission without a display clock. */
  abstract runTick(): boolean;
  abstract submit(envelope: CommandEnvelope): void;
  abstract captureSave(options?: ExportSaveOptions): SaveGame;
}

export interface LockstepDriverOptions extends TickDriverOptions {
  readonly sim: Simulation;
  readonly transport: SessionTransport;
  /** Owed time a refused tick keeps, in ticks; default one frame's worth. A transport that paces the
   *  elapsed time itself keeps one, so a wait does not leave a debt that drains its buffer. */
  readonly owedTicksOnRefusal?: number;
}

/** One client of a session: it runs a tick only once the transport has handed over that tick's
 *  complete input. */
export class LockstepDriver extends TickDriver {
  private readonly sim: Simulation;
  private readonly transport: SessionTransport;

  constructor(options: LockstepDriverOptions) {
    super(options, options.owedTicksOnRefusal);
    this.sim = options.sim;
    this.transport = options.transport;
  }

  captureSave(options: ExportSaveOptions = {}): SaveGame {
    if (this.transport.pendingFrames === undefined)
      throw new Error('This transport requires its authority to capture pending orders');
    const continuation = this.transport
      .pendingFrames()
      .flatMap((frame) =>
        [...frame.commands]
          .sort((a, b) => a.sequence - b.sequence)
          .map(({ envelope }) => ({ applyTick: frame.tick, envelope })),
      );
    return exportSaveGame(this.sim, {
      ...options,
      continuation: [...(options.continuation ?? []), ...continuation],
    });
  }

  /** Hand one authorized envelope to the session, which decides the tick it applies at. */
  submit(envelope: CommandEnvelope): void {
    this.transport.submit(envelope, this.sim.tick);
  }

  runTick(): boolean {
    if (this.paused) return false;
    const tick = this.sim.tick + 1;
    const frame = this.transport.take(tick);
    if (frame === null) return false;
    for (const command of frame.commands) this.sim.enqueueAt(command.envelope, tick, command.sequence);
    this.sim.step();
    return true;
  }
}
