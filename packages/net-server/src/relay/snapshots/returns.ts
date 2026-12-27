import type { Member } from '../member.js';
import { framesIn, GOVERN_RELEASE_MS } from '../timing/governor.js';
import type { RoomClock } from '../timing/room-clock.js';
import type { CachedSnapshot } from './catch-up.js';
import { RETURN_SNAPSHOT_MAX_TICKS } from './resync.js';

/** The relay goes on asking for a copy of the opponent's world for a player who had to go on without a fresh one. */
interface Wish {
  /** The last tick any world of the player had run. */
  readonly ranTo: number;
  /** The player has said since it last connected where its world stands or that it has none, so a copy may be sent
   *  to it. */
  heard: boolean;
}

/**
 * How a player comes back to a ranked match. The clock stands from the moment it waits for the player until the
 * player's world runs and has caught up:
 *
 * 1. A player who still has a world goes on in it and runs the frames it missed (`goesOn`).
 * 2. One without takes the relay's copy, and waits for a fresh one from the opponent when that copy is old
 *    (`Resync.serveReturning`). The opponent may be silent while its computer writes one (`Resync.exports`).
 * 3. When none comes in time the player goes on from the old copy, or builds its first world again (`waitedInVain`),
 *    and has much of the match to replay. The relay still asks the opponent, and the player goes on from a copy that
 *    comes late if that spares it enough (`helpedBy`).
 *
 * `follow` ends it once the player is back. Who pays for the time is the judge's matter (`JudgedPlayer`).
 *
 * An ordinary room has no `Returns`: its clock runs on as soon as the player has a world.
 */
export class Returns {
  /** Players the running clock has waited for, until their worlds are back in the present. */
  private readonly waitedFor = new Set<Member>();
  private readonly wishes = new Map<Member, Wish>();
  /** How long the clock has stood. */
  private stoodMs = 0;

  constructor(
    private readonly members: ReadonlyMap<string, Member>,
    private readonly clock: Pick<RoomClock, 'tick' | 'speed' | 'running' | 'held'>,
    /** The referee hears of every copy a player is handed. */
    private readonly copyGiven: (member: Member, copy: CachedSnapshot) => void,
  ) {}

  /** A connected player's world is still being built from a copy, or trails the standing clock by more than that of
   *  a player who keeps up. In a room with nobody else, a loaded player is back. */
  isOnTheWay(member: Member): boolean {
    if (this.members.size < 2) return false;
    if (member.restoring) return true;
    const behind = this.clock.tick - member.ackedTick;
    return this.waitedFor.has(member) && behind > framesIn(GOVERN_RELEASE_MS, this.clock.speed);
  }

  /** Told at every poll whether the clock has to wait for the player, on its way back too. */
  follow(member: Member, isAbsent: boolean): void {
    if (isAbsent) {
      if (this.clock.running) this.waitedFor.add(member);
      return;
    }
    this.waitedFor.delete(member);
    this.wishes.delete(member);
  }

  /** The time by which the recovery history ages, `elapsedMs` after the last call. It stands while the clock does:
   *  the history grows no longer then, and a player who sends no copy could end the match by its age. */
  historyTime(now: number, elapsedMs: number): number {
    if (this.clock.held) this.stoodMs += elapsedMs;
    return now - this.stoodMs;
  }

  /** The player's connection broke, or the player left. No copy is sent to it before it says again where it
   *  stands. */
  dropped(member: Member): void {
    const wish = this.wishes.get(member);
    if (wish !== undefined) wish.heard = false;
  }

  /** The player goes on from its acknowledged tick, in a world that replaces one that had run to `reached`. The
   *  relay's newest copy stands at `copyTick`. A fresher one is wanted when the player has far to run again and the
   *  newest is as old. */
  goesOn(member: Member, reached: number, copyTick = Number.NEGATIVE_INFINITY): void {
    const ranTo = this.furthest(member, reached);
    const isFar = ranTo - member.ackedTick > RETURN_SNAPSHOT_MAX_TICKS;
    if (isFar && ranTo - copyTick > RETURN_SNAPSHOT_MAX_TICKS)
      this.wishes.set(member, { ranTo, heard: true });
    else this.wishes.delete(member);
  }

  /** The player was handed the copy and goes on from it, as in `goesOn`. */
  tookCopy(member: Member, reached: number, copy: CachedSnapshot): void {
    this.goesOn(member, reached, copy.tick);
    this.copyGiven(member, copy);
  }

  /** No copy came in time and the relay has none: the player builds its first world again. */
  waitedInVain(member: Member): void {
    this.wishes.set(member, { ranTo: this.furthest(member, member.ackedTick), heard: true });
  }

  /** The player has no world and builds the first one again, at once. */
  buildsWorld(member: Member): void {
    const wish = this.wishes.get(member);
    if (wish !== undefined) wish.heard = true;
  }

  /** Somebody would still go on from a fresh copy. */
  get isCopyWanted(): boolean {
    for (const { heard } of this.wishes.values()) if (heard) return true;
    return false;
  }

  wantsCopy(member: Member): boolean {
    return this.wishes.get(member)?.heard === true;
  }

  /** A fresh copy of `tick` came: the players to go on from it. It helps one without a world, and one it spares more
   *  ticks than a return replays. For the others the relay asks no longer. */
  helpedBy(tick: number): readonly Member[] {
    const helped: Member[] = [];
    for (const [member, { heard }] of this.wishes) {
      if (!heard) continue;
      if (!member.loaded || tick - member.ackedTick > RETURN_SNAPSHOT_MAX_TICKS) helped.push(member);
      else this.wishes.delete(member);
    }
    return helped;
  }

  /** The last tick any world of the player ran since it fell behind, `reached` by the newest. */
  private furthest(member: Member, reached: number): number {
    return Math.max(reached, this.wishes.get(member)?.ranTo ?? 0);
  }
}
