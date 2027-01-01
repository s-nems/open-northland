import {
  AssistantRecruit,
  AttackOrder,
  computerModuleRuns,
  Engagement,
  Equipment,
  Female,
  MissionBehaviour,
  MissionObjectId,
  playerTally,
  Rider,
  TrainingOrder,
} from '../../../components/index.js';
import type { PlayerCommand } from '../../../core/commands/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { homeBuildings, homeSettlers } from '../../ai-shared/home-roster.js';
import { mapAiSoldierClaims } from '../../ai-shared/military/ownership.js';
import { marchingMen } from '../../ai-shared/military/settlement-defence.js';
import { towerPostFor } from '../../conflict/tower-post.js';
import type { SystemContext } from '../../context.js';
import { mayChangeTrade } from '../../orders/guards.js';
import { isBarracksOrFoundation, isSoldier } from '../../readviews/index.js';
import { militaryWaits } from '../build-order/order/seat-order.js';
import { gamePhase, minutesToTicks } from '../game-phase.js';
import { BARRACKS_LEAD_TICKS } from '../military/deadline.js';
import { underAttack } from './garrison.js';
import { WORKING_MEN_MIN, workingMen } from './working-men.js';

/**
 * How long after the start the seat turns the soldiers it was placed with into builders (owner ruling: on
 * a map that hands a seat soldiers, everybody becomes a civilian at the start, more useful building than
 * fighting, and still defending as hunters and through the defensive mode). A game minute covers the
 * seat's first workforce decisions and an order a running action defers.
 */
export const DEMOBILIZE_UNTIL_TICK = minutesToTicks(1);

/**
 * The trade changes turning `player`'s soldiers into builders: all of them while the seat raises no army,
 * later as many as its village needs to replace its dead. Only on a seat whose military module runs, so it
 * drafts an army again. The change disarms a man and his arms go to the stores.
 */
export function demobilizeSoldiers(
  world: World,
  ctx: SystemContext,
  player: number,
  builderJob: number | null,
): readonly PlayerCommand[] {
  if (builderJob === null) return [];
  if (!computerModuleRuns(world, player, 'military')) return [];
  const men = raisesNoArmy(world, ctx, player)
    ? startSoldiers(world, ctx, player)
    : soldiersForWork(world, ctx, player);
  return men.map((entity): PlayerCommand => ({ kind: 'setJob', entity, jobType: builderJob }));
}

/**
 * Whether the seat raises no army: inside {@link DEMOBILIZE_UNTIL_TICK}, or (owner ruling: soldiers a chest
 * hands out early build far more than they guard, and the army comes much later) through the opening while
 * the army still waits on its deadline ({@link militaryWaits}), so never once the seat arms or is attacked.
 * Only with no barracks, standing or a site, and no map program, which commands its seat's soldiers.
 */
function raisesNoArmy(world: World, ctx: SystemContext, player: number): boolean {
  if (mapScriptedSeat(ctx, player) || !armyWaits(world, ctx, player)) return false;
  return !homeBuildings(world, ctx, player).some((e) => isBarracksOrFoundation(world, ctx, e));
}

/** Every soldier at home free to change trade ({@link isFreeSoldier}), but a tower's post and a man booked
 *  for arming. */
function startSoldiers(world: World, ctx: SystemContext, player: number): Entity[] {
  return homeSettlers(world, ctx, player).filter(
    (e) =>
      isFreeSoldier(world, ctx, e) && !world.has(e, AssistantRecruit) && towerPostFor(world, ctx, e) === null,
  );
}

/**
 * The soldiers a village short of {@link WORKING_MEN_MIN} working men sends back to work once no raid is on
 * it, no more than the civilians it has lost: a seat that started small keeps its garrison, as does one
 * without a woman, which never grows again. The unarmed go first, the towers' archers last.
 */
function soldiersForWork(world: World, ctx: SystemContext, player: number): Entity[] {
  if (underAttack(world, player)) return [];
  const { humansDied, soldiersDied } = playerTally(world, player);
  const wanted = Math.min(WORKING_MEN_MIN - workingMen(world, ctx, player), humansDied - soldiersDied);
  if (wanted <= 0) return [];
  const settlers = homeSettlers(world, ctx, player);
  if (!settlers.some((e) => world.has(e, Female))) return [];
  const marching = marchingMen(world, player, true);
  const tasked = mapAiSoldierClaims(world, player);
  return settlers
    .filter((e) => isFreeSoldier(world, ctx, e) && mayChangeTrade(world, e) && !isFighting(world, e))
    .filter((e) => !marching.has(e) && !tasked.has(e))
    .map((e) => ({ e, rank: releaseRank(world, ctx, e) }))
    .sort((a, b) => a.rank - b.rank || a.e - b.e)
    .slice(0, wanted)
    .map(({ e }) => e);
}

function isFighting(world: World, e: Entity): boolean {
  return world.has(e, AttackOrder) || world.has(e, Engagement);
}

const UNARMED_RANK = 0;
const FIELD_RANK = 1;
const TOWER_RANK = 2;

function releaseRank(world: World, ctx: SystemContext, e: Entity): number {
  if (towerPostFor(world, ctx, e) !== null) return TOWER_RANK;
  return (world.tryGet(e, Equipment)?.weapon ?? null) === null ? UNARMED_RANK : FIELD_RANK;
}

/** Whether the clock lies in the start window, or in the opening with the seat's army still waiting. */
function armyWaits(world: World, ctx: SystemContext, player: number): boolean {
  if (ctx.tick < DEMOBILIZE_UNTIL_TICK) return true;
  return gamePhase(ctx.tick) === 'opening' && militaryWaits(world, ctx, player, BARRACKS_LEAD_TICKS);
}

/** A soldier (a hero is none) who is no vehicle crew, in no drill and addressed by no map script ({@link
 *  MissionObjectId}, {@link MissionBehaviour}). */
function isFreeSoldier(world: World, ctx: SystemContext, e: Entity): boolean {
  if (!isSoldier(world, ctx.content, e)) return false;
  if (world.has(e, Rider) || world.has(e, TrainingOrder)) return false;
  return !world.has(e, MissionObjectId) && !world.has(e, MissionBehaviour);
}

function mapScriptedSeat(ctx: SystemContext, player: number): boolean {
  return ctx.mapAiScript?.some((row) => row.player === player) ?? false;
}
