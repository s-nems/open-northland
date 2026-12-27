import { hexDistanceBetween } from '@open-northland/data';
import {
  Building,
  DraughtAnimal,
  FarmAnimal,
  JobAssignment,
  MoveGoal,
  ownerOf,
  Position,
  recordGoods,
  Stockpile,
  UnderConstruction,
} from '../../../../components/index.js';
import { contentIndex } from '../../../../core/content-index.js';
import { ONE } from '../../../../core/fixed.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { NodeId } from '../../../../nav/terrain/index.js';
import type { SystemContext } from '../../../context.js';
import { BREEDING_PAIR, craftablePool } from '../../../economy/production.js';
import { removeSettlerSilently } from '../../../lifecycle/death.js';
import {
  acrossWater,
  attachToFarm,
  farmStands,
  freeStockOf,
  herdedFarms,
  herdOf,
  herdRoom,
  isAdultAnimal,
  recountHerdRows,
  slayDepositGoods,
  speciesGoodOf,
  speciesHerdOf,
} from '../../../livestock/index.js';
import { workplaceStaffable } from '../../../progression/index.js';
import { atomicDuration } from '../../../readviews/animations.js';
import {
  isLivestockWorkplaceType,
  livestockTribeOfGood,
  settlerIdentity,
  slayAtomicOfSpecies,
} from '../../../readviews/index.js';
import { settlementReachAt } from '../../../signposts/settlement-reach.js';
import { entityNode } from '../../../spatial/nodes.js';
import { rankLength, rankWalk } from '../../../spatial/walk-rank.js';
import { buildingWorkerJobs, recipesByProductOf, stockCapacity } from '../../../stores/index.js';
import { startAtomic, walkPickupBatch } from '../../atomics/start.js';
import { enterBuilding } from '../../enter-building.js';
import { stepIn } from '../../indoors.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import { type IdleStands, standsStillForMachine } from '../../planner/idle-replan.js';
import type { PlannerSpacing } from '../../planner/spacing.js';
import { interactionCell, jobAtomics, unclaimedStockOf } from '../../targets/index.js';
import { deliverableGoodProbe } from '../economy/delivery-targets.js';
import { planProducer, type WorkSeatClaims } from '../economy/index.js';
import { livestockApproach } from './approach.js';

/** How close the breeder gets before it takes an animal in hand: the original puts one into
 *  house-interaction mode from within 2 map points. */
const SUMMON_RANGE = 2;

/** How many other farms the breeder will raid for a species it is short of, the original's limit. */
const TAKE_SOURCE_FARMS = 5;

/** Animals one slaughter takes off the herd. */
const SLAUGHTERED_ANIMALS = 1;

/**
 * The breeder's cycle at the farm it is employed at, one branch per planner pass, in the original's own
 * order: adopt a stray, take one from a neighbouring farm while this herd is
 * below a pair, carry a full ware out, slaughter a grown animal past the pair, else breed the pair.
 * Returns false only for a settler that is not a breeder here, so a carrier falls through to its own rung.
 *
 * The species rows are rewritten from the herd at the top of every cycle, as the original recomputes them,
 * and the branches run per species in the breeder's own production order, so a player's craft choice picks
 * which herd it tends.
 */
export function planBreeder(
  plan: PlannerContext,
  seatClaims: WorkSeatClaims,
  spacing: PlannerSpacing,
  idle?: IdleStands,
): boolean {
  const { world, ctx, entity: e } = plan;
  const farm = boundBreederFarm(world, ctx, e, plan.jobType, plan.tribe);
  if (farm === null) return false;
  recountHerdRows(world, ctx, farm);

  const species = tendedSpecies(plan, farm);
  if (adoptStray(plan, farm, species)) return true;
  for (const good of species) {
    if (takeFromNeighbour(plan, farm, good)) return true;
    if (flushFullWare(plan, farm, good)) return true;
    if (planSlay(plan, farm, good)) return true;
    if (breedableNow(world, ctx, farm, good)) {
      planProducer(plan, farm, seatClaims, spacing);
      return true;
    }
  }
  // Nothing to tend this cycle: wait inside the farm, a machine seat's breeder until its idle beat.
  const { terrain, here } = plan;
  enterBuilding(world, e, farm, here, interactionCell(world, ctx, terrain, farm, here), () => {
    if (idle !== undefined && standsStillForMachine(world, e)) idle.stand(e, false, true);
  });
  return true;
}

/** The farm this settler breeds at, or null when it is not the breeding trade there (a farm's carrier
 *  falls through to the porter rung). The gate is the produce atomic of a species the house breeds, the
 *  original's job-enabled production list. */
function boundBreederFarm(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  jobType: number,
  tribe: number,
): Entity | null {
  const binding = world.tryGet(settler, JobAssignment);
  if (binding === undefined) return null;
  const farm = binding.workplace;
  const building = world.tryGet(farm, Building);
  if (building === undefined || building.built < ONE) return null;
  if (world.has(farm, UnderConstruction) || !world.has(farm, Position)) return null;
  if (!isLivestockWorkplaceType(ctx.content, building.buildingType)) return null;
  if (!buildingWorkerJobs(world, ctx, farm).has(jobType)) return null;
  if (!workplaceStaffable(world, ctx, ownerOf(world, farm), tribe, building.buildingType)) return null;
  const atomics = jobAtomics(ctx, jobType);
  for (const good of breedableSpeciesOf(world, ctx, farm)) {
    const produce = contentProduceAtomic(ctx, good);
    if (produce !== null && atomics.has(produce)) return farm;
  }
  return null;
}

/** The species goods `farm` has a breeding recipe for. */
function* breedableSpeciesOf(world: World, ctx: SystemContext, farm: Entity): IterableIterator<number> {
  for (const good of recipesByProductOf(world, ctx, farm)?.keys() ?? []) {
    if (livestockTribeOfGood(ctx.content, good) !== null) yield good;
  }
}

/** The atomic a breeder plays to produce one animal of `good` (`goodtypes.ini` `atomics.produce`). */
function contentProduceAtomic(ctx: SystemContext, good: number): number | null {
  return contentIndex(ctx.content).goods.get(good)?.atomics.produce ?? null;
}

/** The species this breeder tends, in its own craft rotation's order: its production choice narrowed to
 *  the herds the farm breeds and its trade may produce, the test `tendedSpeciesOf` applies per farm. */
function tendedSpecies(plan: PlannerContext, farm: Entity): readonly number[] {
  const { world, ctx, entity: e } = plan;
  const recipes = recipesByProductOf(world, ctx, farm);
  if (recipes === undefined) return [];
  const atomics = jobAtomics(ctx, plan.jobType);
  return craftablePool(world, ctx, e, recipes).filter((good) => {
    if (livestockTribeOfGood(ctx.content, good) === null) return false;
    const produce = contentProduceAtomic(ctx, good);
    return produce !== null && atomics.has(produce);
  });
}

/**
 * Adopt the player's nearest unheld animal of a species this breeder tends into this herd, while the herd
 * has room: nearest the farm's door by the walk the breeder's confinement measures there, else in map
 * points. Instant, as the original's attachment is: the animal then walks itself to the farm on the
 * herding sweep. Only an animal inside the farm's settlement reach is taken: across water it could never
 * walk in, and from another settlement of the same player it would be marched away from its own (our own
 * rule). A species no breeder here tends is never taken, as the herding sweep would let it go again.
 *
 * Approximation: the original gates the adoption on the row of the breeder's own production species; with
 * a rotation over both species there is no single one, so each candidate answers to its own row.
 */
function adoptStray(plan: PlannerContext, farm: Entity, species: readonly number[]): boolean {
  const { world, ctx, terrain } = plan;
  const owner = ownerOf(world, farm);
  if (owner === undefined) return false;
  // One herd count per species up front: the rows are a fact about the farm, not about each candidate.
  const room = new Map<number, boolean>();
  let anyRoom = false;
  for (let i = 0; i < species.length; i++) {
    const good = species[i] as number;
    const roomy = hasRoomForAnother(world, ctx, farm, good);
    room.set(good, roomy);
    anyRoom ||= roomy;
  }
  if (!anyRoom) return false;
  const door = interactionCell(world, ctx, terrain, farm);
  const settlement = settlementReachAt(world, ctx.content, terrain, owner, door);
  const walk = rankWalk(planRank(plan, door));
  let best: Entity | null = null;
  let bestRange = Number.POSITIVE_INFINITY;
  const freeStock = freeStockOf(world, owner);
  for (let i = 0; i < freeStock.length; i++) {
    const animal = freeStock[i] as Entity;
    const good = speciesGoodOf(world, ctx, animal);
    if (good === null || room.get(good) !== true) continue;
    const node = entityNode(world, terrain, animal);
    if (!settlement.allowsNode(node)) continue;
    const range = rankLength(walk, node, hexRange(plan, door, node), bestRange);
    if (range < bestRange || (range === bestRange && best !== null && animal < best)) {
      best = animal;
      bestRange = range;
    }
  }
  if (best === null) return false;
  attachToFarm(world, best, farm);
  recountHerdRows(world, ctx, farm);
  return true;
}

/**
 * Take the nearest animal of `good` from a neighbouring farm of the same player that holds more than a
 * pair of them, but only while this herd is short of a pair itself (the original
 * scans up to {@link TAKE_SOURCE_FARMS} such farms). An animal outside the farm's settlement reach is
 * passed over, as {@link adoptStray} passes one over; the original's scan is not known to check.
 */
function takeFromNeighbour(plan: PlannerContext, farm: Entity, good: number): boolean {
  const { world, ctx, terrain } = plan;
  if (speciesHerdOf(world, ctx, farm, good).all >= BREEDING_PAIR) return false;
  const owner = ownerOf(world, farm);
  if (owner === undefined) return false;
  const door = interactionCell(world, ctx, terrain, farm);
  const settlement = settlementReachAt(world, ctx.content, terrain, owner, door);
  const walk = rankWalk(planRank(plan, door));
  let sources = 0;
  let best: Entity | null = null;
  let bestRange = Number.POSITIVE_INFINITY;
  // Only a farm with animals can hold more than a pair, so the herded farms stand in for every building.
  for (const other of herdedFarms(world)) {
    if (sources >= TAKE_SOURCE_FARMS) break;
    if (other === farm || !world.has(other, Stockpile) || ownerOf(world, other) !== owner) continue;
    if (!farmStands(world, ctx, other)) continue;
    if (speciesHerdOf(world, ctx, other, good).all <= BREEDING_PAIR) continue;
    // A farm offering nothing inside this settlement is not one of the farms the scan draws from.
    let offered = false;
    const herd = herdOf(world, other);
    for (let i = 0; i < herd.length; i++) {
      const animal = herd[i] as Entity;
      if (speciesGoodOf(world, ctx, animal) !== good) continue;
      const node = entityNode(world, terrain, animal);
      if (!settlement.allowsNode(node)) continue;
      offered = true;
      const range = rankLength(walk, node, hexRange(plan, door, node), bestRange);
      if (range < bestRange || (range === bestRange && best !== null && animal < best)) {
        best = animal;
        bestRange = range;
      }
    }
    if (offered) sources += 1;
  }
  if (best === null) return false;
  const from = world.get(best, FarmAnimal).farm;
  attachToFarm(world, best, farm);
  recountHerdRows(world, ctx, farm);
  recountHerdRows(world, ctx, from);
  return true;
}

/**
 * Carry out a ware the slaughter fills, so the next one has shelf room: the goods this species' slay clip
 * deposits, the full one first. A ware no store would take is left where it is rather than parking the
 * breeder (departure: the original flushes and ends the cycle either way).
 */
function flushFullWare(plan: PlannerContext, farm: Entity, good: number): boolean {
  const { world, ctx, entity: e } = plan;
  const deliverable = deliverableGoodProbe(plan);
  const depositGoods = slayDepositGoods(ctx, settlerIdentity(world, ctx.content, e), good);
  for (let i = 0; i < depositGoods.length; i++) {
    const ware = depositGoods[i] as number;
    // A ware a carrier already walks to lift is not full for the breeder.
    if (unclaimedStockOf(world, ctx, plan.supply, farm, ware) < stockCapacity(world, ctx, farm, ware))
      continue;
    if (!deliverable(ware)) continue;
    walkPickupBatch(plan, farm, ware);
    return true;
  }
  return false;
}

/**
 * Slaughter one grown animal past the breeding pair: the breeder walks up to the nearest one at the door,
 * takes it in hand from {@link SUMMON_RANGE} away and waits while it walks itself to the door, then steps
 * onto the door tile with it, takes it in and plays the slay clip, whose own frame events put the wares in
 * the house. An animal another breeder already leads away is left to it, and neither counts toward the pair.
 */
function planSlay(plan: PlannerContext, farm: Entity, good: number): boolean {
  const { world, ctx, terrain, entity: e, here } = plan;
  const slayAtomic = slayAtomicOfSpecies(ctx.content, good);
  if (slayAtomic === null || !jobAtomics(ctx, plan.jobType).has(slayAtomic)) return false;
  const door = interactionCell(world, ctx, terrain, farm);
  const target = slayTarget(plan, farm, good, door);
  if (target === null) return false;

  const held = world.get(target, FarmAnimal);
  const at = entityNode(world, terrain, target);
  if (held.summoner !== e) {
    if (hexRange(plan, here, at) > SUMMON_RANGE) {
      world.add(e, MoveGoal, { cell: livestockApproach(plan, at, SUMMON_RANGE) });
      return true;
    }
    world.mut(target, FarmAnimal).summoner = e;
    return true; // in hand: it walks itself to the door from here
  }
  if (at !== door) {
    // Stay with it on its way in; it is the summon system that walks it.
    if (hexRange(plan, here, at) > SUMMON_RANGE) {
      world.add(e, MoveGoal, { cell: livestockApproach(plan, at, SUMMON_RANGE) });
    }
    return true;
  }
  if (here !== door) {
    world.add(e, MoveGoal, { cell: door });
    return true;
  }
  removeSettlerSilently(world, target);
  recountHerdRows(world, ctx, farm);
  recordGoods(world, ownerOf(world, farm), 'goodsConsumed', good, SLAUGHTERED_ANIMALS);
  // The slay clips have no outdoor graphics, like the breed clips: the breeder works inside the house.
  stepIn(world, e, farm);
  startAtomic(
    world,
    e,
    slayAtomic,
    { kind: 'slay', farm, species: good },
    atomicDuration(ctx.content, settlerIdentity(world, ctx.content, e), slayAtomic),
    farm,
  );
  return true;
}

/** The animal this cycle slaughters: the one this breeder already leads, else - while the herd keeps more
 *  than a breeding pair of grown animals nobody else is leading away - the nearest of those to the door.
 *  One across water is neither a target nor part of the pair until the herding pass lets it go. */
function slayTarget(plan: PlannerContext, farm: Entity, good: number, door: NodeId): Entity | null {
  const { world, ctx, terrain, entity: e } = plan;
  let spare = 0;
  let best: Entity | null = null;
  let bestRange = Number.POSITIVE_INFINITY;
  const herd = herdOf(world, farm);
  for (let i = 0; i < herd.length; i++) {
    const animal = herd[i] as Entity;
    if (!isAdultAnimal(world, animal) || speciesGoodOf(world, ctx, animal) !== good) continue;
    const summoner = world.get(animal, FarmAnimal).summoner;
    if (summoner === e) return animal; // already in hand - it keeps priority
    // Departure: the original prefers the animal already in house-interaction mode, so a farm's second
    // breeder converges on the one its colleague leads and finds it gone. Passing it over puts that
    // breeder on the next animal instead, and keeps it out of the count that decides the pair.
    if (summoner !== null) continue;
    if (world.has(animal, DraughtAnimal)) continue; // walking to the cart that recruited it
    if (acrossWater(world, terrain, animal, door)) continue;
    // One beyond the breeder's walk is left alone like one across water.
    if (plan.limit !== null && !plan.limit.allowsNode(entityNode(world, terrain, animal))) continue;
    spare += 1;
    const range = hexRange(plan, door, entityNode(world, terrain, animal));
    if (range < bestRange || (range === bestRange && best !== null && animal < best)) {
      best = animal;
      bestRange = range;
    }
  }
  return spare > BREEDING_PAIR ? best : null;
}

/** Whether the pair stands and the herd has room for what it would bear. */
function breedableNow(world: World, ctx: SystemContext, farm: Entity, good: number): boolean {
  const herd = speciesHerdOf(world, ctx, farm, good);
  return herd.adults === BREEDING_PAIR && hasRoomForAnother(world, ctx, farm, good);
}

function hasRoomForAnother(world: World, ctx: SystemContext, farm: Entity, good: number): boolean {
  return herdRoom(world, ctx, farm, good) > 0;
}

/** Map-point distance between two nodes, the metric the original's ranges are measured in. */
function hexRange(plan: PlannerContext, from: NodeId, to: NodeId): number {
  const a = plan.terrain.coordsOf(from);
  const b = plan.terrain.coordsOf(to);
  return hexDistanceBetween(a.x, a.y, b.x, b.y);
}
