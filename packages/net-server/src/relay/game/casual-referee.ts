import type { ClientMessage, ServerMessage } from '@open-northland/net-protocol';
import { broadcast, type Member, type Refusal } from '../member.js';
import { type KickOutcome, KickVotes, type PassedKick } from './kick-vote.js';
import { MatchEnd } from './match-end.js';
import type { ClockWish, GameTable, MatchResult, Referee } from './referee.js';
import { type Waited, Waiting } from './waiting.js';

/** A game among friends: any player drives the clock, the others vote on whom to wait for no longer,
 *  and the room plays on past its result. */
export class CasualReferee implements Referee {
  readonly over = false;
  readonly mayStart = true;
  readonly handsSeatsOn = true;
  readonly snapshotsOnRequest = false;
  readonly sharesHistory = false;
  readonly waitsForReturns = false;
  readonly orderRefusal = null;
  pausedBy: string | null = null;
  private readonly end: MatchEnd;
  private readonly waiting = new Waiting();
  private readonly kickVotes = new KickVotes();

  constructor(private readonly table: GameTable) {
    this.end = new MatchEnd(table.members, table.deliver);
  }

  get result(): MatchResult | null {
    return this.end.agreed;
  }

  settle(): Refusal {
    this.end.settle();
    return this.end.failure;
  }

  follow(waited: readonly Waited[], now: number): { readonly told: boolean; readonly held: boolean } {
    const told = this.waiting.update(waited, now);
    if (told) this.broadcast(this.waiting.message(now));
    for (const tally of this.kickVotes.follow(this.table.members, this.waiting)) this.broadcast(tally);
    return { told, held: waited.length > 0 || this.pausedBy !== null };
  }

  clockStarted(now: number): void {
    this.waiting.restart(now);
  }

  emitted(): void {}

  setClock({ nick }: Member, { paused }: ClockWish): Refusal {
    if (paused === true) this.pausedBy ??= nick;
    else if (paused === false) this.pausedBy = null;
    return null;
  }

  finish(member: Member, report: Extract<ClientMessage, { kind: 'finish' }>): Refusal {
    return this.end.report(member, report);
  }

  kick(voter: Member, player: number, yes: boolean, now: number): KickOutcome {
    const { members, waitedNow } = this.table;
    const outcome = this.kickVotes.cast(members, this.waiting, voter, player, yes, now, (target) =>
      waitedNow(target, now),
    );
    if ('tally' in outcome) this.broadcast(outcome.tally);
    return outcome;
  }

  /** Broadcasts each tally that moved. */
  recountKickVotes(now: number): PassedKick | null {
    const { members, waitedNow } = this.table;
    const { moved, passed } = this.kickVotes.recount(members, this.waiting, now, (target) =>
      waitedNow(target, now),
    );
    for (const tally of moved) this.broadcast(tally);
    return passed;
  }

  welcome(member: Member, told: boolean, now: number): void {
    const { deliver } = this.table;
    if (this.end.agreed !== null) deliver(member, { kind: 'ended', ...this.end.agreed });
    // A returning client rebuilt its view with no waited set; one broadcast just now already told it.
    if (!told) deliver(member, this.waiting.message(now));
    // A returning or reloaded client rebuilt its view with no tallies, and tallies are sent as they move.
    for (const tally of this.kickVotes.openTallies()) deliver(member, tally);
  }

  builtApart(): void {}

  worldDropped(member: Member): void {
    this.end.forget(member.token);
  }

  linkBroke(): void {}

  diverged(member: Member): void {
    this.end.forget(member.token);
  }

  copyGiven(): void {}

  stands(): void {}

  /** A former player no longer contributes held votes to the remaining players. */
  stoodUp(member: Member): void {
    this.kickVotes.forget(member.token);
    this.waiting.forget(member.token);
  }

  departed(member: Member): void {
    this.end.forget(member.token);
    this.waiting.forget(member.token);
    this.kickVotes.forget(member.token);
  }

  close(): void {}

  private broadcast(message: ServerMessage): void {
    broadcast(this.table.members.values(), this.table.deliver, message);
  }
}
