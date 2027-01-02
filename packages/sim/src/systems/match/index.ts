import {
  AnimalForm,
  deadPlayerBits,
  Female,
  goalsMatchVictory,
  Hero,
  isMatchParticipant,
  isValidPlayer,
  markPlayerDead,
  markPlayersWon,
  matchGoalTable,
  matchOutcome,
  matchParticipantBits,
  Owner,
  Person,
  playerBit,
  playersOfBits,
  StashedPerson,
  scriptedMatchVictory,
  wonPlayerBits,
} from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import type { System, SystemContext } from '../context.js';
import { isAdultSettler } from '../family/eligibility.js';
import { removeVehiclesOf } from '../vehicles/remove.js';
import { checkMatchGoals } from './goals.js';
import { allMutualFriends, hasTwoSeats } from './standing.js';

export { MATCH_GOAL_CHECK_TICKS, type MatchGoalProgress, matchGoalProgress } from './goals.js';

/**
 * Death-check cadence in ticks: the first check lands on the cadence tick past the grace period.
 * Approximation modelled on a reading of the original's per-tick player check, unconfirmed against
 * the running original; the counts assume the approximated 12 Hz clock.
 */
export const MATCH_DEATH_GRACE_TICKS = 720;
export const MATCH_DEATH_CHECK_INTERVAL_TICKS = 125;

/** A seat without a living adult man or hero dies (engine-build reading; the heroine is a hero and
 *  counts). Skirmish mode needs two seats and stops after the survivors win by mutual friendship
 *  (approximation). Script mode checks even one seat and leaves victory to script results; death
 *  checks continue after a scripted win. Goals mode checks even one seat and leaves every verdict, a
 *  death's defeat included, to the goal table. */
export const matchSystem: System = (world, ctx) => {
  const participants = matchParticipantBits(world);
  // The goal table also decides seats that cannot die, so it runs on its own seats, not the participants.
  if (goalsMatchVictory(world)) {
    if (matchGoalTable(world).seats === 0) return;
    if (deathCheckDue(ctx.tick)) markDeaths(world, ctx, participants, false);
    checkMatchGoals(world, ctx);
    return;
  }
  if (participants === 0) return;
  const scripted = scriptedMatchVictory(world);
  if (!scripted && (!hasTwoSeats(participants) || wonPlayerBits(world) !== 0)) return;
  if (!deathCheckDue(ctx.tick)) return;

  const dead = markDeaths(world, ctx, participants, true);
  if (scripted) return;
  const standing = participants & ~dead;
  if (dead === 0 || standing === 0 || !allMutualFriends(world, playersOfBits(standing))) return;
  markPlayersWon(world, standing);
  for (const player of playersOfBits(standing)) ctx.events.emit({ kind: 'playerWon', player });
};

function deathCheckDue(tick: number): boolean {
  return tick >= MATCH_DEATH_GRACE_TICKS && tick % MATCH_DEATH_CHECK_INTERVAL_TICKS === 0;
}

/** Mark every participant left without a living adult man or hero dead, announcing the defeat when
 *  `announce`; returns the dead set. */
function markDeaths(world: World, ctx: SystemContext, participants: number, announce: boolean): number {
  let dead = deadPlayerBits(world);
  const pending = participants & ~dead;
  if (pending === 0) return dead;
  const manned = playersWithAdultMen(world, pending);
  for (const player of playersOfBits(pending & ~manned)) {
    defeatSeat(world, ctx, player, announce);
    dead |= playerBit(player);
  }
  return dead;
}

/** A participant still undecided that gives the match up is defeated as a seat whose people died out
 *  is; under a goal table the loss lands on the table's next check, a duel's still on this tick. */
export function surrenderSeat(world: World, ctx: SystemContext, player: number): void {
  if (!isMatchParticipant(world, player) || matchOutcome(world, player) !== 'undecided') return;
  ctx.events.emit({ kind: 'playerSurrendered', player });
  defeatSeat(world, ctx, player, !goalsMatchVictory(world));
}

function defeatSeat(world: World, ctx: SystemContext, player: number, announce: boolean): void {
  markPlayerDead(world, player);
  if (announce) ctx.events.emit({ kind: 'playerDefeated', player });
  // A dead seat's vehicles are destroyed, never transferred (reading of the original's teardown).
  removeVehiclesOf(world, ctx, player, 'defeated');
}

/** The slots of `candidates` owning at least one living adult man or hero, as a bitmask. One pass over
 *  the persons, so the check costs the population once per cadence tick rather than once per player. */
function playersWithAdultMen(world: World, candidates: number): number {
  let manned = 0;
  const mark = (player: number): boolean => {
    if (!isValidPlayer(player)) return false;
    const bit = playerBit(player);
    if ((candidates & bit) === 0 || (manned & bit) !== 0) return false;
    manned |= bit;
    return manned === candidates;
  };
  for (const e of world.query(Person, Owner)) {
    if (world.has(e, AnimalForm)) continue;
    if ((world.has(e, Female) && !world.has(e, Hero)) || !isAdultSettler(world, e)) continue;
    if (mark(world.get(e, Owner).player)) return manned;
  }
  // A person in monster form also holds `Person`; a person in an animal body only keeps the stash.
  // Both still count as the seat's adult man, so a script changing the last one does not defeat him.
  for (const e of world.query(AnimalForm, Owner, StashedPerson)) {
    if (!world.isAlive(e)) continue;
    const stash = world.get(e, StashedPerson);
    if (stash.female !== undefined || stash.age !== undefined) continue;
    if (mark(world.get(e, Owner).player)) return manned;
  }
  return manned;
}
