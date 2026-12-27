import { RANKED_COUNTDOWN_MS } from '@open-northland/net-protocol';
import type { JudgedPlayer } from './player.js';
import type { CountdownNotice } from './rulings.js';

/**
 * The countdown the players hear before the clock runs its first tick, and before it runs on after a pause or a
 * return. While one is due the clock may not run. It needs both players: a player who drops out stops it, and it goes
 * on from there. Begun anew, one short silence after another would put the clock off for ever.
 */
export class Countdown {
  /** What the clock is to be counted down to; null while no countdown is due. */
  private due: CountdownNotice['cause'] | null = 'start';
  /** What is left; null before it begins. */
  private leftMs: number | null = null;
  /** It has begun, and stands until a player who dropped out is back. */
  private stands = false;
  /** What was left as the players were last told. */
  private toldMs = 0;
  /** Whose return the one that is due follows, and who pays for it; null after a pause and before the first tick. */
  private payer: JudgedPlayer | null = null;
  private hasReachedStart = false;

  get isDue(): boolean {
    return this.due !== null;
  }

  /** The countdown to the clock's first tick is over. */
  get started(): boolean {
    return this.hasReachedStart;
  }

  /** What a player who lost its view of the match has to be told again; null when there is nothing. A countdown that
   *  has not moved yet was just told to everybody. */
  get current(): CountdownNotice | null {
    const { due, leftMs } = this;
    if (due === null || leftMs === null || this.stands || leftMs >= this.toldMs) return null;
    return { kind: 'countdown', ms: Math.ceil(leftMs), cause: due };
  }

  /** The clock may run on only after a countdown, which follows a pause or the return of `payer`. If returns cost
   *  nothing, one after another would put the match off for free. */
  owe(payer: JudgedPlayer | null = null): void {
    this.due = 'resume';
    this.payer = payer;
  }

  pass(ms: number): void {
    if (this.leftMs === null || this.stands) return;
    this.leftMs -= ms;
    this.payer?.payCountdown(ms);
  }

  /** Begin the countdown that is due, or go on with one that stood, when both players are there; without one of them
   *  it stands. Returns what the players have to be told. */
  goOn(areBothThere: boolean): CountdownNotice | null {
    if (this.due === null) return null;
    if (!areBothThere) {
      this.stands = this.leftMs !== null;
      return null;
    }
    let notice: CountdownNotice | null = null;
    if (this.leftMs === null || this.stands) {
      this.leftMs ??= Math.min(RANKED_COUNTDOWN_MS, this.payer?.leftOf('loading') ?? RANKED_COUNTDOWN_MS);
      this.stands = false;
      this.toldMs = this.leftMs;
      if (this.leftMs > 0) notice = { kind: 'countdown', ms: Math.ceil(this.leftMs), cause: this.due };
    }
    this.endAtZero();
    return notice;
  }

  /** The clock may run once nothing is left. */
  endAtZero(): void {
    if (this.leftMs === null || this.stands || this.leftMs > 0) return;
    this.stop();
    this.hasReachedStart = true;
    this.due = null;
  }

  /** A pause or the verdict breaks it off. A countdown that was due still is, and begins anew. */
  stop(): void {
    this.leftMs = null;
    this.stands = false;
  }
}
