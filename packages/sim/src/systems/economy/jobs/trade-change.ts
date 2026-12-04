import { MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  Armor,
  AssistantRecruit,
  AttackOrder,
  Carrying,
  ClaimAnimalOrder,
  Engagement,
  Equipment,
  EquipOrder,
  ExploreOrder,
  Fleeing,
  GraduateWait,
  HarvestFocus,
  HuntFocus,
  HuntRest,
  hasMissionBehaviour,
  NeedOrder,
  NoRegeneration,
  notePlayedJobChange,
  noteSettlerProgress,
  OpenChestOrder,
  Owner,
  PickupClaim,
  Position,
  ProductionCounters,
  Settler,
  SettlerProgress,
  SiteAssignment,
  Stance,
  SupplyRun,
  setSettlerJob,
  setWornWeapon,
  TrainingOrder,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeOfPosition, positionOfNode } from '../../../nav/halfcell.js';
import type { NodeId } from '../../../nav/terrain/index.js';
import type { SystemContext } from '../../context.js';
// Deliberately the module, not `orders/index.js`: that barrel re-exports `orders/work/employment.js`, which
// imports this package's barrel, so a barrel import would close an import cycle.
import { anchorAtFeet, moveAnchor, stampDefaultStance } from '../../orders/combat.js';
import { isFighter, isFighterJob, isSoldier, isSoldierJob } from '../../readviews/index.js';
// Deliberately the leaves, not the goods barrel: that barrel re-exports the equip effect, which applies the
// good-to-class transform through this module, so a barrel import would close a cycle.
import { addCarry } from '../../settlers/atomics/effects/goods/carry.js';
import { placeUnitOnTile } from '../../settlers/atomics/effects/goods/piles.js';
import { isUsed } from '../../settlers/atomics/effects/goods/wear.js';
import { releaseHaulingCart, releaseTradeShip } from '../../vehicles/hauling-cart.js';
import { syncWorkFlagToJob } from '../work-flag.js';

/**
 * Take up `jobType`: retire what the old trade owned - its errands, its auto-combat state, and the gear the
 * new trade may not wear - and stamp the new trade's defaults. The single home of "this settler's trade
 * changed", so no caller can apply half of it. Cancelling the settler's action, route and player order, and
 * setting or dropping the workplace binding, stay the calling path's own steps.
 */
export function applyTradeChange(world: World, ctx: SystemContext, e: Entity, jobType: number): void {
  // A script may fix a unit's trade (`MISSIONS.md`, behaviour bit 6). It holds against every player order
  // and drill, but a soldier taking the soldier's trade again keeps it. Growing out of an age class still
  // reclasses the settler.
  const soldierAgain = isSoldier(world, ctx.content, e) && isSoldierJob(ctx.content, jobType);
  if (hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.JOB_LOCKED) && !soldierAgain) return;
  // A man who takes the soldier's trade with a weapon in hand fights with it.
  if (isSoldierJob(ctx.content, jobType)) wieldHeldWeapon(world, ctx, e);
  const anchor = fighterAnchorOf(world, ctx, e);
  const tradeChanged = world.get(e, Settler).jobType !== jobType;
  if (tradeChanged) releaseTradeVehicles(world, ctx, e);
  rememberCurrentJob(world, e, jobType);
  setSettlerJob(world, e, jobType);
  retireTradeState(world, ctx, e, jobType, anchor, tradeChanged);
}

/**
 * A soldier played as another class than before, his trade unchanged: what the class he leaves owned
 * goes as on a trade change, and he takes the stance of his trade again where he stood. The weapon
 * itself is the caller's to set.
 */
export function applyRearm(world: World, ctx: SystemContext, e: Entity): void {
  const jobType = world.get(e, Settler).jobType;
  if (jobType === null) return;
  const anchor = fighterAnchorOf(world, ctx, e);
  releaseTradeVehicles(world, ctx, e);
  retireTradeState(world, ctx, e, jobType, anchor, true);
  notePlayedJobChange(world, e);
}

/** The weapon row of the good in `e`'s weapon slot, as `e`'s worn {@link Weapon}, when it arms a soldier. */
function wieldHeldWeapon(world: World, ctx: SystemContext, e: Entity): void {
  const goodType = world.tryGet(e, Equipment)?.weapon?.goodType;
  if (goodType === undefined) return;
  const row = contentIndex(ctx.content)
    .weaponByTribeAndGoodType.get(world.get(e, Settler).tribe)
    ?.get(goodType);
  if (row?.jobType !== undefined && isSoldierJob(ctx.content, row.jobType))
    setWornWeapon(world, e, row.typeId);
}

/** The anchor a fighter holds, which a fighter of the new trade keeps. */
function fighterAnchorOf(world: World, ctx: SystemContext, e: Entity): NodeId | null {
  return isFighter(world, ctx.content, e) ? (world.tryGet(e, Stance)?.anchorCell ?? null) : null;
}

/** What only the old trade rode: the carrier's cart and a trader's pinned ship. */
function releaseTradeVehicles(world: World, ctx: SystemContext, e: Entity): void {
  releaseHaulingCart(world, ctx, e);
  releaseTradeShip(world, e);
}

/** Retire the errands and combat state of the trade `e` was played as, and stamp `jobType`'s defaults. */
function retireTradeState(
  world: World,
  ctx: SystemContext,
  e: Entity,
  jobType: number,
  fighterAnchor: NodeId | null,
  tradeChanged: boolean,
): void {
  world.remove(e, TrainingOrder); // a trade change calls off a drill errand
  world.remove(e, GraduateWait); // and a school wait: the trade it was trained for is gone
  world.remove(e, NeedOrder); // and any need the player ordered the old trade to answer
  world.remove(e, NoRegeneration); // regeneration goes back to allowed, as the original re-sets its flag
  world.remove(e, ExploreOrder); // a settler that is no longer a scout stops sweeping
  world.remove(e, OpenChestOrder); // and the new trade may not open the chest it was walking to
  world.remove(e, ClaimAnimalOrder); // nor claim the animal it was following
  if (isFighterJob(ctx.content, jobType)) shedToolOnEnlist(world, e);
  world.remove(e, SiteAssignment);
  // The site must stop counting the abandoned fetch as inbound; the planner's tally re-seeds from live
  // components each tick.
  world.remove(e, SupplyRun);
  world.remove(e, PickupClaim); // and its source stops holding a unit for the abandoned pickup
  world.remove(e, Engagement); // drop any auto-combat state; the new trade re-decides its stance
  world.remove(e, AttackOrder);
  world.remove(e, Fleeing);
  world.remove(e, HuntRest);
  world.remove(e, HuntFocus);
  world.remove(e, HarvestFocus); // the node being taken up belongs to the old trade's search
  // Owned-only, like the spawn stamp: an unowned settler keeps its content-relation combat behavior and
  // carries no Stance at all, so a neutral settler must not gain one here.
  if (world.has(e, Owner)) {
    stampDefaultStance(world, ctx.content, e, jobType);
    // A fighter taking up another class's weapon at a store keeps its place; a new fighter takes this one.
    if (fighterAnchor !== null && isFighterJob(ctx.content, jobType))
      moveAnchor(world, ctx.content, e, fighterAnchor);
    else anchorAtFeet(world, ctx, e);
  }
  // Leaving the fighter trades disarms both the Equipment display slots and the combat Weapon/Armor, since
  // the render draws the armed look from the equipped weapon good over the job.
  if (!isFighterJob(ctx.content, jobType)) {
    setWornWeapon(world, e, null);
    world.remove(e, Armor);
    shedSlotGood(world, e, 'weapon', 'hands');
    shedSlotGood(world, e, 'armor', 'hands');
    world.remove(e, AssistantRecruit); // leaving the fighter band cancels the assistant's booking
  }
  syncWorkFlagToJob(world, ctx, e, jobType);
  // The counters name the old trade's goods; a re-order into the same trade keeps them.
  if (tradeChanged) world.remove(e, ProductionCounters);
}

/** A profession already practised by this settler remains available after retraining. */
function rememberCurrentJob(world: World, e: Entity, nextJob: number): void {
  const current = world.get(e, Settler).jobType;
  if (
    current === null ||
    current === nextJob ||
    world.get(e, SettlerProgress).learned?.job.includes(current) === true
  )
    return;
  const progress = world.mut(e, SettlerProgress);
  progress.learned ??= { job: [], good: [] };
  progress.learned.job.push(current);
  noteSettlerProgress(world, e);
}

/**
 * Authored: a fighter keeps no tool, since a tool aids only production work. Entering a soldier or hero
 * trade empties the slot and calls off a tool-slot equip errand in flight. The freed unit goes straight to
 * the ground - a recruit marches off rather than running the tool to a store first.
 */
function shedToolOnEnlist(world: World, e: Entity): void {
  const order = world.tryGet(e, EquipOrder);
  if (order !== undefined && order.group === 'tool') world.remove(e, EquipOrder);
  shedSlotGood(world, e, 'tool', 'ground');
}

/**
 * Empty one equipment slot the settler's new trade may not use, without swallowing the good. A part-used
 * unit is destroyed, as is one on a positionless settler. A fresh one lands per `into`, the two halves of
 * the authored rule "a store if the economy can manage it, the ground otherwise":
 *
 *  - `hands`: free or same-good hands take it and the delivery drive banks it; anything the hands cannot
 *    take falls to the tile for a porter;
 *  - `ground`: straight to the tile, whatever the hands hold.
 */
function shedSlotGood(
  world: World,
  e: Entity,
  group: 'tool' | 'weapon' | 'armor',
  into: 'hands' | 'ground',
): void {
  const equipment = world.tryGet(e, Equipment);
  const worn = equipment?.[group];
  if (equipment === undefined || worn == null) return;
  const eq = world.mut(e, Equipment);
  eq[group] = null;
  if (isUsed(worn)) return;
  const held = world.tryGet(e, Carrying);
  if (into === 'hands' && (held === undefined || held.goodType === worn.goodType)) {
    addCarry(world, e, worn.goodType, 1);
    return;
  }
  const pos = world.tryGet(e, Position);
  if (pos === undefined) return;
  const node = nodeOfPosition(pos.x, pos.y);
  const at = positionOfNode(node.hx, node.hy); // the node's canonical lattice tile, so drops stack
  placeUnitOnTile(world, at.x, at.y, worn.goodType);
}
