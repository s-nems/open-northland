import { RelayState } from '@open-northland/net-client';
import type { ServerMessage, WaitReason } from '@open-northland/net-protocol';
import { Judge } from '../../src/relay/ranked/judge/judge.js';
import type { EndReport } from '../../src/relay/ranked/judge/player.js';
import type { JudgeNotice, Verdict } from '../../src/relay/ranked/judge/rulings.js';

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
/** Steps the relay waits for a fresh copy before a client that came back without a world goes on from an old
 *  one, which is so many ticks behind. */
const FRESH_COPY_STEPS = 10;
const OLD_COPY_TICKS = 200;
const RANKED_SPEED = 3;
const HASH = '1234abcd';
const NICKS = ['Ania', 'Bjorn'] as const;

type Link = 'here' | 'gone' | 'silent' | 'loading';

export type Move =
  | 'nothing'
  /** The cheat's link and client: there, cut, half open, or connected and never loading. */
  | Link
  /** Open the game a second time, which takes the seat over between two polls and loads nothing yet. */
  | 'replace'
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
  /** Come back without a world, for the other one to send a copy of its own. */
  | 'reload'
  /** Name a world the relay never gave it, so that every copy the relay has looks old for it. */
  | 'claimWorld'
  /** Lie about a digest; then send the copy asked for, one that does not load, or one of another world. No
   *  copy goes out without one of these. */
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
  'replace',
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
  'reload',
  'claimWorld',
  'differ',
  'sendCopy',
  'sendRubbish',
  'sendForgery',
];

export interface DuelPlan {
  /** Steps the honest player's world takes to load, at first and again after a cut before the start. The cheat
   *  begins with a world, or connected without one until it moves. */
  readonly loadSteps: number;
  readonly cheatLoads: boolean;
  /** The tick the world ends on, and who wins there. */
  readonly endTick: number;
  readonly winner: number;
  /** The honest player takes every win offered; otherwise the judge's own time limits have to end it. */
  readonly claims: boolean;
  /** Steps in which the honest player's link is cut, too few to use an allowance up. */
  readonly cutAt: number;
  readonly cutSteps: number;
  /** It comes back from that without its world, and runs an old copy so many steps when no fresh one comes;
   *  null when it keeps its world. */
  readonly replaySteps: number | null;
  /** Steps it takes to send a copy of its own world. */
  readonly exportSteps: number;
}

/** One client as the relay sees it. */
class Client {
  link: Link = 'here';
  /** Its world is not there before this step. */
  loadedAt = 0;
  acked = 0;
  /** Waits for a copy of the other world, or stands in one that never runs. */
  wantsCopy = false;
  /** It came back without a world: it waits for a fresh copy, then runs what an old one leaves it to run. */
  reloaded = false;
  replaying = 0;
  /** Since when it wants a copy, and whether the relay took one for it and did not hand it over. */
  wantsSince = 0;
  copyCame = false;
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
  /** Its client took no orders though the clock ran. */
  ordersStuck = false;
  /** The relay holds it against the honest player that it sent no copy. */
  blamedForCopy = false;
  gaveUp = false;
  cheatGaveUp = false;
  /** The cheat cut its link before the clock ran. */
  cheatBrokeStart = false;
  private end: { readonly tick: number; readonly winner: number };
  private inRoom = true;
  private invents = false;
  private halts = false;
  private trails = false;
  private crawls = false;
  private claimsWorld = false;
  private paused = false;
  private waiting = '[]';
  /** What the honest player's client makes of the relay's words. A forked duel reads the clock of the first. */
  private readonly client = new RelayState(NICKS[HONEST], () => this.step * STEP_MS);

  constructor(private readonly plan: DuelPlan) {
    this.end = { tick: plan.endTick, winner: plan.winner };
    this.honest.loadedAt = plan.loadSteps;
    if (plan.cheatLoads) this.cheat.link = 'loading';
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
        if (move === 'gone' && !judge.started) this.cheatBrokeStart = true;
        cheat.link = move;
        return;
      case 'replace':
        if (!judge.started) this.cheatBrokeStart = true;
        cheat.since = this.step;
        cheat.link = 'loading';
        judge.linkBroke(CHEAT);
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
        if (judge.pause(CHEAT) === null) this.setPaused(true);
        return;
      case 'resume':
        this.resume();
        return;
      case 'claim':
        judge.claimWin(CHEAT);
        return;
      case 'wait':
        judge.keepWaiting(CHEAT);
        return;
      case 'resign':
        this.cheatGaveUp = true;
        judge.resign(CHEAT);
        return;
      case 'leave':
        this.cheatGaveUp = true;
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
      case 'reload':
        if (cheat.link === 'here' && inStep(cheat) && judge.started) this.loseWorld(cheat);
        return;
      case 'claimWorld':
        this.claimsWorld = true;
        return;
      case 'differ':
        this.differ();
        return;
      case 'sendCopy':
      case 'sendRubbish':
      case 'sendForgery':
        if (inStep(this.honest) || this.honest.link !== 'here' || !inStep(cheat) || cheat.link !== 'here')
          return;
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

  /** Digests are compared on a tick both worlds ran, which one that stands in a rubbish copy never does. */
  private differ(): void {
    const { honest, cheat, judge } = this;
    if (
      !judge.started ||
      honest.stuck ||
      ![honest, cheat].every((client) => client.link === 'here' && inStep(client))
    )
      return;
    const [seat, client] = cheat.since > honest.since ? [CHEAT, cheat] : [HONEST, honest];
    client.wantsCopy = true;
    client.wantsSince = this.step;
    client.copyCame = false;
    judge.diverged(seat, Math.min(honest.acked, cheat.acked));
  }

  /** The relay hands a client a copy of the other one's world. */
  private give(client: Client, seat: number): void {
    const sender = client === this.cheat ? this.honest : this.cheat;
    client.wantsCopy = false;
    client.reloaded = false;
    client.replaying = 0;
    client.acked = Math.min(sender.acked, this.tick);
    this.judge.restored(seat, { from: seat === HONEST ? CHEAT : HONEST, tick: client.acked });
  }

  private loseWorld(client: Client): void {
    client.reloaded = true;
    client.stuck = false;
    client.replaying = 0;
    client.wantsSince = this.step;
    client.copyCame = false;
  }

  /** The way back of a client without a world when no fresh copy comes: an old one, and every tick since. */
  private replay(client: Client, seat: number, other: Client, steps: number): void {
    if (!client.reloaded || client.link !== 'here') return;
    if (client.replaying > 0) {
      client.replaying--;
      if (client.replaying > 0) return;
      client.reloaded = false;
      client.acked = Math.min(this.tick, this.end.tick);
      return;
    }
    const mayCome = other.link === 'here' && inStep(other);
    if (steps === 0 || (mayCome && this.step - client.wantsSince < FRESH_COPY_STEPS)) return;
    client.replaying = steps;
    client.acked = Math.max(0, this.tick - OLD_COPY_TICKS);
    this.judge.restored(seat, { from: seat, tick: client.acked });
  }

  private resume(): void {
    if (this.judge.resume() === null && this.paused) this.setPaused(false);
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.tellClock();
  }

  private tellClock(): void {
    const { tick, paused } = this;
    this.tell({ kind: 'clock', tick: tick + 1, speed: RANKED_SPEED, paused, by: null, governed: null });
  }

  private tell(message: ServerMessage): void {
    if (this.honest.link === 'here') this.client.apply(message);
  }

  private tellNotices(notices: readonly JudgeNotice[]): void {
    for (const notice of notices) {
      if (notice.kind === 'countdown') this.tell(notice);
      else {
        const { seat, ...absence } = notice;
        this.tell({ ...absence, nick: NICKS[seat] ?? '' });
      }
    }
  }

  private tellWaiting(): void {
    this.tell({ kind: 'waiting', for: JSON.parse(this.waiting) });
  }

  /** What the honest player and its client do by themselves. */
  private answer(): void {
    const { honest, cheat, judge, plan, step } = this;
    if (step === plan.cutAt) {
      honest.link = 'gone';
      this.client.linkLost();
    }
    if (honest.link === 'gone' && step === plan.cutAt + plan.cutSteps) {
      honest.link = 'here';
      honest.since = step;
      if (judge.started) this.tellClock();
      else honest.loadedAt = step + plan.loadSteps;
      this.tellWaiting();
      this.tellNotices(judge.currentNotices());
      if (plan.replaySteps !== null && judge.started && !honest.wantsCopy) this.loseWorld(honest);
    }
    if (this.gaveUp || honest.link !== 'here') return;
    this.resume();
    const isAsked = !inStep(cheat) && !cheat.copyCame && cheat.link !== 'gone' && inStep(honest);
    if (isAsked && step >= Math.max(cheat.wantsSince, honest.since) + plan.exportSteps) {
      if (this.claimsWorld && cheat.wantsCopy) cheat.copyCame = true;
      else this.give(cheat, CHEAT);
    }
    if (plan.claims) judge.claimWin(HONEST);
    if (this.ended && inStep(honest) && !honest.stuck && honest.acked === this.end.tick)
      judge.report(HONEST, report(this.end.tick, this.end.winner));
  }

  private advance(): void {
    this.step++;
    const { honest, cheat, judge, plan } = this;
    if (judge.clockRuns && (!this.crawls || this.step % CRAWL_STEPS === 0)) {
      this.tick++;
      this.tell({ kind: 'frame', tick: this.tick, commands: [] });
      const plays = honest.link === 'here' && inStep(honest) && !this.ended;
      if (plays && this.client.ranked.countdownOwed !== null) this.ordersStuck = true;
    } else this.stoodStill++;
    this.replay(honest, HONEST, cheat, plan.replaySteps ?? 0);
    this.replay(cheat, CHEAT, honest, 0);
    if (honest.link === 'here' && inStep(honest) && !honest.stuck)
      honest.acked = Math.max(honest.acked, Math.min(this.tick, this.end.tick));
    if (cheat.link === 'here' && inStep(cheat) && !this.halts) {
      const got = this.trails ? this.tick - TRAIL_TICKS : this.tick;
      const last = this.invents ? got : Math.min(got, this.plan.endTick);
      cheat.acked = Math.max(cheat.acked, last);
    }
    const ran = judge.started;
    const waited = [this.waitedFor(honest), this.waitedFor(cheat)];
    judge.advance(
      this.step * STEP_MS,
      new Map(
        ([honest, cheat] as const).map((client, seat) => [
          seat,
          {
            waitedFor: waited[seat] ?? null,
            crawls: client === cheat && this.crawls && client.link === 'here',
            ackedTick: client.acked,
            copyDue: inStep(client) || client.copyCame ? null : this.tick,
          },
        ]),
      ),
    );
    if (judge.started && !ran) this.tellClock();
    const told = JSON.stringify(
      waited.flatMap((reason, seat) =>
        reason === null || !judge.waitsFor(seat) ? [] : [{ nick: NICKS[seat], reason, voteAfterMs: 0 }],
      ),
    );
    if (told !== this.waiting) {
      this.waiting = told;
      this.tellWaiting();
    }
    this.tellNotices(judge.takeNotices());
    for (const record of judge.takeRecords())
      if (record.kind === 'fault' && record.what === 'worldWithheld' && record.seat === HONEST)
        this.blamedForCopy = true;
  }

  private waitedFor(client: Client): WaitReason | null {
    if (client.link === 'here' && this.step < client.loadedAt) return 'loading';
    if (client.link === 'here' && client.reloaded) {
      client.returning = true;
      return 'loading';
    }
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

/** It stands in a world of its own, which it can send and which its word is about. */
function inStep({ wantsCopy, reloaded }: Client): boolean {
  return !wantsCopy && !reloaded;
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
