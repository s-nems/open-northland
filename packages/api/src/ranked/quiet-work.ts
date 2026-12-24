import { errorMessage, type Log } from '../log.js';

/** The hours, in UTC, when few play: 2 to 6 in the winter of central Europe. */
const NIGHT_FROM_HOUR = 1;
const NIGHT_TO_HOUR = 5;

export function isNight(now: number): boolean {
  const hour = new Date(now).getUTCHours();
  return hour >= NIGHT_FROM_HOUR && hour < NIGHT_TO_HOUR;
}

/** Somebody with work that can wait. It finds a piece itself each time, so nothing is planned twice. */
export interface QuietWorker {
  /** The next piece, null while there is none; `night` tells whether it may take one nobody waits for. */
  next(night: boolean): (() => Promise<void>) | null;
}

/** Does what no player's request waits for, one piece after another and never two at once. */
export class QuietWork {
  private working: Promise<void> | null = null;
  private closed = false;

  constructor(
    /** The first that has a piece goes first. */
    private readonly workers: readonly QuietWorker[],
    /** Epoch milliseconds. */
    private readonly now: () => number,
    private readonly log: Log,
  ) {}

  /** Looks for work, unless some is under way: that looks again by itself when it is done. */
  look(): void {
    if (this.working !== null || this.closed) return;
    this.working = this.work()
      // The next look tries again, so a piece that keeps failing does not go round without a pause.
      .catch((error: unknown) => this.log('quiet work failed', { error: errorMessage(error) }))
      .finally(() => {
        this.working = null;
      });
  }

  /** Waits until there is no more to do for now. */
  async idle(): Promise<void> {
    await this.working;
  }

  /** Takes up nothing more and waits for the piece under way. */
  async close(): Promise<void> {
    this.closed = true;
    await this.working;
  }

  private async work(): Promise<void> {
    while (!this.closed) {
      const piece = this.next();
      if (piece === null) return;
      await piece();
    }
  }

  private next(): (() => Promise<void>) | null {
    const night = isNight(this.now());
    for (const worker of this.workers) {
      const piece = worker.next(night);
      if (piece !== null) return piece;
    }
    return null;
  }
}
