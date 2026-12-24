import type { Game } from '../game/game.js';
import { figureFields, freshFigures, type Member } from '../member.js';
import { type RelayLog, wholeSeconds } from '../relay-log.js';

/** A room's life as its log tells it: when it was made, started, ran and was decided, for the durations
 *  its lines carry, and the figures of its running game between two status lines. */
export class RoomLife {
  /** Monotonic milliseconds, as every time here. */
  private startedAt: number | null = null;
  private runningAt: number | null = null;
  private resultLogged = false;
  /** Where the interval the next room status line covers began. */
  private statusSince: number;

  constructor(
    private readonly log: RelayLog,
    private readonly createdAt: number,
  ) {
    this.statusSince = createdAt;
  }

  lobbySeconds(now: number): number {
    return wholeSeconds(now - this.createdAt);
  }

  /** How long the clock has run; null before it does. */
  playedMs(now: number): number | null {
    return this.runningAt === null ? null : Math.round(now - this.runningAt);
  }

  /** The game starts: its members' figures count from here. */
  start(members: Iterable<Member>, now: number): void {
    this.startedAt = now;
    this.statusSince = now;
    for (const member of members) member.figures = freshFigures(member);
  }

  /** The clock's start and the match's result happen inside the game; each is logged once, on the first
   *  poll after it or when the room is dropped. The game plays on past its result. */
  noteMilestones(game: Game, now: number): void {
    if (this.runningAt === null && game.running) {
      this.runningAt = now;
      this.log('game running', { loadSeconds: wholeSeconds(now - (this.startedAt ?? now)) });
    }
    if (!this.resultLogged && game.endedTick !== null) {
      this.resultLogged = true;
      this.log('match decided', {
        tick: game.endedTick,
        playedSeconds: wholeSeconds(now - (this.runningAt ?? now)),
      });
    }
  }

  /** The game's clock, and each member's link and load, over the interval since the last room status
   *  line; the next interval starts here. */
  logStatus(game: Game, members: readonly Member[], now: number): void {
    this.log('room status', {
      intervalMs: Math.round(now - this.statusSince),
      ...game.statusFields(now),
      members: members.map(figureFields),
    });
    this.statusSince = now;
    for (const member of members) member.figures = freshFigures(member);
  }

  /** What a log line about the room's end says about its life. */
  fields(now: number): Record<string, unknown> {
    return {
      ageSeconds: wholeSeconds(now - this.createdAt),
      ...(this.runningAt === null ? {} : { playedSeconds: wholeSeconds(now - this.runningAt) }),
    };
  }
}
