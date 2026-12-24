import {
  type AccountId,
  type ChatLine,
  type ClientMessage,
  DESCRIPTOR_WORLD,
  type RelayReason,
  type ServerMessage,
  type WireFrame,
  withFlag,
} from '@open-northland/net-protocol';
import type { KickOutcome, PassedKick } from '../../game/kick-vote.js';
import { isStaleReport, reportRefusal } from '../../game/match-end.js';
import type { ClockWish, GameTable, MatchResult, Referee } from '../../game/referee.js';
import { sameWait, type Waited } from '../../game/waiting.js';
import { broadcast, type Member, type Refusal } from '../../member.js';
import { faultFields } from '../../relay-log.js';
import type { RankedHost, RankedMatch, RankedMatchPlayer, RankedOutcome, RankedSettlement } from '../host.js';
import { Judge, type JudgeNotice, type JudgeRefusal, type Standing, type Verdict } from './judge.js';
import { MatchRecording } from './match-recording.js';

type SeatedPlayer = RankedMatchPlayer & Pick<Member, 'token'>;

/** A ranked match between two accounts: the judge decides, and this carries what happens in the room to
 *  it and what it says to the players, the recording and the host. The host hears of the end from inside
 *  the message or the poll that decided it, when the room may still be half way through a leave. */
export class RankedReferee implements Referee {
  readonly handsSeatsOn = false;
  private readonly players: readonly SeatedPlayer[];
  private readonly judge: Judge;
  private readonly recording: MatchRecording;
  /** The waited set as the clients were last told it. */
  private announced: readonly Waited[] = [];
  private concluded = false;
  /** What the accounts server last said of the decided match. */
  private settlement: Extract<ServerMessage, { kind: 'rankedResult' }> | null = null;

  constructor(
    private readonly table: GameTable,
    private readonly match: RankedMatch,
    private readonly host: Pick<RankedHost, 'started' | 'record' | 'ended'>,
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number,
    /** The room's chat so far, which opens the recording. */
    said: readonly ChatLine[],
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
    return this.judge.takesOrders ? null : { code: 'gamePaused' };
  }

  get matchId(): string {
    return this.match.matchId;
  }

  /** The verdict and what came of it, for a player who missed them; empty before there is one. */
  get verdictMessages(): readonly ServerMessage[] {
    return [this.decidedMessage, this.settlement].flatMap((message) => (message === null ? [] : [message]));
  }

  private get decidedMessage(): Extract<ServerMessage, { kind: 'rankedDecided' }> | null {
    const { verdict } = this.judge;
    if (verdict === null) return null;
    const winner = this.playerIn(verdict.winner)?.nick ?? null;
    return { kind: 'rankedDecided', winner, reason: verdict.reason, matchId: this.matchId };
  }

  pausesLeft(seat: number): number {
    return this.judge.pausesLeft(seat);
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

  settled({ state, changes }: RankedSettlement): void {
    const named = changes.flatMap((change) => {
      const player = this.players.find(({ account }) => account === change.account);
      return player === undefined ? [] : [{ ...change, nick: player.nick }];
    });
    this.settlement = {
      kind: 'rankedResult',
      matchId: this.matchId,
      state,
      ...(named.length === 0 ? {} : { changes: named }),
    };
    this.broadcast(this.settlement);
  }

  settle(): Refusal {
    return null;
  }

  follow(waited: readonly Waited[], now: number): { readonly told: boolean; readonly held: boolean } {
    const standings = new Map<number, Standing>();
    for (const { token, seat } of this.players) {
      const member = this.table.members.get(token);
      if (member === undefined) continue;
      if (member.world !== DESCRIPTOR_WORLD) this.judge.restored();
      const waitedFor = waited.find((entry) => entry.token === token)?.reason ?? null;
      standings.set(seat, { waitedFor, ackedTick: member.ackedTick });
    }
    this.judge.advance(now, standings);
    const told = !this.over && this.tellWaited(waited);
    this.speak();
    return { told, held: !this.judge.clockRuns };
  }

  clockStarted(): void {
    this.tellHost(() => this.host.started(this.match));
  }

  emitted(frame: WireFrame): void {
    this.recording.lines.frame(frame);
  }

  clockRefusal(member: Member, { speed, paused }: ClockWish): Refusal {
    if (speed !== undefined) return { code: 'rankedFixed' };
    if (this.over) return { code: 'matchDecided' };
    if (paused === undefined || paused === this.table.clock.paused) return null;
    const refusal = this.act(member, (seat) => (paused ? this.judge.pause(seat) : this.judge.resume()));
    if (refusal === null) this.recording.lines.pause({ ...this.moment(), paused, by: member.nick });
    return refusal;
  }

  finish(member: Member, report: Extract<ClientMessage, { kind: 'finish' }>): Refusal {
    if (this.over || isStaleReport(member, report)) return null;
    const { tick, hash, winner } = report;
    const refusal = reportRefusal(member, report);
    if (refusal !== null) return refusal;
    if (winner === undefined) return { code: 'winnerMissing' };
    if (winner !== null && this.playerIn(winner) === null) return { code: 'noSeat', player: winner };
    return this.act(member, (seat) => this.judge.report(seat, { tick, hash, winner }));
  }

  kick(): KickOutcome {
    return { refused: { code: 'rankedFixed' } };
  }

  recountKickVotes(): PassedKick | null {
    return null;
  }

  welcome(member: Member, told: boolean): void {
    const { deliver } = this.table;
    if (this.result !== null) deliver(member, { kind: 'ended', ...this.result });
    if (this.over) {
      for (const message of this.verdictMessages) deliver(member, message);
      return;
    }
    if (!told) deliver(member, this.waitingMessage());
    for (const notice of this.judge.currentNotices()) deliver(member, this.messageOf(notice));
  }

  /** What a player reported stands: a link lost at the end of a match is no second thought. */
  worldDropped(): void {}

  diverged(member: Member): void {
    this.act(member, (seat) => {
      this.judge.diverged(seat);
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

  /** Pass on what the judge has said since the last time, the verdict last. */
  private speak(): void {
    for (const notice of this.judge.takeNotices()) this.broadcast(this.messageOf(notice));
    const { verdict } = this.judge;
    if (verdict === null || this.concluded) return;
    this.concluded = true;
    try {
      if (this.announced.length > 0) this.tellWaited([]);
      if (verdict.result !== null) this.broadcast({ kind: 'ended', ...verdict.result });
      const decided = this.decidedMessage;
      if (decided !== null) this.broadcast(decided);
    } finally {
      this.handOver(verdict);
    }
  }

  private handOver({ winner, reason, result, review, exit }: Verdict): void {
    const tick = result?.tick ?? this.table.clock.tick;
    const hash = result?.hash ?? null;
    const named = { winner: this.accountIn(winner), reason, review, exit: this.accountIn(exit) };
    this.recording.lines.finish({ at: this.wallClock(), tick, hash, outcome: named });
    const outcome: RankedOutcome = { ...named, tick, hash, recorded: this.recording.whole };
    this.table.log('ranked match decided', { match: this.matchId, ...outcome });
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
      for: this.announced.map(({ token, nick, reason }) => {
        const player = this.players.find((other) => other.token === token);
        return { nick, reason, voteAfterMs: player === undefined ? 0 : this.judge.allowanceMs(player.seat) };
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

  private accountIn(seat: number | null): AccountId | null {
    return this.playerIn(seat)?.account ?? null;
  }

  private broadcast(message: ServerMessage): void {
    broadcast(this.table.members.values(), this.table.deliver, message);
  }
}
