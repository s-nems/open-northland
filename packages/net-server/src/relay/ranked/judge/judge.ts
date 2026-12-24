import type { RankedReason, RecordedFaultKind, WaitReason } from '@open-northland/net-protocol';
import {
  RANKED_AUTO_CLAIM_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_EARLY_EXIT_MS,
} from '@open-northland/net-protocol';
import { sameResult } from '../../game/match-end.js';
import type { MatchResult } from '../../game/referee.js';
import {
  BLINK_MS,
  DESERTED_AFTER_MS,
  LONE_REPORT_MS,
  LOST_TOGETHER_MS,
  MAX_STEP_MS,
  WORLD_OWED_MS,
} from './limits.js';
import { type Absence, type EndReport, JudgedPlayer } from './player.js';
import type {
  AbsenceNotice,
  CountdownNotice,
  JudgeNotice,
  JudgeRecord,
  JudgeRefusal,
  Standing,
  Verdict,
} from './rulings.js';

/**
 * The rules of a ranked match between two players, from the moment their games start loading to the
 * verdict: when the clock may run, who keeps it waiting for how long, and who wins. It has no clock,
 * sends nothing and knows no world. `advance` alone moves its time and tells it where the players stand;
 * what they do in between happens at the time of the last one.
 */
export class Judge {
  private readonly players: readonly [JudgedPlayer, JudgedPlayer];
  private notices: JudgeNotice[] = [];
  private records: JudgeRecord[] = [];
  private decided: Verdict | null = null;
  /** The judge's time: the poll times without the gaps longer than `MAX_STEP_MS`. */
  private time = 0;
  private polledAt: number | null = null;
  /** When the clock first ran; null before. */
  private startedAt: number | null = null;
  private paused = false;
  /** What the clock has yet to be counted down to. */
  private due: CountdownNotice['cause'] | null = 'start';
  /** What is left of the countdown; null before it begins. */
  private countdownMs: number | null = null;
  /** A player dropped out of the countdown, which goes on once that one is back. */
  private countdownStands = false;
  /** The countdown as the players were last told it. */
  private countdownToldMs = 0;
  /** Whose return the countdown follows; null for one that follows a pause or starts the match. */
  private countdownFor: JudgedPlayer | null = null;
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

  /** Also while it only crawls for a slow computer. The players give orders only meanwhile: while the match
   *  stands, one of them could prepare an attack that all lands on its next tick. */
  get clockRuns(): boolean {
    return this.goesOn && !this.players.some((player) => this.holdsClock(player));
  }

  /** The countdown to the clock's first tick is over. */
  get started(): boolean {
    return this.startedAt !== null;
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

  gaveUp(seat: number): boolean {
    return this.player(seat).givenUp !== null;
  }

  /** How much longer giving up ends the match without a result. */
  get earlyExitMs(): number {
    const { startedAt } = this;
    return startedAt === null
      ? RANKED_EARLY_EXIT_MS
      : Math.max(0, Math.ceil(startedAt + RANKED_EARLY_EXIT_MS - this.time));
  }

  /** The clock may not run for want of the player, whatever else it stands for. */
  waitsFor(seat: number): boolean {
    return this.holdsClock(this.player(seat));
  }

  /** The clock is held to a crawl for the player's computer, which the players are told like a wait. */
  slowsClock(seat: number): boolean {
    const player = this.player(seat);
    return player.absence?.crawls === true && this.isAnnounced(player);
  }

  /** What there is to tell since the last call. */
  takeNotices(): readonly JudgeNotice[] {
    const { notices } = this;
    this.notices = [];
    return notices;
  }

  /** What there is for the recording since the last call, in the order it happened. */
  takeRecords(): readonly JudgeRecord[] {
    const { records } = this;
    this.records = [];
    return records;
  }

  /** What a player who lost its view of the match has to be told again. A countdown that has not moved
   *  yet was just told to everybody. */
  currentNotices(): readonly JudgeNotice[] {
    const notices: JudgeNotice[] = [];
    if (this.decided !== null) return notices;
    for (const player of this.players) if (this.isAnnounced(player)) notices.push(this.absenceNotice(player));
    const { due, countdownMs } = this;
    if (due !== null && countdownMs !== null && !this.countdownStands && countdownMs < this.countdownToldMs) {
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
    // Whoever drops out only now has seen the countdown to its end, and no word of the relay ends another.
    this.endCountdownAtZero();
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
    if (this.holdsClock(player)) return 'gamePaused';
    if (player.pausesLeft === 0) return 'pausesSpent';
    player.pausesLeft--;
    this.paused = true;
    this.endCountdown();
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
    this.loseByAbsence(absent);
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

  /** A player's world reached the end of the match. Its first word stands until it is refuted and the
   *  player goes on itself. */
  report(seat: number, end: EndReport): JudgeRefusal | null {
    if (this.decided !== null) return null;
    const player = this.player(seat);
    player.ackedTick = end.tick;
    this.weighReports();
    if (player.report !== null) return sameEnd(player.report.end, end) ? null : 'resultAlreadyReported';
    player.report = { end, stoodMs: 0, refuted: false };
    const { tick: of, hash, winner, by } = end;
    this.records.push({ kind: 'report', seat, of, hash, winner, by });
    this.settle();
    return null;
  }

  /** The player's world differed from the other's on `tick`: what it reported says nothing. */
  diverged(seat: number, tick: number): void {
    const player = this.player(seat);
    player.report = null;
    player.differedOn = tick;
    player.wantsWorld = true;
    this.needsReview = true;
  }

  /** The relay handed the player a copy that a client sent and nobody can check. */
  restored(seat: number, { from, tick }: { readonly from: number; readonly tick: number }): void {
    const player = this.player(seat);
    const mayBeFalse = from !== seat || player.wantsWorld || player.copy?.mayBeFalse === true;
    player.copy = { from, tick, mayBeFalse };
    if (player.absence?.reason === 'resync') player.settleWait();
    player.wantsWorld = false;
    this.needsReview = true;
    this.records.push({ kind: 'copy', from, to: seat, of: tick, state: 'sent' });
  }

  /** The loads of these players stood still before the clock ran, and the match is given up for it. */
  stalled(seats: readonly number[]): void {
    if (this.started) return;
    const [seat, another] = seats;
    this.decide(null, 'aborted', {
      exit: seat === undefined || another !== undefined ? null : this.player(seat),
    });
  }

  /** The fresh worlds of the two do not stand on the same tick, so one client lies about its own and there
   *  is no match. Which one, the relay cannot tell. */
  builtApart(): void {
    if (!this.started) this.decide(null, 'aborted');
  }

  /** The match ends here for a reason outside it: the relay stops, or the room cannot go on. */
  close(): void {
    // A room both players dropped out of is given up in the end as well.
    const nobodyLeft = this.players.every(({ absence }) => absence !== null && isLost(absence.reason));
    if (!this.started) this.decide(null, 'aborted');
    else this.decide(null, nobodyLeft ? 'absent' : 'server');
  }

  /** Neither decided nor paused, and no countdown owed: at most a player keeps the clock waiting. */
  private get goesOn(): boolean {
    return this.decided === null && !this.paused && this.due === null;
  }

  /** Charge the time since the last poll to what stood then. */
  private pass(elapsed: number): void {
    const from = this.time;
    this.time += elapsed;
    if (this.paused) return;
    if (this.countdownMs !== null && !this.countdownStands) {
      this.countdownMs -= elapsed;
      this.countdownFor?.payCountdown(elapsed);
    }
    const running = this.clockRuns;
    for (const player of this.players) {
      const { report, absence } = player;
      if (report !== null && running && (report.refuted || this.gotTo(this.opponent(player), report.end)))
        report.stoodMs += elapsed;
      if (absence === null || this.isExcused(player)) {
        if (running) player.refill(elapsed);
      } else if (absence.crawls ? running : this.isOwed(player)) player.spend(elapsed, from);
      if (absence === null || absence.copyDue === null || isLost(absence.reason)) continue;
      absence.dueMs += elapsed;
      if (this.canSend(this.opponent(player))) absence.owedMs += elapsed;
    }
  }

  private gotTo(player: JudgedPlayer, { tick }: EndReport): boolean {
    return player.ackedTick >= tick;
  }

  /** The time of an absent player runs. A world being replaced waits for the opponent's copy: its time
   *  stands while nobody is there to send one. */
  private isOwed(player: JudgedPlayer): boolean {
    return player.absence?.reason !== 'resync' || this.isThere(this.opponent(player));
  }

  /** The player's client is at the table with a world of its own, and answers. */
  private canSend({ absence, inRoom }: JudgedPlayer): boolean {
    return inRoom && (absence === null || absence.crawls);
  }

  /** The clock waits for the player. */
  private holdsClock(player: JudgedPlayer): boolean {
    const { absence, givenUp } = player;
    return !this.isExcused(player) && (givenUp !== null || (absence !== null && !absence.crawls));
  }

  /** Nobody waits for a player whose world is done: the other's runs to the same end, or past it, and then
   *  this one still stands where it ended. Unless the other one needs a copy of that world, or the player
   *  went on past an end of its own before. */
  private isExcused(player: JudgedPlayer): boolean {
    const { report, absence, tookBack } = player;
    const other = this.opponent(player);
    const isAsked = other.inRoom && other.absence?.reason === 'resync' && other.absence.copyDue !== null;
    if (report === null || tookBack || isAsked) return false;
    return !report.refuted || absence?.reason === 'slow' || absence?.reason === 'loading';
  }

  private observe(player: JudgedPlayer, standing: Standing): void {
    player.ackedTick = standing.ackedTick;
    const { copy } = player;
    if (copy !== null && player.ackedTick > copy.tick) {
      this.records.push({ kind: 'copy', from: copy.from, to: player.seat, of: copy.tick, state: 'run' });
      player.copy = null;
    }
    // A first load may keep a slow machine from answering at all. A copy the client never got to run is a
    // world still being replaced, and no time away.
    const loads =
      standing.waitedFor === 'silent' ? !this.started : standing.waitedFor === 'slow' && isStuck(player);
    const waitedFor = loads ? 'loading' : (standing.waitedFor ?? (standing.crawls ? 'slow' : null));
    if (waitedFor === null) {
      this.comesBack(player);
      return;
    }
    // Whoever gave up while there is waited for no longer.
    if (player.absence === null && player.givenUp !== null) return;
    player.absence ??= {
      reason: waitedFor,
      crawls: false,
      early: this.isEarly(),
      since: this.time,
      lostAt: null,
      ranOut: null,
      opponentWaits: false,
      copyDue: null,
      dueMs: 0,
      owedMs: 0,
      letDown: false,
    };
    const { absence } = player;
    absence.reason = waitedFor;
    absence.crawls = standing.waitedFor === null;
    absence.lostAt = isLost(waitedFor) ? (absence.lostAt ?? this.time) : null;
    absence.copyDue = standing.copyDue;
    if (absence.copyDue !== null) return;
    absence.dueMs = 0;
    absence.owedMs = 0;
    absence.letDown = false;
  }

  /** The clock need not wait for the player any more. After more than a blink it runs on with a countdown,
   *  whose time is the player's own: one return after another would put the match off for nothing. */
  private comesBack(player: JudgedPlayer): void {
    const { absence } = player;
    const held = absence !== null && absence.reason !== 'slow' && this.holdsClock(player);
    player.absence = null;
    if (!held || !this.goesOn || this.time - absence.since <= BLINK_MS) return;
    this.due = 'resume';
    this.countdownFor = player;
  }

  private settle(): void {
    if (this.decided !== null) return;
    this.weighReports();
    if (this.decided !== null) return;
    this.noteWithheld();
    if (this.judgeGivingUp() || this.judgeCopies() || this.judgeAbsences() || this.judgeLoneReport()) return;
    this.countDown();
    this.announceAbsences();
  }

  /** Hold it against a present player that no copy of its world came for the one who returned, in all the time
   *  there was to send it. The match may still go on from an old copy; should it end here instead, with the one
   *  who waits as the loser, a re-run has to know of it. */
  private noteWithheld(): void {
    for (const player of this.players) {
      const { absence } = player;
      if (absence?.reason !== 'loading' || absence.copyDue === null) continue;
      if (absence.letDown || absence.owedMs < WORLD_OWED_MS) continue;
      absence.letDown = true;
      this.blame(this.opponent(player), 'worldWithheld', absence.copyDue);
    }
  }

  /** Refute a report a world went past, and settle on two. The other one's word does not take a report
   *  back: an honest world stays at the end of a match, and acknowledging more costs a liar nothing. */
  private weighReports(): void {
    for (const player of this.players) {
      const { report } = player;
      if (report === null) continue;
      const { tick } = report.end;
      const goesOn = player.ackedTick > tick;
      if (!report.refuted && (goesOn || this.opponent(player).ackedTick > tick)) {
        report.refuted = true;
        report.stoodMs = 0;
        this.needsReview = true;
        this.blame(player, 'reportRefuted', tick);
      }
      if (!goesOn) continue;
      player.report = null;
      player.tookBack = true;
    }
    const [first, second] = this.players;
    const [one, two] = [first.report?.end, second.report?.end];
    // No report makes anything else of leaving in the first minutes.
    if (one === undefined || two === undefined || first.givenUp?.early || second.givenUp?.early) return;
    if (sameEnd(one, two)) this.decideByReport(one);
    else {
      this.needsReview = true;
      // The loser's other details would only hide who won.
      const winner = one.winner === two.winner ? this.playerIn(one.winner) : null;
      this.decide(winner, winner?.report?.end.by ?? 'review');
    }
  }

  /** A report counts once the other one had time to answer it, or stays in doubt when its sender does not
   *  go on although the other world did. */
  private judgeLoneReport(): boolean {
    for (const player of this.players) {
      const { report } = player;
      if (report === null || report.stoodMs < LONE_REPORT_MS) continue;
      const other = this.opponent(player);
      if (report.refuted) this.decide(null, 'review');
      else if (isStuck(other) && report.end.winner !== other.seat) this.leaveStuck(other);
      else {
        this.blame(other, 'reportWithheld', report.end.tick);
        this.decideByWordOf(player, report.end);
      }
      return true;
    }
    return false;
  }

  private giveUp(player: JudgedPlayer, how: 'resigned' | 'left'): void {
    const other = this.opponent(player);
    // Nobody else may be left to end the pause, and it would hold the other's allowance for good.
    if (this.paused) this.resume();
    if (player.givenUp === null) {
      const { absence } = player;
      // Whoever only slows the clock is there, and leaves at the time of the leave.
      const early = absence === null || absence.crawls ? this.isEarly() : absence.early;
      player.givenUp = { how, early };
      if (!this.started) {
        this.decide(null, 'aborted', { exit: this.isDeserter(other) ? other : player });
        return;
      }
      // The other gave up first and only waited for this one's time to run out.
      if (other.givenUp !== null && other.word === null && player.word === null) {
        this.forfeit(player, how, early);
        return;
      }
    }
    this.settle();
  }

  private isDeserter({ absence }: JudgedPlayer): boolean {
    return absence?.lostAt != null && this.time - absence.lostAt >= DESERTED_AFTER_MS;
  }

  /** Whoever gives up loses to a player who is there. While the other one is away it is not yet clear
   *  who left whom: the match waits for that one to return or to run out of time. */
  private judgeGivingUp(): boolean {
    for (const player of this.players) {
      const { givenUp } = player;
      if (givenUp === null) continue;
      const other = this.opponent(player);
      if (givenUp.early) {
        // No report makes anything else of leaving in the first minutes.
        if (other.word === null && !this.isThere(other)) continue;
        this.forfeit(player, givenUp.how, true);
      } else if (this.isExcused(player)) continue;
      else if (other.word !== null) this.decideByReport(other.word);
      else if (this.isThere(other)) this.forfeit(player, givenUp.how);
      else continue;
      return true;
    }
    return false;
  }

  private judgeAbsences(): boolean {
    const out = this.firstOut();
    if (out === null || out.absence === null) return false;
    const { absence } = out;
    const other = this.opponent(out);
    if (other.word !== null) this.judgeAbsenceFromEnd(out, other, other.word);
    else if (this.lostTogether()) this.decide(null, 'absent');
    else if (absence.ranOut?.at === other.absence?.ranOut?.at)
      this.decide(null, absence.early ? 'aborted' : 'absent');
    else if (
      absence.early ||
      other.givenUp !== null ||
      out.unansweredMs >= RANKED_AUTO_CLAIM_MS ||
      (!this.isThere(other) && (!absence.opponentWaits || other.absence?.ranOut != null))
    )
      this.loseByAbsence(out);
    else return false;
    return true;
  }

  /** The time to get and run a copy of the other's world is out. The opponent has no say in waiting on for a
   *  world that came from it, or should have. */
  private judgeCopies(): boolean {
    for (const player of this.players) {
      const { absence } = player;
      if (absence?.ranOut?.reason === 'resync') this.judgeOwedWorld(player, absence);
      else if (absence?.ranOut?.reason === 'loading' && isStuck(player)) this.leaveStuck(player);
      else continue;
      return true;
    }
    return false;
  }

  private judgeOwedWorld(waiting: JudgedPlayer, { owedMs, early }: Absence): void {
    const other = this.opponent(waiting);
    // Otherwise the other one sent every copy so far, and either of them may make the worlds differ.
    const letDown = owedMs >= WORLD_OWED_MS && other.absence?.reason !== 'resync';
    if (letDown) this.blame(other, 'worldWithheld', waiting.differedOn);
    if (early) this.decide(null, 'aborted', { exit: letDown ? other : null });
    else this.decide(letDown ? waiting : null, 'review');
  }

  /** The player did not come back to an end the other one reported. One who is there and won could claim
   *  the win without the report. */
  private judgeAbsenceFromEnd(out: JudgedPlayer, other: JudgedPlayer, word: EndReport): void {
    const isHere = other.givenUp === null && other.absence?.lostAt == null;
    if (out.absence?.early === true || (word.winner === other.seat && isHere)) this.loseByAbsence(out);
    else this.decideByWordOf(other, word);
  }

  private loseByAbsence(out: JudgedPlayer): void {
    if (out.absence?.early === true) this.decide(null, 'aborted', { exit: out.absence.letDown ? null : out });
    else this.forfeit(out, 'absent');
  }

  /** The player is connected and stands where the other's copy put it. The relay cannot tell a copy that
   *  does not fit from a player who refuses it. */
  private leaveStuck(player: JudgedPlayer): void {
    if (player.absence?.letDown !== true)
      this.blame(player, 'worldUnused', player.copy?.tick ?? player.ackedTick);
    this.decide(null, player.absence?.early === true ? 'aborted' : 'review');
  }

  /** The player whose allowance ran out first in an absence that still lasts. */
  private firstOut(): JudgedPlayer | null {
    let first: JudgedPlayer | null = null;
    let firstAt = Number.POSITIVE_INFINITY;
    for (const player of this.players) {
      const at = this.isExcused(player) ? null : player.absence?.ranOut?.at;
      if (at == null || at >= firstAt) continue;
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

  /** A countdown needs both players: one who drops out of it stops it, and it goes on from there. To begin
   *  it again would let one short silence after another put the clock off for ever. */
  private countDown(): void {
    if (this.due === null || this.paused) return;
    if (this.players.some((player) => this.holdsClock(player))) {
      this.countdownStands = this.countdownMs !== null;
      return;
    }
    if (this.countdownMs === null || this.countdownStands) {
      this.countdownMs ??= Math.min(
        RANKED_COUNTDOWN_MS,
        this.countdownFor?.leftOf('loading') ?? RANKED_COUNTDOWN_MS,
      );
      this.countdownStands = false;
      if (this.countdownMs > 0) {
        this.countdownToldMs = this.countdownMs;
        this.notices.push({ kind: 'countdown', ms: Math.ceil(this.countdownMs), cause: this.due });
      }
    }
    this.endCountdownAtZero();
  }

  private endCountdownAtZero(): void {
    if (this.countdownMs === null || this.countdownStands || this.countdownMs > 0) return;
    this.endCountdown();
    if (this.due === 'start') {
      this.startedAt = this.time;
      for (const player of this.players) player.settleLoading();
    }
    this.due = null;
  }

  private endCountdown(): void {
    this.countdownMs = null;
    this.countdownStands = false;
    this.countdownFor = null;
  }

  private announceAbsences(): void {
    for (const player of this.players) {
      if (!this.isAnnounced(player)) {
        this.told.delete(player.seat);
        continue;
      }
      const notice = this.absenceNotice(player);
      const { allowanceKind, replaysForWant } = player;
      const said = `${allowanceKind} ${replaysForWant} ${notice.claimable} ${notice.autoClaimMs === null}`;
      if (this.told.get(player.seat) === said) continue;
      this.told.set(player.seat, said);
      this.notices.push(notice);
    }
  }

  /** The start waits for every load without a word, and nobody's time runs during a pause, nor that of a
   *  slow computer before the clock runs. */
  private isAnnounced(player: JudgedPlayer): boolean {
    const { absence } = player;
    if (absence === null || !this.started || this.paused || this.isExcused(player)) return false;
    return !absence.crawls || this.due === null;
  }

  private absenceNotice({ seat, absence, allowanceMs, unansweredMs }: JudgedPlayer): AbsenceNotice {
    const claimable = absence !== null && absence.ranOut !== null;
    return {
      kind: 'absence',
      seat,
      allowanceMs: Math.ceil(allowanceMs),
      claimable,
      autoClaimMs:
        claimable && !absence.opponentWaits
          ? Math.max(0, Math.ceil(RANKED_AUTO_CLAIM_MS - unansweredMs))
          : null,
      early: absence?.early === true,
    };
  }

  /** Whether the player is at the match: also one whose world is done or has to be replaced, or whose
   *  computer only slows the clock, and none who gave up. */
  private isThere(player: JudgedPlayer): boolean {
    const { absence, givenUp } = player;
    if (givenUp !== null) return false;
    return absence === null || absence.crawls || absence.reason === 'resync' || this.isExcused(player);
  }

  private isEarly(): boolean {
    return this.earlyExitMs > 0;
  }

  private forfeit(loser: JudgedPlayer, reason: RankedReason, early = false): void {
    // The winner kept back what the loser needed to be there.
    if (loser.absence?.letDown === true) this.needsReview = true;
    if (early) this.decide(null, 'aborted', { exit: loser });
    else this.decide(this.opponent(loser), loser.givenUp?.how ?? reason);
  }

  /** Nobody confirmed the player's word. Naming the other the winner is no lie worth telling. */
  private decideByWordOf(player: JudgedPlayer, word: EndReport): void {
    if (word.winner !== this.opponent(player).seat) this.needsReview = true;
    this.decideByReport(word);
  }

  private decideByReport({ winner, by, tick, hash }: EndReport): void {
    this.decide(this.playerIn(winner), by, { result: { tick, hash } });
  }

  /** Note for the recording what speaks against the player. */
  private blame(player: JudgedPlayer, what: RecordedFaultKind, of: number): void {
    this.records.push({ kind: 'fault', seat: player.seat, what, of });
  }

  private decide(
    winner: JudgedPlayer | null,
    reason: RankedReason,
    how: { readonly result?: MatchResult; readonly exit?: JudgedPlayer | null } = {},
  ): void {
    if (this.decided !== null) return;
    this.endCountdown();
    this.decided = {
      winner: winner?.seat ?? null,
      reason,
      result: how.result ?? null,
      review: this.needsReview || reason === 'review',
      exit: how.exit?.seat ?? null,
    };
  }

  private playerIn(seat: number | null): JudgedPlayer | null {
    return this.players.find((player) => player.seat === seat) ?? null;
  }

  private player(seat: number): JudgedPlayer {
    const player = this.playerIn(seat);
    if (player === null) throw new Error(`seat ${seat} plays no part in the match`);
    return player;
  }

  private opponent(player: JudgedPlayer): JudgedPlayer {
    const [first, second] = this.players;
    return player === first ? second : first;
  }
}

/** The player was to go on from a copy of the other's world and has not. */
function isStuck({ copy }: JudgedPlayer): boolean {
  return copy?.mayBeFalse === true;
}

/** Nothing is heard of the player, whatever became of the computer or the link. */
function isLost(reason: WaitReason): boolean {
  return reason === 'gone' || reason === 'silent';
}

function sameEnd(a: EndReport, b: EndReport): boolean {
  return a.winner === b.winner && a.by === b.by && sameResult(a, b);
}
