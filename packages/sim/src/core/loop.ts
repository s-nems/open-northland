/** Approximation: the base game clock advances at 12 simulation ticks per second. */
export const TICKS_PER_SECOND = 12;
export const MS_PER_TICK = 1000 / TICKS_PER_SECOND;
const SECONDS_PER_MINUTE = 60;
/** Match ticks in one minute of game time at the base clock. */
export const TICKS_PER_MINUTE = SECONDS_PER_MINUTE * TICKS_PER_SECOND;

/**
 * Fixed-timestep driver. The sim advances in whole ticks at a fixed rate while the renderer runs as fast
 * as the display allows and interpolates the leftover fraction, which is what keeps the simulation
 * deterministic regardless of frame rate. Holds no game state and reads no wall clock: the caller passes
 * elapsed milliseconds.
 */
export class FixedTimestep {
  private accumulatorMs = 0;
  private dropped = 0;
  private readonly maxStepsPerFrame: number;
  private readonly owedTicksOnRefusal: number;

  constructor(maxStepsPerFrame = 5, owedTicksOnRefusal = maxStepsPerFrame) {
    this.maxStepsPerFrame = maxStepsPerFrame;
    this.owedTicksOnRefusal = owedTicksOnRefusal;
  }

  /**
   * Ticks the cap has discarded since construction, to the nearest whole tick. Dropping the backlog is
   * what stops a death spiral, but an unreported drop makes a requested playback speed a lie: a speed
   * multiplier cannot be delivered below `speed * TICKS_PER_SECOND / maxSteps` fps.
   */
  get droppedTicks(): number {
    return this.dropped;
  }

  /** The per-frame step cap that produces those drops. */
  get maxSteps(): number {
    return this.maxStepsPerFrame;
  }

  /**
   * Feed elapsed real time; invoke `step` once per due tick (capped to avoid a death spiral).
   * Returns the interpolation alpha in [0,1) for the renderer to blend prev->current state.
   */
  advance(elapsedMs: number, step: () => void): number {
    return this.advanceWhile(elapsedMs, () => {
      step();
      return true;
    });
  }

  /**
   * {@link advance} for a caller that may refuse a tick, such as a session waiting for the inputs of
   * the tick it is about to run. A refusal holds the owed time at `owedTicksOnRefusal`: by default a
   * short wait is made up over the following frames, while a long one does not bank minutes of wall
   * clock that would then be spent as a sprint or written off as dropped ticks. The alpha is clamped
   * to one tick, so a held frame draws the last tick's state rather than extrapolating past it.
   */
  advanceWhile(elapsedMs: number, step: () => boolean): number {
    this.accumulatorMs += elapsedMs;
    let steps = 0;
    while (this.accumulatorMs >= MS_PER_TICK && steps < this.maxStepsPerFrame) {
      if (!step()) {
        this.accumulatorMs = Math.min(this.accumulatorMs, this.owedTicksOnRefusal * MS_PER_TICK);
        break;
      }
      this.accumulatorMs -= MS_PER_TICK;
      steps++;
    }
    // Rounded, not floored: repeated subtraction leaves the accumulator a hair under a whole multiple,
    // which would under-report every frame.
    if (steps === this.maxStepsPerFrame && this.accumulatorMs > MS_PER_TICK) {
      this.dropped += Math.round(this.accumulatorMs / MS_PER_TICK);
      this.accumulatorMs = 0;
    }
    return Math.min(this.accumulatorMs / MS_PER_TICK, 1);
  }
}
