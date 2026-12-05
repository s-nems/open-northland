import {
  type AnimalType,
  type ArmorType,
  type AtomicAnimation,
  type BuildingType,
  type ContentSet,
  type GatheringPipeline,
  type GoodType,
  type HumanJobExperienceType,
  type JobType,
  type LandscapeGfx,
  lastByTypeId,
  type Recipe,
  resolveJobAtomics,
  type SpeciesType,
  type TribeType,
  type VehicleType,
  type WeaponType,
} from '@open-northland/data';
import type { GoodsLine } from '../components/economy/infrastructure.js';
import { atomicBindingTables, harvestCapableJobs } from './content-index/atomics.js';
import { byKey, byOptionalKey, byPairKey, lastByPairKey, valueByKey } from './content-index/by-key.js';
import { cadaverGoodCycle } from './content-index/cadaver.js';
import { civilianJobTypes, militaryGoodTypes } from './content-index/combat.js';
import { constructionBills, upgradeBills } from './content-index/construction.js';
import { fighterJobs, jobRoleSets } from './content-index/jobs.js';
import { type LandscapeGrowth, landscapeGrowthByGfx } from './content-index/landscape-growth.js';
import { livestockTables } from './content-index/livestock.js';
import { type LookEntry, type LookTables, lookTables } from './content-index/looks.js';
import {
  mergedRecipes,
  operatorJobSets,
  recipeProductTables,
  stockSlotCapacityTables,
  storedGoodSets,
  type WorkerPost,
  workerJobSets,
  workerPostTables,
} from './content-index/production.js';
import { type EnablingJobTables, enablingJobTables } from './content-index/progression.js';
import { maxWorkCellOffset } from './content-index/terrain.js';

export { constructionBillForType, upgradeBillForType } from './content-index/construction.js';
export type { WorkerPost } from './content-index/production.js';

/** The job types whose atomics can harvest a standing resource ({@link harvestCapableJobs}). */
export function harvestJobsOf(content: ContentSet): ReadonlySet<number> {
  return contentIndex(content).harvestJobs;
}

/** Whether `jobType` may run the atomic, its `baseJob` chain and `forbiddenAtomics` resolved. */
export function jobAllowsAtomic(content: ContentSet, jobType: number | null, atomicId: number): boolean {
  return jobType !== null && (contentIndex(content).atomicsByJob.get(jobType)?.has(atomicId) ?? false);
}

/**
 * O(1) lookup maps over a {@link ContentSet}'s arrays, keyed the way per-tick code queries them. Pure
 * derived data over immutable content, never hashed and never mutated, so it is determinism-neutral. A
 * duplicate key keeps the first array entry unless the field says otherwise.
 */
export interface ContentIndex {
  readonly buildings: ReadonlyMap<number, BuildingType>;
  readonly goods: ReadonlyMap<number, GoodType>;
  readonly jobs: ReadonlyMap<number, JobType>;
  readonly tribes: ReadonlyMap<number, TribeType>;
  /** Monster species by their `typeId`. */
  readonly species: ReadonlyMap<number, SpeciesType>;
  /** The `jobEnables*` tech graph grouped for the unlock gate. */
  readonly enablingJobsByTribe: EnablingJobTables;
  readonly vehicles: ReadonlyMap<number, VehicleType>;
  /** Command-boundary building lookup - last-wins on a duplicate typeId, unlike {@link buildings}. */
  readonly commandBuildings: ReadonlyMap<number, BuildingType>;
  /** The building type one level below each chained type - `upgradeTarget` inverted. */
  readonly buildingLevelBelow: ReadonlyMap<number, number>;
  /** Command-boundary job lookup - last-wins on a duplicate typeId, unlike {@link jobs}. */
  readonly commandJobs: ReadonlyMap<number, JobType>;
  /** Armor types by their armor-class `typeId`. */
  readonly armor: ReadonlyMap<number, ArmorType>;
  /** Armor types by the good that is the armor (`goodType`), how a worn `Equipment.armor` slot joins
   *  its `[armortype]` record; first-wins, a record with no `goodType` is absent. */
  readonly armorByGoodType: ReadonlyMap<number, ArmorType>;
  /** Good types that are themselves a weapon or piece of armor. The natural-weapon sentinel (no
   *  `goodType`) contributes nothing. */
  readonly militaryGoods: ReadonlySet<number>;
  /** Experience tracks by the track's own `typeId`, not by job. */
  readonly jobExperience: ReadonlyMap<number, HumanJobExperienceType>;
  /** Animal records by their `tribeType` (an animal's identity is its tribe). */
  readonly animalsByTribe: ReadonlyMap<number, AnimalType>;
  /** The goods a hunter's cadaver yields, one per pluck of each stage in turn ({@link cadaverGoodCycle}). */
  readonly cadaverGoodCycle: readonly number[];
  /** Livestock species (`catchable` animal tribeType) → its species good, the animal farm's breeding
   *  product and herd row. */
  readonly livestockGoodByTribe: ReadonlyMap<number, number>;
  /** Reverse of {@link livestockGoodByTribe}: species goodType → the species' animal tribeType. */
  readonly livestockTribeByGood: ReadonlyMap<number, number>;
  /** Building types with a breeding recipe - the farms a claimed herd attaches to. */
  readonly livestockWorkplaceTypes: ReadonlySet<number>;
  /** Species good → the breeder atomic that slaughters one of its adults. */
  readonly livestockSlayAtomicByGood: ReadonlyMap<number, number>;
  /** Atomic animations by `name` (the `setatomic` join key), first-wins. */
  readonly atomicAnimationsByName: ReadonlyMap<string, AtomicAnimation>;
  /** Per building type: its worker posts, a soldier class's as the soldier's with its weapon good. */
  readonly workerPostsByBuilding: ReadonlyMap<number, readonly WorkerPost[]>;
  /** Per building type: the set of job types its {@link workerPostsByBuilding} take (empty for a type
   *  with no worker slots). */
  readonly workerJobsByBuilding: ReadonlyMap<number, ReadonlySet<number>>;
  /** Per building type: the worker-slot trades whose presence runs the craft ({@link operatorJobSets}). */
  readonly operatorJobsByBuilding: ReadonlyMap<number, ReadonlySet<number>>;
  /** Per building type: the set of good types its `stock` slots store - what an employed gatherer may
   *  forage for. Absent for a type declaring no stock slots. */
  readonly storedGoodsByBuilding: ReadonlyMap<number, ReadonlySet<number>>;
  /**
   * Per building type: `goodType → its stock slot capacity`, the per-good ceiling `stockCapacity`
   * reads. First-wins per good; absent for a slot-less type.
   */
  readonly stockSlotCapacityByBuilding: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /**
   * Per producing building type: `product goodType → the recipe whose first output is that good`;
   * first-wins on a duplicate product.
   */
  readonly recipeByProductByBuilding: ReadonlyMap<number, ReadonlyMap<number, Recipe>>;
  /**
   * Per producing building type: the union over its per-product recipes, with inputs summed per
   * goodType and one output line per product, both in ascending canonical order. Absent for a
   * non-producing type.
   */
  readonly mergedRecipeByBuilding: ReadonlyMap<number, Recipe>;
  /** The worn/stored weapon type key; later rows replace earlier definitions of the same type. */
  readonly weaponsByTribeAndTypeId: ReadonlyMap<number, ReadonlyMap<number, WeaponType>>;
  /** Civilian descendants of `civilian`, excluding soldier and hero roles. */
  readonly civilianJobs: ReadonlySet<number>;
  /** Tribe-local bare hands for a civilian with no class weapon. */
  readonly fistsByTribe: ReadonlyMap<number, WeaponType>;
  /** Class weapons, first-wins per pair in source order. The wall bow is excluded: its row names the
   * civilian job, but only a defence-mode building fires it. */
  readonly weaponsByTribeAndJob: ReadonlyMap<number, ReadonlyMap<number, WeaponType>>;
  /** Which weapon a craftable good is (`weapons.ini` `goodtype`); first-wins per pair in source order. */
  readonly weaponByTribeAndGoodType: ReadonlyMap<number, ReadonlyMap<number, WeaponType>>;
  /** The first weapon row of each tribe (source order) - a jobless animal's weapon (its combat identity is
   *  its tribe alone). */
  readonly firstWeaponByTribe: ReadonlyMap<number, WeaponType>;
  /** Each tribe's `house_bow` row - the wall bow a defence-mode building fires, resolved by weapon id
   *  because no trade carries it. */
  readonly houseBowByTribe: ReadonlyMap<number, WeaponType>;
  /**
   * Per tribe: the `setatomic` bindings resolved `jobType → atomicId → animation name`, last-wins over
   * file order so a later `setatomic` line for the same (job, atomic) shadows an earlier one.
   */
  readonly atomicBindingsByTribe: ReadonlyMap<number, ReadonlyMap<number, ReadonlyMap<number, string>>>;
  readonly gatheringPipelinesByGood: ReadonlyMap<number, GatheringPipeline>;
  /** Landscape gfx by their `index`, the gathering pipeline's join key; last-wins on a duplicate. */
  readonly landscapeGfxByIndex: ReadonlyMap<number, LandscapeGfx>;
  /** How each record that grows in place grows ({@link landscapeGrowthByGfx}). */
  readonly landscapeGrowthByGfx: ReadonlyMap<number, LandscapeGrowth>;
  /** Per job type: the atomic ids the job may run - the `jobtypes` permission gate. */
  readonly atomicsByJob: ReadonlyMap<number, ReadonlySet<number>>;
  /** The flag-gathering trades: jobs whose {@link atomicsByJob} include a non-farmed good's harvest
   *  atomic. */
  readonly harvestJobs: ReadonlySet<number>;
  /** Good type → harvest atomic; later defined harvests replace earlier ones without reordering keys. */
  readonly harvestAtomicByGood: ReadonlyMap<number, number>;
  /** The soldier's and the hero's profession, null for a content without one ({@link fighterJobs}). */
  readonly soldierProfession: number | null;
  readonly heroProfession: number | null;
  /** The jobs of the soldier's and the hero's profession: its own and every job it is played as. */
  readonly soldierJobs: ReadonlySet<number>;
  readonly heroJobs: ReadonlySet<number>;
  /** The trades of each {@link jobRoleSets} role, by job typeId. */
  readonly scoutJobs: ReadonlySet<number>;
  readonly hunterJobs: ReadonlySet<number>;
  readonly druidJobs: ReadonlySet<number>;
  /** Catalog slug → typeId over the goods, buildings, jobs and tribes, first declaration wins: the join
   *  for a rule authored by name, such as the chest-contents table. */
  readonly goodTypeBySlug: ReadonlyMap<string, number>;
  readonly buildingTypeBySlug: ReadonlyMap<string, number>;
  readonly jobTypeBySlug: ReadonlyMap<string, number>;
  readonly tribeTypeBySlug: ReadonlyMap<string, number>;
  readonly vehicleTypeBySlug: ReadonlyMap<string, number>;
  /** Landscape `typeId` by slug, first declaration wins. */
  readonly landscapeTypeBySlug: ReadonlyMap<string, number>;
  /**
   * Per building type: the from-scratch construction bill a newly-placed site must be delivered. A
   * leveled type sums every tier's own `construction` up to and including it, so placing tier N costs
   * tier 1 plus N-1 upgrades; an upgrading site instead pays {@link upgradeBillByTarget}. The per-tier
   * costs and `upgradeTarget` chain are extracted; the merge is authored, because the original only ever
   * places a chain's base tier.
   */
  readonly constructionBillByBuilding: ReadonlyMap<number, readonly GoodsLine[]>;
  /** Per chained type, per tier above it: the bill of upgrading straight to that tier. */
  readonly upgradeBillByTarget: ReadonlyMap<number, ReadonlyMap<number, readonly GoodsLine[]>>;
  /** The building looks by set and type, and the set each tribe builds from. */
  readonly looks: LookTables;
  /**
   * The largest Manhattan node-offset any resource's work cell can sit from its anchor, floored at the
   * lattice's widest single step ({@link maxWorkCellOffset}). A radius-bounded candidate query widened by
   * this slack contains every node whose work cell could pass the radius test; over-covering only grows
   * the queried box.
   */
  readonly maxResourceWorkOffset: number;
}

/** One index per ContentSet, built lazily and shared; a WeakMap so a dropped set frees its index. */
const indexCache = new WeakMap<ContentSet, ContentIndex>();
/** The last set asked for: a running game asks with one set thousands of times a tick, and an identity
 *  check is far cheaper than the WeakMap probe. Holds at most that one set alive. */
let lastContent: ContentSet | null = null;
let lastIndex: ContentIndex | null = null;

export function contentIndex(content: ContentSet): ContentIndex {
  if (content === lastContent && lastIndex !== null) return lastIndex;
  let index = indexCache.get(content);
  if (index === undefined) {
    index = buildIndex(content);
    indexCache.set(content, index);
  }
  lastContent = content;
  lastIndex = index;
  return index;
}

function buildIndex(content: ContentSet): ContentIndex {
  const workerPosts = workerPostTables(content);
  const workerJobs = workerJobSets(workerPosts);
  const jobs = byKey(content.jobs, (j) => j.typeId);
  const roles = jobRoleSets(jobs);
  const fighters = fighterJobs(jobs);
  const tribes = byKey(content.tribes, (t) => t.typeId);
  const livestock = livestockTables(content);
  const atomicBindings = atomicBindingTables(content);
  return {
    buildings: byKey(content.buildings, (b) => b.typeId),
    goods: byKey(content.goods, (g) => g.typeId),
    jobs,
    tribes,
    species: byKey(content.species, (row) => row.typeId),
    enablingJobsByTribe: enablingJobTables(tribes),
    vehicles: byKey(content.vehicles, (v) => v.typeId),
    commandBuildings: lastByTypeId(content.buildings),
    buildingLevelBelow: levelBelowTypes(content),
    commandJobs: lastByTypeId(content.jobs),
    armor: byKey(content.armor, (a) => a.typeId),
    armorByGoodType: byOptionalKey(content.armor, (a) => a.goodType),
    militaryGoods: militaryGoodTypes(content),
    jobExperience: byKey(content.jobExperience, (t) => t.typeId),
    animalsByTribe: byKey(content.animals, (a) => a.tribeType),
    cadaverGoodCycle: cadaverGoodCycle(content),
    livestockGoodByTribe: livestock.goodByTribe,
    livestockTribeByGood: livestock.tribeByGood,
    livestockWorkplaceTypes: livestock.workplaceTypes,
    livestockSlayAtomicByGood: livestock.slayAtomicByGood,
    atomicAnimationsByName: byKey(content.atomicAnimations, (a) => a.name),
    workerPostsByBuilding: workerPosts,
    workerJobsByBuilding: workerJobs,
    operatorJobsByBuilding: operatorJobSets(workerJobs, content),
    storedGoodsByBuilding: storedGoodSets(content),
    stockSlotCapacityByBuilding: stockSlotCapacityTables(content),
    recipeByProductByBuilding: recipeProductTables(content),
    mergedRecipeByBuilding: mergedRecipes(content),
    atomicBindingsByTribe: atomicBindings,
    gatheringPipelinesByGood: byKey(content.gatheringPipeline, (p) => p.goodType),
    landscapeGfxByIndex: new Map(content.landscapeGfx.map((g) => [g.index, g])), // last-wins
    landscapeGrowthByGfx: landscapeGrowthByGfx(content),
    atomicsByJob: resolveJobAtomics(content.jobs),
    constructionBillByBuilding: constructionBills(content),
    upgradeBillByTarget: upgradeBills(content.buildings),
    looks: lookTables(content),
    harvestJobs: harvestCapableJobs(content),
    harvestAtomicByGood: harvestAtomicsByGood(content),
    soldierProfession: fighters.soldierProfession,
    heroProfession: fighters.heroProfession,
    soldierJobs: fighters.soldier,
    heroJobs: fighters.hero,
    scoutJobs: roles.scout,
    druidJobs: roles.druid,
    goodTypeBySlug: valueByKey(
      content.goods,
      (g) => g.id,
      (g) => g.typeId,
    ),
    buildingTypeBySlug: valueByKey(
      content.buildings,
      (b) => b.id,
      (b) => b.typeId,
    ),
    jobTypeBySlug: valueByKey(
      content.jobs,
      (j) => j.id,
      (j) => j.typeId,
    ),
    tribeTypeBySlug: valueByKey(
      content.tribes,
      (t) => t.id,
      (t) => t.typeId,
    ),
    vehicleTypeBySlug: valueByKey(
      content.vehicles,
      (v) => v.id,
      (v) => v.typeId,
    ),
    landscapeTypeBySlug: valueByKey(
      content.landscape,
      (l) => l.id,
      (l) => l.typeId,
    ),
    hunterJobs: roles.hunter,
    maxResourceWorkOffset: maxWorkCellOffset(content),
    civilianJobs: civilianJobTypes(jobs, fighters),
    fistsByTribe: byOptionalKey(
      content.weapons.filter((w) => w.id === 'fist'),
      (w) => w.tribeType,
    ),
    weaponsByTribeAndTypeId: lastByPairKey(
      content.weapons,
      (w) => w.tribeType,
      (w) => w.typeId,
    ),
    weaponsByTribeAndJob: byPairKey(
      content.weapons.filter((w) => w.id !== HOUSE_BOW_WEAPON_ID),
      (w) => w.tribeType,
      (w) => w.jobType,
    ),
    weaponByTribeAndGoodType: byPairKey(
      content.weapons,
      (w) => w.tribeType,
      (w) => w.goodType,
    ),
    firstWeaponByTribe: byOptionalKey(content.weapons, (w) => w.tribeType),
    houseBowByTribe: byOptionalKey(
      content.weapons.filter((w) => w.id === HOUSE_BOW_WEAPON_ID),
      (w) => w.tribeType,
    ),
  };
}

/** The stable `weapons.ini` id of the wall bow. */
const HOUSE_BOW_WEAPON_ID = 'house_bow';

/** A type's rung on its `upgradeTarget` chain, 0 for the first tier or a type outside any chain. Bounded
 *  by the chain links, so a looping chain cannot hang it. */
export function buildingLevelOf(index: ContentIndex, typeId: number): number {
  let level = 0;
  for (let at = typeId; level < index.buildingLevelBelow.size; level++) {
    const below = index.buildingLevelBelow.get(at);
    if (below === undefined) break;
    at = below;
  }
  return level;
}

/** Whether `look` draws its type at `stage`: the one rule every writer of a building's level asks, so a
 *  house never stands at a stage its look does not draw. */
function drawsStage(look: LookEntry, stage: number): boolean {
  return Number.isInteger(stage) && stage >= 0 && stage < look.stages;
}

/** The level a house standing as `look` takes at `stage`: its type's rung raised by the stage, or the rung
 *  for a stage the look does not draw. */
export function levelOfStage(index: ContentIndex, look: LookEntry, stage: number | undefined): number {
  const rung = buildingLevelOf(index, look.typeId);
  return stage !== undefined && drawsStage(look, stage) ? rung + stage : rung;
}

/** The stage at which a house standing as `look` stands at `level`; undefined for a level the look does not
 *  draw. */
export function stageOfLevel(index: ContentIndex, look: LookEntry, level: number): number | undefined {
  const stage = level - buildingLevelOf(index, look.typeId);
  return drawsStage(look, stage) ? stage : undefined;
}

/** The first tier of `typeId`'s `upgradeTarget` chain, `typeId` itself outside any chain. Bounded like
 *  {@link buildingLevelOf}. */
export function buildingChainBaseOf(index: ContentIndex, typeId: number): number {
  let at = typeId;
  for (let step = 0; step < index.buildingLevelBelow.size; step++) {
    const below = index.buildingLevelBelow.get(at);
    if (below === undefined) break;
    at = below;
  }
  return at;
}

/** {@link buildingLevelOf} for a caller holding the content set, not its index. */
export function buildingLevelForType(content: ContentSet, typeId: number): number {
  return buildingLevelOf(contentIndex(content), typeId);
}

/** A finished building type's stock slot sizes by good, as every store rule reads them; empty for a type
 *  that stocks nothing. */
export function stockSlotsForType(content: ContentSet, typeId: number): ReadonlyMap<number, number> {
  return contentIndex(content).stockSlotCapacityByBuilding.get(typeId) ?? NO_SLOTS;
}

const NO_SLOTS: ReadonlyMap<number, number> = new Map();

function levelBelowTypes(content: ContentSet): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  for (const building of content.buildings) {
    const above = building.upgradeTarget;
    if (above !== undefined && !out.has(above)) out.set(above, building.typeId);
  }
  return out;
}

function harvestAtomicsByGood(content: ContentSet): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  for (const good of content.goods) {
    if (good.atomics.harvest !== undefined) out.set(good.typeId, good.atomics.harvest);
  }
  return out;
}
