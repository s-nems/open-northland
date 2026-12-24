import type { RankedReason, WaitReason } from '@open-northland/net-protocol';
import { sameResult } from '../../game/match-end.js';
import type { MatchResult } from '../../game/referee.js';
import {
  AUTO_CLAIM_MS,
  COUNTDOWN_MS,
  EARLY_EXIT_MS,
  LONE_REPORT_MS,
  LOST_TOGETHER_MS,
  MAX_STEP_MS,
} from './limits.js';
import { type EndReport, JudgedPlayer } from './player.js';

/** Where a player stands as the clock is polled. */
export interface Standing {
  /** Why the clock has to wait for the player; null when it need not. */
  readonly waitedFor: WaitReason | null;
  readonly ackedTick: number;
}

/** Seats stand for the players here. */
export interface Verdict {
  readonly winner: number | null;
  readonly reason: RankedReason;
  /** The end the players' worlds reached; null for a match that ended another way. */
  readonly result: MatchResult | null;
  /** The relay cannot vouch for the result: the match has to be run again from its recording. */
  readonly review: boolean;
  /** Who walked out of an `aborted` match. */
  readonly exit: number | null;
}

export type JudgeRefusal =
  | 'gameNotStarted'
  | 'gamePaused'
  | 'pausesSpent'
  | 'winNotOffered'
  | 'matchDecided'
  | 'resultAlreadyReported';

export interface CountdownNotice {
  readonly kind: 'countdown';
  readonly ms: number;
  readonly cause: 'start' | 'resume';
}

export interface AbsenceNotice {
  readonly kind: 'absence';
  readonly seat: number;
  readonly allowanceMs: number;
  readonly claimable: boolean;
  readonly autoClaimMs: number | null;
  /** It ends the match without a result. */
  readonly early: boolean;
}

export type JudgeNotice = CountdownNotice | AbsenceNotice;

/**
 * The rules of a ranked match between two players, from the moment their games start loading to the
 * verdict: when the clock may run, who keeps it waiting for how long, and who wins. It has no clock,
 * sends nothing and knows no world. `advance` alone moves its time and tells it where the players stand;
 * what they do in between happens at the time of the last one.
 */
export class Judge {
  private readonly players: readonly [JudgedPlayer, JudgedPlayer];
  private notices: JudgeNotice[] = [];
  private decided: Verdict | null = null;
  /** The judge's time: the poll times without the gaps longer than `MAX_STEP_MS`. */
  private time = 0;
  private polledAt: number | null = null;
  /** When the clock first ran; null before. */
  private startedAt: number | null = null;
  private paused = false;
  /** What the clock has yet to be counted down to. */
  private due: CountdownNotice['cause'] | null = 'start';
  /** What is left of the running countdown. */
  private countdownMs: number | null = null;
  /** How long a lone report has waited for a player who had the chance to make another. */
  private loneMs = 0;
  /** The worlds differed once, so what one of them says cannot stand alone. */
  private worldsDiffered = false;
  private needsReview = false;
  /** Per seat, the absence as the players were last told of it. */
  private readonly told = new Map<number, string>();

  constructor(seats: readonly [number, number]) {
    this.players = [new JudgedPlayer(seats[0]), new JudgedPlayer(seats[1])];
  }

  /** The verdict, once there is one; it never changes. */
  get verdict(): Verdict | null {
    return this.decided;
  }

  /** The clock waits for both players, but not for one whose world is done: the other's then runs to the
   *  same end, or past it. */
  get clockRuns(): boolean {
    if (!this.takesOrders) return false;
    return this.players.every(
      ({ report, absence, givenUp }) => report !== null || (absence === null && givenUp === null),
    );
  }

  /** The countdown to the clock's first tick is over. */
  get started(): boolean {
    return this.startedAt !== null;
  }

  /** A player may give orders while the match goes on, also while it waits for the other one. */
  get takesOrders(): boolean {
    return this.decided === null && !this.paused && this.due === null;
  }

  pausesLeft(seat: number): number {
    return this.player(seat).pausesLeft;
  }

  /** What is left to wait for the player before its absence costs it the match. */
  allowanceMs(seat: number): number {
    return Math.ceil(this.player(seat).allowanceMs);
  }

  /** The same for a player who is away from the match, whatever it is waited for now. */
  awayLeftMs(seat: number): number {
    return Math.ceil(this.player(seat).leftOf('away'));
  }

  /** How much longer giving up ends the match without a result. */
  get earlyExitMs(): number {
    const { startedAt } = this;
    return startedAt === null ? EARLY_EXIT_MS : Math.max(0, Math.ceil(startedAt + EARLY_EXIT_MS - this.time));
  }

  /** What there is to tell since the last call. */
  takeNotices(): readonly JudgeNotice[] {
    const { notices } = this;
    this.notices = [];
    return notices;
  }

  /** What a player who lost its view of the match has to be told again. A countdown that has not moved
   *  yet was just told to everybody. */
  currentNotices(): readonly JudgeNotice[] {
    const notices: JudgeNotice[] = [];
    if (this.decided !== null) return notices;
    for (const player of this.players) if (this.isAnnounced(player)) notices.push(this.absenceNotice(player));
    const { due, countdownMs } = this;
    if (due !== null && countdownMs !== null && countdownMs < COUNTDOWN_MS) {
      notices.push({ kind: 'countdown', ms: Math.ceil(countdownMs), cause: due });
    }
    return notices;
  }

  /** Time went on to `now`, and the players stand like this; a player who left needs no standing. */
  advance(now: number, standings: ReadonlyMap<number, Standing>): void {
    const elapsed = Math.min(Math.max(0, now - (this.polledAt ?? now)), MAX_STEP_MS);
    this.polledAt = now;
    if (this.decided !== null) return;
    this.pass(elapsed);
    for (const player of this.players) {
      const standing = standings.get(player.seat);
      if (standing !== undefined && player.inRoom) this.observe(player, standing);
    }
    this.settle();
  }

  pause(seat: number): JudgeRefusal | null {
    const player = this.player(seat);
    if (this.decided !== null) return 'matchDecided';
    if (!this.started) return 'gameNotStarted';
    if (this.paused) return null;
    // Whoever keeps the match waiting cannot stop the time that costs.
    if (player.absence !== null || player.givenUp !== null) return 'gamePaused';
    if (player.pausesLeft === 0) return 'pausesSpent';
    player.pausesLeft--;
    this.paused = true;
    this.countdownMs = null;
    return null;
  }

  /** Either player ends a pause. */
  resume(): JudgeRefusal | null {
    if (this.decided !== null) return 'matchDecided';
    if (!this.paused) return null;
    this.paused = false;
    this.due = 'resume';
    return null;
  }

  resign(seat: number): JudgeRefusal | null {
    if (this.decided !== null) return 'matchDecided';
    this.giveUp(this.player(seat), 'resigned');
    return null;
  }

  /** The player left the room and cannot come back. */
  leave(seat: number): void {
    const player = this.player(seat);
    player.inRoom = false;
    if (this.decided === null) this.giveUp(player, 'left');
  }

  claimWin(seat: number): JudgeRefusal | null {
    if (this.decided !== null) return 'matchDecided';
    const absent = this.opponent(this.player(seat));
    if (absent.absence === null || absent.absence.ranOut === null) return 'winNotOffered';
    this.forfeit(absent, 'absent');
    return null;
  }

  /** The player waits on past the other's allowance, and may still claim the win at any time. */
  keepWaiting(seat: number): JudgeRefusal | null {
    if (this.decided !== null) return 'matchDecided';
    const { absence } = this.opponent(this.player(seat));
    if (absence === null || absence.ranOut === null) return 'winNotOffered';
    absence.opponentWaits = true;
    this.settle();
    return null;
  }

  /** A player's world reached the end of the match. The first word of a player stands. */
  report(seat: number, report: EndReport): JudgeRefusal | null {
    if (this.decided !== null) return null;
    const player = this.player(seat);
    if (player.report !== null) return sameReport(player.report, report) ? null : 'resultAlreadyReported';
    player.report = report;
    this.settle();
    return null;
  }

  /** The player's world differed from the other's: what it reported says nothing. */
  diverged(seat: number): void {
    this.player(seat).report = null;
    this.worldsDiffered = true;
    this.needsReview = true;
  }

  /** A player goes on in a world the other one's client sent, which the relay cannot check. */
  restored(): void {
    this.needsReview = true;
  }

  /** The match ends here for a reason outside it: the relay stops, or the room cannot go on. */
  close(): void {
    // A room both players dropped out of is given up in the end as well.
    const nobodyLeft = this.players.every(({ absence }) => absence !== null && isLost(absence.reason));
    if (!this.started) this.decide(null, 'aborted');
    else this.decide(null, nobodyLeft ? 'absent' : 'server');
  }

  /** Charge the time since the last poll to what stood then. */
  private pass(elapsed: number): void {
    const from = this.time;
    this.time += elapsed;
    if (this.loneReportWaits()) this.loneMs += elapsed;
    if (this.paused) return;
    if (this.countdownMs !== null) this.countdownMs -= elapsed;
    const running = this.clockRuns;
    for (const player of this.players) {
      if (running) {
        player.refill(elapsed);
        continue;
      }
      const { absence } = player;
      if (absence === null || !this.spends(player)) continue;
      if (absence.ranOut !== null && !absence.opponentWaits) absence.unansweredMs += elapsed;
      player.spend(elapsed, from);
    }
  }

  /** A world being replaced waits for the opponent's copy: its time stands while nobody is there to
   *  send one. */
  private spends(player: JudgedPlayer): boolean {
    return player.absence?.reason !== 'resync' || this.isThere(this.opponent(player));
  }

  private observe(player: JudgedPlayer, standing: Standing): void {
    player.ackedTick = standing.ackedTick;
    // A first load may keep a slow machine from answering at all.
    const loads = !this.started && standing.waitedFor === 'silent';
    const waitedFor = loads ? 'loading' : standing.waitedFor;
    if (waitedFor === null) {
      player.absence = null;
      return;
    }
    // Whoever gave up while there is waited for no longer.
    if (player.absence === null && player.givenUp !== null) return;
    player.absence ??= {
      reason: waitedFor,
      early: this.isEarly(),
      lostAt: null,
      ranOut: null,
      opponentWaits: false,
      unansweredMs: 0,
    };
    player.absence.reason = waitedFor;
    player.absence.lostAt = isLost(waitedFor) ? (player.absence.lostAt ?? this.time) : null;
  }

  private settle(): void {
    if (this.decided !== null || this.judgeReports()) return;
    if (this.judgeGivingUp() || this.judgeAbsences()) return;
    this.countDown();
    this.announceAbsences();
  }

  /** Once a player's world reached the end, only the other's word is waited for: a leave or a drop of
   *  either changes nothing about it. True while a report stands. */
  private judgeReports(): boolean {
    const [first, second] = this.players;
    if (first.report !== null && second.report !== null) {
      if (sameReport(first.report, second.report)) this.decideByReport(first.report);
      else this.decide(null, 'review');
      return true;
    }
    const reporter = first.report !== null ? first : second;
    const other = this.opponent(reporter);
    const { report } = reporter;
    if (report === null) return false;
    if (other.ackedTick > report.tick) {
      // The other's world played on past that tick, so the match did not end there.
      this.needsReview = true;
      if (reporter.givenUp === null) this.decide(null, 'review');
      else this.forfeit(reporter, reporter.givenUp.how, reporter.givenUp.early);
    } else if (other.givenUp !== null || this.loneMs >= LONE_REPORT_MS) {
      // Naming the other the winner is no lie worth telling, and one who gave up has lost either way.
      if (other.givenUp === null && report.winner !== other.seat) this.needsReview = true;
      if (this.worldsDiffered) this.decide(null, 'review');
      else this.decideByReport(report);
    }
    return true;
  }

  /** The other player's world got to the reported end, or gets no further frames on its way there. */
  private loneReportWaits(): boolean {
    const [first, second] = this.players;
    if ((first.report === null) === (second.report === null)) return false;
    const [reporter, other] = first.report !== null ? [first, second] : [second, first];
    return !this.clockRuns || other.ackedTick >= (reporter.report?.tick ?? 0);
  }

  private giveUp(player: JudgedPlayer, how: 'resigned' | 'left'): void {
    const other = this.opponent(player);
    // Nobody else may be left to end the pause, and it would hold the other's allowance for good.
    if (this.paused) this.resume();
    if (player.givenUp === null) {
      player.givenUp = { how, early: player.absence?.early ?? this.isEarly() };
      if (!this.started) {
        this.decide(null, 'aborted', { exit: other.absence?.reason === 'gone' ? other : player });
        return;
      }
      // The other gave up first and only waited for this one's time to run out.
      if (other.givenUp !== null && other.report === null && player.report === null) {
        this.forfeit(player, how, player.givenUp.early);
        return;
      }
    }
    this.settle();
  }

  /** Whoever gives up loses to a player who is there. While the other one is away it is not yet clear
   *  who left whom: the match waits for that one to return or to run out of time. */
  private judgeGivingUp(): boolean {
    for (const player of this.players) {
      if (player.givenUp === null || !this.isThere(this.opponent(player))) continue;
      this.forfeit(player, player.givenUp.how, player.givenUp.early);
      return true;
    }
    return false;
  }

  private judgeAbsences(): boolean {
    const out = this.firstOut();
    if (out === null || out.absence === null) return false;
    const { absence } = out;
    const other = this.opponent(out);
    if (absence.ranOut?.reason === 'resync') {
      // The opponent's copy never came or never fit, which is no fault of the one who waited for it.
      this.decide(null, 'review');
    } else if (this.lostTogether()) {
      this.decide(null, 'absent');
    } else if (absence.ranOut?.at === other.absence?.ranOut?.at) {
      this.decide(null, absence.early ? 'aborted' : 'absent');
    } else if (absence.early) {
      this.forfeit(out, 'absent', true);
    } else if (other.givenUp !== null || absence.unansweredMs >= AUTO_CLAIM_MS) {
      this.forfeit(out, 'absent');
    } else if (!this.isThere(other) && (!absence.opponentWaits || other.absence?.ranOut != null)) {
      this.forfeit(out, 'absent');
    } else {
      return false;
    }
    return true;
  }

  /** The player whose allowance ran out first in an absence that still lasts. */
  private firstOut(): JudgedPlayer | null {
    let first: JudgedPlayer | null = null;
    let firstAt = Number.POSITIVE_INFINITY;
    for (const player of this.players) {
      const at = player.absence?.ranOut?.at ?? Number.POSITIVE_INFINITY;
      if (at >= firstAt) continue;
      first = player;
      firstAt = at;
    }
    return first;
  }

  private lostTogether(): boolean {
    const [first, second] = this.players;
    if (first.givenUp !== null || second.givenUp !== null) return false;
    const a = first.absence?.lostAt ?? null;
    const b = second.absence?.lostAt ?? null;
    return a !== null && b !== null && Math.abs(a - b) <= LOST_TOGETHER_MS;
  }

  /** A countdown needs both players: one who drops out of it stops it, and it begins again in full. */
  private countDown(): void {
    if (this.due === null || this.paused) return;
    if (this.players.some(({ absence }) => absence !== null)) {
      this.countdownMs = null;
      return;
    }
    if (this.countdownMs === null) {
      this.countdownMs = COUNTDOWN_MS;
      this.notices.push({ kind: 'countdown', ms: COUNTDOWN_MS, cause: this.due });
      return;
    }
    if (this.countdownMs > 0) return;
    this.countdownMs = null;
    if (this.due === 'start') {
      this.startedAt = this.time;
      for (const player of this.players) player.settleLoading();
    }
    this.due = null;
  }

  private announceAbsences(): void {
    for (const player of this.players) {
      if (!this.isAnnounced(player)) {
        this.told.delete(player.seat);
        continue;
      }
      const notice = this.absenceNotice(player);
      const said = `${player.allowanceKind} ${notice.claimable} ${notice.autoClaimMs === null}`;
      if (this.told.get(player.seat) === said) continue;
      this.told.set(player.seat, said);
      this.notices.push(notice);
    }
  }

  /** The start waits for every load without a word, and during a pause nobody's time runs. */
  private isAnnounced(player: JudgedPlayer): boolean {
    return player.absence !== null && this.started && !this.paused;
  }

  private absenceNotice({ seat, absence, allowanceMs }: JudgedPlayer): AbsenceNotice {
    const claimable = absence !== null && absence.ranOut !== null;
    return {
      kind: 'absence',
      seat,
      allowanceMs: Math.ceil(allowanceMs),
      claimable,
      autoClaimMs:
        claimable && !absence.opponentWaits
          ? Math.max(0, Math.ceil(AUTO_CLAIM_MS - absence.unansweredMs))
          : null,
      early: absence?.early === true,
    };
  }

  /** Whether the player is at the match: also one whose world has to be replaced, and none who gave up. */
  private isThere({ absence, givenUp }: JudgedPlayer): boolean {
    return givenUp === null && (absence === null || absence.reason === 'resync');
  }

  private isEarly(): boolean {
    return this.earlyExitMs > 0;
  }

  private forfeit(loser: JudgedPlayer, reason: RankedReason, early = false): void {
    if (early) this.decide(null, 'aborted', { exit: loser });
    else this.decide(this.opponent(loser), loser.givenUp?.how ?? reason);
  }

  private decideByReport(report: EndReport): void {
    const winner = this.players.find(({ seat }) => seat === report.winner) ?? null;
    this.decide(winner, report.by, { result: { tick: report.tick, hash: report.hash } });
  }

  private decide(
    winner: JudgedPlayer | null,
    reason: RankedReason,
    how: { readonly result?: MatchResult; readonly exit?: JudgedPlayer } = {},
  ): void {
    if (this.decided !== null) return;
    this.countdownMs = null;
    this.decided = {
      winner: winner?.seat ?? null,
      reason,
      result: how.result ?? null,
      review: this.needsReview || reason === 'review',
      exit: how.exit?.seat ?? null,
    };
  }

  private player(seat: number): JudgedPlayer {
    const player = this.players.find((other) => other.seat === seat);
    if (player === undefined) throw new Error(`seat ${seat} plays no part in the match`);
    return player;
  }

  private opponent(player: JudgedPlayer): JudgedPlayer {
    const [first, second] = this.players;
    return player === first ? second : first;
  }
}

/** Nothing is heard of the player, whatever became of the computer or the link. */
function isLost(reason: WaitReason): boolean {
  return reason === 'gone' || reason === 'silent';
}

function sameReport(a: EndReport, b: EndReport): boolean {
  return a.winner === b.winner && a.by === b.by && sameResult(a, b);
}
