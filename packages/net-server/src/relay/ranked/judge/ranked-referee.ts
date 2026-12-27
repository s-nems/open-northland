import {
  type ChatLine,
  type ClientMessage,
  type OfficialOutcome,
  RANKED_CRAWL_BELOW_SPEED,
  type RelayReason,
  type ServerMessage,
  type WireFrame,
  withFlag,
} from '@open-northland/net-protocol';
import type { KickOutcome, PassedKick } from '../../game/kick-vote.js';
import { isStaleReport, reportRefusal } from '../../game/match-end.js';
import type {
  ClockWish,
  Divergence,
  GameTable,
  LoadedWorld,
  MatchResult,
  Referee,
} from '../../game/referee.js';
import { sameWait, type Waited } from '../../game/waiting.js';
import { broadcast, type Member, type Refusal } from '../../member.js';
import { faultFields } from '../../relay-log.js';
import type { CachedSnapshot } from '../../snapshots/catch-up.js';
import type { RankedHost, RankedMatch, RankedMatchPlayer } from '../host.js';
import type { DecidedMatch } from '../results.js';
import { Judge } from './judge.js';
import { MatchRecording } from './match-recording.js';
import type { JudgeNotice, JudgeRefusal, Standing, Verdict } from './rulings.js';

type SeatedPlayer = RankedMatchPlayer & Pick<Member, 'token'>;

/** A ranked match between two accounts: the judge decides, and this carries what happens in the room to
 *  it and what it says to the players, the recording and the host. The host hears of the end from inside
 *  the message or the poll that decided it, when the room may still be half way through a leave. */
export class RankedReferee implements Referee {
  readonly handsSeatsOn = false;
  readonly snapshotsOnRequest = true;
  readonly sharesHistory = true;
  readonly waitsForReturns = true;
  private readonly players: readonly SeatedPlayer[];
  private readonly judge: Judge;
  private readonly recording: MatchRecording;
  /** The waited set as the clients were last told it. */
  private announced: readonly Waited[] = [];
  private concluded = false;

  constructor(
    private readonly table: GameTable,
    private readonly match: RankedMatch,
    private readonly host: Pick<RankedHost, 'started' | 'record' | 'ended'>,
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number,
    /** The room's chat so far, which opens the recording. */
    said: readonly ChatLine[],
    /** The match is decided: its players in the room have just heard it, and the host is told next. */
    private readonly decided: (match: DecidedMatch) => void,
  ) {
    const members = [...table.members.values()];
    const seated = match.players.flatMap((player) => {
      const member = members.find(({ nick }) => nick === player.nick);
      return member === undefined ? [] : [{ player: { ...player, token: member.token }, member }];
    });
    const [first, second] = seated;
    if (first === undefined || second === undefined) throw new Error('a ranked match needs its two players');
    this.players = seated.map(({ player }) => player);
    this.judge = new Judge([first.player.seat, second.player.seat]);
    this.tellHost(() => host.started(match));
    const { matchId, session, compatibility } = match;
    const { client, version, content, map } = compatibility;
    this.recording = new MatchRecording(
      (line) => host.record(matchId, line),
      {
        match: matchId,
        startedAt: wallClock(),
        session,
        players: seated.map(({ player: { seat, nick, account }, member: { flag } }) => ({
          seat,
          nick,
          ...withFlag(flag),
          account,
        })),
        identity: { client, version, content, map },
      },
      table.log,
    );
    for (const line of said) this.recording.lines.chat(line);
  }

  get result(): MatchResult | null {
    return this.judge.verdict?.result ?? null;
  }

  get over(): boolean {
    return this.judge.verdict !== null;
  }

  get mayStart(): boolean {
    return this.judge.started && !this.over;
  }

  get orderRefusal(): Refusal {
    if (this.over) return { code: 'matchDecided' };
    return this.judge.clockRuns ? null : { code: 'gamePaused' };
  }

  get pausedBy(): string | null {
    return this.playerIn(this.judge.pausedBy)?.nick ?? null;
  }

  get matchId(): string {
    return this.match.matchId;
  }

  pausesLeft(seat: number): number {
    return this.judge.pausesLeft(seat);
  }

  awayLeftMs(seat: number): number {
    return this.judge.awayLeftMs(seat);
  }

  gaveUp(seat: number): boolean {
    return this.judge.gaveUp(seat);
  }

  resign(member: Member): Refusal {
    return this.act(member, (seat) => this.judge.resign(seat));
  }

  claimWin(member: Member): Refusal {
    return this.act(member, (seat) => this.judge.claimWin(seat));
  }

  keepWaiting(member: Member): Refusal {
    return this.act(member, (seat) => this.judge.keepWaiting(seat));
  }

  /** A line the room's chat took, for the recording. */
  chatted(line: ChatLine): void {
    this.recording.lines.chat(line);
  }

  settle(): Refusal {
    return null;
  }

  follow(waited: readonly Waited[], now: number): { readonly told: boolean; readonly held: boolean } {
    const standings = new Map<number, Standing>();
    for (const { token, seat } of this.players) {
      const member = this.table.members.get(token);
      if (member === undefined) continue;
      const waitedFor = waited.find((entry) => entry.token === token)?.reason ?? null;
      const copyDue = this.table.wantsCopyFor(member) ? this.table.clock.tick : null;
      standings.set(seat, {
        waitedFor,
        crawls: this.crawlsFor(member),
        ackedTick: member.ackedTick,
        copyDue,
      });
    }
    this.judge.advance(now, standings);
    // Of a player whose world is over the clients would else think that the clock stands.
    const holding = waited.filter(({ token }) => {
      const seat = this.players.find((player) => player.token === token)?.seat;
      return seat === undefined || this.judge.waitsFor(seat);
    });
    const told = !this.over && this.tellWaited([...holding, ...this.crawledFor()]);
    this.speak();
    return { told, held: !this.judge.clockRuns };
  }

  /** The governor slows the clock for a computer, whose speed the player's client alone reports. Below a
   *  game's normal speed that would be a way to put a match off for nothing. */
  private crawlsFor({ nick }: Member): boolean {
    const { governed } = this.table.clock;
    return governed !== null && governed.nick === nick && governed.speed < RANKED_CRAWL_BELOW_SPEED;
  }

  /** The player the clock crawls for, as the clients hear of one it waits for. */
  private crawledFor(): readonly Waited[] {
    return this.players.flatMap(({ token, nick, seat }) =>
      this.judge.slowsClock(seat) ? [{ token, nick, reason: 'slow', crawls: true }] : [],
    );
  }

  /** The match stands since its players were seated. */
  clockStarted(): void {}

  emitted(frame: WireFrame): void {
    this.recording.lines.frame(frame);
  }

  setClock(member: Member, { speed, paused }: ClockWish): Refusal {
    if (speed !== undefined) return { code: 'rankedFixed' };
    if (paused === undefined) return null;
    // Who drops in the last moment of the countdown leaves it over and the clock without a world to run.
    if (!this.over && !this.table.clock.running) return { code: 'gameNotStarted' };
    return this.act(member, (seat) => (paused ? this.judge.pause(seat) : this.judge.resume(seat)));
  }

  finish(member: Member, report: Extract<ClientMessage, { kind: 'finish' }>): Refusal {
    if (this.over || isStaleReport(member, report)) return null;
    const { tick, hash, duel } = report;
    const refusal = reportRefusal(member, report);
    if (refusal !== null) return refusal;
    if (duel === undefined) return { code: 'winnerMissing' };
    const { winner, by } = duel;
    if (winner !== null && this.playerIn(winner) === null) return { code: 'noSeat', player: winner };
    return this.act(member, (seat) => this.judge.report(seat, { tick, hash, winner, by }));
  }

  kick(): KickOutcome {
    return { refused: { code: 'rankedFixed' } };
  }

  recountKickVotes(): PassedKick | null {
    return null;
  }

  welcome(member: Member, told: boolean): void {
    // Whoever is in the room has heard the verdict.
    if (this.over) return;
    const { deliver } = this.table;
    if (!told) deliver(member, this.waitingMessage());
    for (const notice of this.judge.currentNotices()) deliver(member, this.messageOf(notice));
  }

  builtApart(member: Member, tick: number): void {
    const other = [...this.table.members.values()].find((each) => each !== member);
    this.table.log('ranked worlds built apart', {
      match: this.matchId,
      nick: member.nick,
      tick,
      first: this.table.clock.tick,
      // The first one may have been the member's own, before it came back.
      other: other === undefined ? null : { nick: other.nick, tick: other.loaded ? other.ackedTick : null },
    });
    this.judge.builtApart();
    this.speak();
  }

  /** These players' loads stand still. */
  loadingStalled(members: readonly Member[]): void {
    this.judge.stalled(
      this.players.flatMap(({ token, seat }) => (members.some((each) => each.token === token) ? [seat] : [])),
    );
    if (this.over) {
      const nicks = members.map(({ nick }) => nick);
      this.table.log('ranked load stood still', { match: this.matchId, nicks });
    }
    this.speak();
  }

  /** What a player reported stands: a link lost at the end of a match is no second thought. */
  worldDropped(): void {}

  linkBroke(member: Member): void {
    this.act(member, (seat) => {
      this.judge.linkBroke(seat);
      return null;
    });
  }

  diverged(member: Member, { tick, digest, reference }: Divergence): void {
    const measuredBy = this.players.find(({ nick }) => nick === reference.nick);
    this.act(member, (seat) => {
      if (measuredBy !== undefined) {
        this.recording.evidence(seat, {
          kind: 'divergence',
          of: tick,
          reference: { seat: measuredBy.seat, digest: reference.digest },
          other: { seat, digest },
          ...this.moment(),
        });
      }
      this.judge.diverged(seat, tick);
      return null;
    });
  }

  copyGiven(member: Member, { from, tick }: Pick<CachedSnapshot, 'from' | 'tick'>): void {
    const sender = this.players.find(({ nick }) => nick === from);
    if (sender === undefined) throw new Error(`${from} plays no part in the match`);
    this.act(member, (seat) => {
      this.judge.copyGiven(seat, { from: sender.seat, tick });
      return null;
    });
  }

  stands(member: Member, { world, fingerprint }: LoadedWorld): void {
    this.act(member, (seat) => {
      this.judge.stands(seat, world, fingerprint);
      return null;
    });
  }

  /** Nobody watches a ranked match: standing up is giving up. */
  stoodUp(member: Member): void {
    this.resign(member);
  }

  departed(member: Member): void {
    this.act(member, (seat) => {
      this.judge.leave(seat);
      return null;
    });
  }

  close(): void {
    this.judge.close();
    this.speak();
  }

  private act(member: Member, deed: (seat: number) => JudgeRefusal | null): Refusal {
    const player = this.players.find(({ token }) => token === member.token);
    if (player === undefined) return { code: 'seatRequired' };
    const code = deed(player.seat);
    this.speak();
    return code === null ? null : ({ code } satisfies RelayReason);
  }

  /** Pass on what the judge has said since the last time, the verdict last. That one reaches the host whatever
   *  fails before it, or the match would never end there. */
  private speak(): void {
    const verdict = this.concluded ? null : this.judge.verdict;
    if (verdict !== null) this.concluded = true;
    try {
      for (const seen of this.judge.takeRecords()) {
        if (seen.kind === 'pause') {
          const by = this.playerIn(seen.seat)?.nick ?? null;
          this.recording.lines.pause({ ...this.moment(), paused: seen.paused, by });
        } else
          this.recording.evidence(seen.kind === 'copy' ? seen.to : seen.seat, { ...seen, ...this.moment() });
      }
      for (const notice of this.judge.takeNotices()) this.broadcast(this.messageOf(notice));
      if (verdict !== null) this.announce(verdict);
    } finally {
      if (verdict !== null) this.handOver(verdict);
    }
  }

  private announce(verdict: Verdict): void {
    if (this.announced.length > 0) this.tellWaited([]);
    if (verdict.result !== null) this.broadcast({ kind: 'ended', ...verdict.result });
    const decided = {
      kind: 'rankedDecided',
      winner: this.playerIn(verdict.winner)?.nick ?? null,
      reason: verdict.reason,
      matchId: this.matchId,
    } as const;
    this.broadcast(decided);
    this.decided({ players: this.players, verdict: decided });
  }

  private handOver({ winner, reason, result, review }: Verdict): void {
    // A fresh world may stand some ticks in before the clock ever ran.
    const tick = result?.tick ?? (this.judge.started ? this.table.clock.tick : 0);
    const hash = result?.hash ?? null;
    const named = { winner: this.playerIn(winner)?.account ?? null, reason, review };
    this.recording.lines.finish({ at: this.wallClock(), tick, hash, outcome: named });
    const outcome: OfficialOutcome = { ...named, tick, recorded: this.recording.whole };
    this.table.log('ranked match decided', { match: this.matchId, ...outcome, hash });
    this.tellHost(() => this.host.ended(this.match, outcome));
  }

  /** The game outlives a host that fails at its own part. */
  private tellHost(news: () => void): void {
    try {
      news();
    } catch (err) {
      this.table.log('ranked host fault', { match: this.match.matchId, ...faultFields(err) });
    }
  }

  /** True when the waited set changed and every client was told. */
  private tellWaited(waited: readonly Waited[]): boolean {
    if (sameWait(this.announced, waited)) return false;
    this.announced = waited;
    this.broadcast(this.waitingMessage());
    this.recording.lines.wait({
      ...this.moment(),
      for: waited.map(({ nick, reason }) => ({ nick, reason })),
    });
    return true;
  }

  /** `voteAfterMs` is what the player has left: here the other one may act on it alone. */
  private waitingMessage(): Extract<ServerMessage, { kind: 'waiting' }> {
    return {
      kind: 'waiting',
      for: this.announced.map(({ token, ...waited }) => {
        const player = this.players.find((other) => other.token === token);
        return { ...waited, voteAfterMs: player === undefined ? 0 : this.judge.allowanceMs(player.seat) };
      }),
    };
  }

  private messageOf(notice: JudgeNotice): ServerMessage {
    if (notice.kind === 'countdown') return notice;
    const { seat, ...absence } = notice;
    const player = this.playerIn(seat);
    if (player === null) throw new Error(`seat ${seat} plays no part in the match`);
    return { ...absence, nick: player.nick };
  }

  /** Now, as the recording stamps a line. */
  private moment(): Pick<ChatLine, 'at' | 'tick'> {
    const { clock } = this.table;
    return { at: this.wallClock(), tick: clock.running ? clock.nextTick : null };
  }

  private playerIn(seat: number | null): SeatedPlayer | null {
    return this.players.find((player) => player.seat === seat) ?? null;
  }

  private broadcast(message: ServerMessage): void {
    broadcast(this.table.members.values(), this.table.deliver, message);
  }
}
