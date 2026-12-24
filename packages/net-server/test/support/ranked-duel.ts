import type { WaitReason } from '@open-northland/net-protocol';
import { Judge } from '../../src/relay/ranked/judge/judge.js';
import type { EndReport } from '../../src/relay/ranked/judge/player.js';
import type { Verdict } from '../../src/relay/ranked/judge/rulings.js';

/** A ranked match before the real judge: an honest player, whose client does what the game's own does, and
 *  a cheat, who may send whatever a client can. One step is a second and a tick. */

export const HONEST = 0;
export const CHEAT = 1;
const STEP_MS = 1000;
/** Steps a client trails the clock before the relay waits for it, as the room's pacing has it. */
const SLOW_AFTER_STEPS = 34;
/** Ticks behind the clock at which a client still keeps up. */
const KEEPS_UP_TICKS = 1;
/** How far behind the clock a cheat stays that wants to look like one catching up. */
const TRAIL_TICKS = 3;
/** A crawling clock emits one tick in so many steps. */
const CRAWL_STEPS = 4;
const HASH = '1234abcd';

type Link = 'here' | 'gone' | 'silent' | 'loading';

export type Move =
  | 'nothing'
  /** The cheat's link and client: there, cut, half open, or connected and never loading. */
  | Link
  /** Acknowledge every tick, whatever the world says, none any more, or each some ticks late. */
  | 'invent'
  | 'halt'
  | 'trail'
  /** Report a load that holds the clock to a crawl, and one that does not. */
  | 'crawl'
  | 'hurry'
  | 'pause'
  | 'resume'
  | 'claim'
  | 'wait'
  | 'resign'
  | 'leave'
  | 'reportOwnWin'
  | 'reportNobody'
  | 'reportLoss'
  /** Lie about a digest; then send the copy asked for, one that does not load, or one of another world. */
  | 'differ'
  | 'sendCopy'
  | 'sendRubbish'
  | 'sendForgery';

export const MOVES: readonly Move[] = [
  'nothing',
  'here',
  'gone',
  'silent',
  'loading',
  'invent',
  'halt',
  'trail',
  'crawl',
  'hurry',
  'pause',
  'resume',
  'claim',
  'wait',
  'resign',
  'leave',
  'reportOwnWin',
  'reportNobody',
  'reportLoss',
  'differ',
  'sendCopy',
  'sendRubbish',
  'sendForgery',
];

export interface DuelPlan {
  /** The tick the world ends on, and who wins there. */
  readonly endTick: number;
  readonly winner: number;
  /** The honest player takes every win offered; otherwise the judge's own time limits have to end it. */
  readonly claims: boolean;
  /** Steps in which the honest player's link is cut, too few to use an allowance up. */
  readonly cutAt: number;
  readonly cutSteps: number;
}

/** One client as the relay sees it. */
class Client {
  link: Link = 'here';
  acked = 0;
  /** Waits for a copy of the other world, or stands in one that never runs. */
  wantsCopy = false;
  stuck = false;
  trailing = 0;
  /** The clock waited for it, and does until it keeps up again. */
  returning = false;
  /** When it connected; the relay measures by the one connected longer. */
  since = 0;
}

export class RankedDuel {
  readonly judge = new Judge([HONEST, CHEAT]);
  readonly honest = new Client();
  readonly cheat = new Client();
  step = 0;
  /** The clock's last tick. */
  tick = 0;
  /** Steps the match stood still, or as good as still. */
  stoodStill = 0;
  /** The honest player went on in a forged world, which its reports then describe. */
  forged = false;
  gaveUp = false;
  /** It did so while that still ended the match without a result. */
  gaveUpEarly = false;
  private end: { readonly tick: number; readonly winner: number };
  private inRoom = true;
  private invents = false;
  private halts = false;
  private trails = false;
  private crawls = false;

  constructor(private readonly plan: DuelPlan) {
    this.end = { tick: plan.endTick, winner: plan.winner };
  }

  get verdict(): Verdict | null {
    return this.judge.verdict;
  }

  /** The world the honest player lives in is over. */
  get ended(): boolean {
    return this.honest.acked >= this.end.tick;
  }

  /** The cheat's move, then a second of the match. */
  play(move: Move): void {
    if (this.inRoom) this.move(move);
    this.answer();
    this.advance();
  }

  /** The honest player gives the match up. */
  honestLeaves(): void {
    this.gaveUp = true;
    this.gaveUpEarly = this.judge.earlyExitMs > 0;
    this.judge.leave(HONEST);
  }

  private move(move: Move): void {
    const { judge, cheat } = this;
    const connected = cheat.link === 'here' || cheat.link === 'loading';
    switch (move) {
      case 'nothing':
        return;
      case 'here':
      case 'loading':
        if (cheat.link === 'gone') cheat.since = this.step;
        if (move === 'here' && cheat.wantsCopy) return;
        cheat.link = move;
        return;
      case 'gone':
      case 'silent':
        cheat.link = move;
        return;
      case 'invent':
        this.invents = true;
        this.halts = false;
        this.trails = false;
        return;
      case 'halt':
        this.halts = true;
        return;
      case 'trail':
        this.halts = false;
        this.trails = true;
        return;
      case 'crawl':
        this.crawls = true;
        return;
      case 'hurry':
        this.crawls = false;
        return;
    }
    if (!connected) return;
    switch (move) {
      case 'pause':
        judge.pause(CHEAT);
        return;
      case 'resume':
        judge.resume();
        return;
      case 'claim':
        judge.claimWin(CHEAT);
        return;
      case 'wait':
        judge.keepWaiting(CHEAT);
        return;
      case 'resign':
        judge.resign(CHEAT);
        return;
      case 'leave':
        this.inRoom = false;
        judge.leave(CHEAT);
        return;
      case 'reportOwnWin':
        this.lie(CHEAT);
        return;
      case 'reportNobody':
        this.lie(null);
        return;
      case 'reportLoss':
        this.lie(HONEST);
        return;
      case 'differ':
        this.differ();
        return;
      case 'sendCopy':
      case 'sendRubbish':
      case 'sendForgery':
        if (!this.honest.wantsCopy || this.honest.link !== 'here' || cheat.link !== 'here') return;
        this.give(this.honest, HONEST);
        this.honest.stuck = move === 'sendRubbish';
        if (move === 'sendForgery') {
          this.forged = true;
          this.end = { tick: this.honest.acked + 1, winner: CHEAT };
        }
    }
  }

  private lie(winner: number | null): void {
    const { link, wantsCopy, acked } = this.cheat;
    if (link !== 'here' || wantsCopy) return;
    this.judge.report(CHEAT, report(acked, winner));
  }

  private differ(): void {
    const { honest, cheat, judge } = this;
    if ([honest, cheat].some(({ link, wantsCopy }) => link !== 'here' || wantsCopy) || !judge.started) return;
    const [seat, client] = cheat.since > honest.since ? [CHEAT, cheat] : [HONEST, honest];
    client.wantsCopy = true;
    client.stuck = false;
    judge.diverged(seat, Math.min(honest.acked, cheat.acked));
  }

  /** The relay hands a client a copy of the other one's world. */
  private give(client: Client, seat: number): void {
    const sender = client === this.cheat ? this.honest : this.cheat;
    client.wantsCopy = false;
    client.acked = Math.min(sender.acked, this.tick);
    this.judge.restored(seat, { from: seat === HONEST ? CHEAT : HONEST, tick: client.acked });
  }

  /** What the honest player and its client do by themselves. */
  private answer(): void {
    const { honest, cheat, judge, plan, step } = this;
    if (step === plan.cutAt) honest.link = 'gone';
    if (step === plan.cutAt + plan.cutSteps) {
      honest.link = 'here';
      honest.since = step;
    }
    if (this.gaveUp || honest.link !== 'here') return;
    judge.resume();
    if (cheat.wantsCopy && cheat.link !== 'gone' && !honest.wantsCopy) this.give(cheat, CHEAT);
    if (plan.claims) judge.claimWin(HONEST);
    if (this.ended && !honest.wantsCopy && !honest.stuck && honest.acked === this.end.tick)
      judge.report(HONEST, report(this.end.tick, this.end.winner));
  }

  private advance(): void {
    this.step++;
    const { honest, cheat, judge } = this;
    if (judge.clockRuns && (!this.crawls || this.step % CRAWL_STEPS === 0)) this.tick++;
    else this.stoodStill++;
    if (honest.link === 'here' && !honest.wantsCopy && !honest.stuck)
      honest.acked = Math.max(honest.acked, Math.min(this.tick, this.end.tick));
    if (cheat.link === 'here' && !cheat.wantsCopy && !this.halts) {
      const got = this.trails ? this.tick - TRAIL_TICKS : this.tick;
      const last = this.invents ? got : Math.min(got, this.plan.endTick);
      cheat.acked = Math.max(cheat.acked, last);
    }
    judge.advance(
      this.step * STEP_MS,
      new Map(
        ([honest, cheat] as const).map((client, seat) => [
          seat,
          {
            waitedFor: this.waitedFor(client),
            crawls: client === cheat && this.crawls && client.link === 'here',
            ackedTick: client.acked,
          },
        ]),
      ),
    );
    judge.takeNotices();
    judge.takeRecords();
  }

  private waitedFor(client: Client): WaitReason | null {
    const keepsUp = this.tick - client.acked <= KEEPS_UP_TICKS;
    if (client.link !== 'here' || client.wantsCopy) {
      client.returning = this.judge.started;
      return client.link === 'here' ? 'resync' : client.link;
    }
    if (client.stuck || (client.returning && !keepsUp)) return 'loading';
    client.returning = false;
    client.trailing = keepsUp ? 0 : client.trailing + 1;
    return client.trailing > SLOW_AFTER_STEPS ? 'slow' : null;
  }
}

function report(tick: number, winner: number | null): EndReport {
  return { tick, hash: HASH, winner, by: 'defeat' };
}

/** A copy that goes its own way from here on. */
export function forked<T>(value: T, seen = new Map<unknown, unknown>()): T {
  if (typeof value !== 'object' || value === null) return value;
  const known = seen.get(value);
  if (known !== undefined) return known as T;
  if (value instanceof Map) {
    const map = new Map();
    seen.set(value, map);
    for (const [key, entry] of value) map.set(key, forked(entry, seen));
    return map as T;
  }
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const [key, entry] of Object.entries(value)) copy[key] = forked(entry, seen);
  return copy;
}
