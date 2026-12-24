const MS_PER_SECOND = 1000;
/** How many keys are remembered; past it the oldest go, so a flood of new keys cannot fill the memory. */
const MAX_KEYS = 100_000;
/** Spent keys are dropped each time this many new ones came. */
const SWEEP_EVERY = 1000;

/** How often one key may do something: `amount` at once, given back evenly over `windowMs`. */
export interface Budget {
  readonly name: string;
  readonly amount: number;
  readonly windowMs: number;
}

/** One use of a budget by a key; `share` multiplies its amount for a key many clients share. */
export interface Claim {
  readonly budget: Budget;
  readonly key: string;
  readonly share?: number;
}

/**
 * Rate limits in memory. Each key holds one number, the time its budget is whole again: a use moves it
 * by the time one use takes to come back, and is refused while it would pass the window. So a key that
 * spent its budget gets single uses back instead of a long lockout.
 */
export class RateLimiter {
  private readonly wholeAt = new Map<string, number>();
  private added = 0;

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Takes one use of every claim, or none; returns null, or the seconds until all of them allow it. */
  take(claims: readonly Claim[]): number | null {
    const now = this.now();
    let wait = 0;
    const next = claims.map((claim) => {
      const at = Math.max(now, this.wholeAt.get(keyOf(claim)) ?? now) + costOf(claim);
      wait = Math.max(wait, at - now - claim.budget.windowMs);
      return [keyOf(claim), at] as const;
    });
    // Rounding in the additions above is far below the millisecond.
    if (wait >= 1) return Math.ceil(wait / MS_PER_SECOND);
    for (const [key, at] of next) this.set(key, at, now);
    return null;
  }

  /** Gives back what `take` took, for a use that turned out not to count. */
  giveBack(claims: readonly Claim[]): void {
    for (const claim of claims) {
      const at = this.wholeAt.get(keyOf(claim));
      if (at !== undefined) this.wholeAt.set(keyOf(claim), at - costOf(claim));
    }
  }

  private set(key: string, at: number, now: number): void {
    if (!this.wholeAt.has(key)) {
      this.added += 1;
      if (this.added % SWEEP_EVERY === 0) {
        for (const [known, whole] of this.wholeAt) if (whole <= now) this.wholeAt.delete(known);
      }
      const oldest = this.wholeAt.size < MAX_KEYS ? undefined : this.wholeAt.keys().next().value;
      if (oldest !== undefined) this.wholeAt.delete(oldest);
    }
    this.wholeAt.set(key, at);
  }
}

function keyOf({ budget, key }: Claim): string {
  return `${budget.name}:${key}`;
}

function costOf({ budget, share = 1 }: Claim): number {
  return budget.windowMs / (budget.amount * share);
}
