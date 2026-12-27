import {
  Age,
  AnimalForm,
  AnimalRunning,
  Armor,
  AssistantChildOrder,
  AssistantRecruit,
  AtomicClock,
  AttackOrder,
  addPerson,
  addWildlife,
  Building,
  BuildMode,
  Carrying,
  Chat,
  ChatCooldown,
  ChatSearchRest,
  ChildOrder,
  ClaimAnimalOrder,
  CoinDrillOrder,
  CurrentAtomic,
  DeferredOrder,
  Engagement,
  Equipment,
  type EquipmentData,
  type EquipmentSlot,
  ErectSignpostOrder,
  Evicted,
  ExploreOrder,
  FarmTask,
  Female,
  Fleeing,
  ForageClaim,
  Frightened,
  Frost,
  FrostBlows,
  Garrison,
  GraduateWait,
  HarvestFocus,
  Health,
  Hero,
  HuntFocus,
  HuntRest,
  IdleSince,
  IdleStand,
  JobAssignment,
  LivestockSweep,
  LostWay,
  MakingLove,
  Marriage,
  MealBreak,
  MealBreakRetry,
  Monster,
  MoveGoal,
  MoveSpeed,
  MoveStepPeriod,
  NameIdentity,
  NeedOrder,
  NoRegeneration,
  notePlayedJobChange,
  noteSettlerProgress,
  Obstructed,
  OpenChestOrder,
  OrderQueue,
  Owner,
  ownerOf,
  PathFollow,
  PathRequest,
  PathRoute,
  Person,
  PickupClaim,
  PlayerOrder,
  Position,
  Residence,
  Resting,
  Rider,
  RouteMarch,
  RouteWalked,
  removeCurrentAtomic,
  ScriptedLook,
  ScriptedName,
  Settler,
  SettlerNeeds,
  type SettlerNeedsState,
  SettlerProgress,
  type SettlerProgressState,
  Sheltering,
  SiteAssignment,
  Stance,
  StandIn,
  StashedPerson,
  type StashedPersonState,
  Stranded,
  SupplyRun,
  TrainingOrder,
  UnreachableGoals,
  UnreachableTargets,
  VisualScale,
  WalkFacing,
  Wedding,
  WorkFlag,
  YardDeliveryRoute,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Component, DeepReadonly, Entity, World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { needLevel } from '../lifecycle/needs/levels.js';
import { unitHitpoints } from '../lifecycle/unit-health.js';
import { ruledUnitPool } from '../match/strength-rules.js';
import { animalHitpoints, isAnimalTribe, locomotionOf, MILITARY_MODE } from '../readviews/index.js';
import { entityNode } from '../spatial/nodes.js';

/** Components that belong to the person or to the current order, and are dropped on the way into an
 *  animal body. Durable bindings (job, home, marriage, flag, training, equip errand) stay. */
const DROPPED_IN_FORM: readonly Component<unknown>[] = [
  Armor,
  AssistantChildOrder,
  AssistantRecruit,
  AttackOrder,
  AtomicClock,
  BuildMode,
  Carrying,
  Chat,
  ChatCooldown,
  ChatSearchRest,
  ChildOrder,
  ClaimAnimalOrder,
  CoinDrillOrder,
  CurrentAtomic,
  DeferredOrder,
  Engagement,
  ErectSignpostOrder,
  Evicted,
  ExploreOrder,
  FarmTask,
  Fleeing,
  ForageClaim,
  Frightened,
  GraduateWait,
  HarvestFocus,
  HuntFocus,
  HuntRest,
  IdleSince,
  IdleStand,
  LivestockSweep,
  LostWay,
  MakingLove,
  MealBreak,
  MealBreakRetry,
  MoveGoal,
  MoveSpeed,
  NeedOrder,
  Obstructed,
  OpenChestOrder,
  OrderQueue,
  PathFollow,
  PathRequest,
  PathRoute,
  PickupClaim,
  PlayerOrder,
  Resting,
  RouteMarch,
  RouteWalked,
  Sheltering,
  SiteAssignment,
  StandIn,
  Stranded,
  SupplyRun,
  UnreachableGoals,
  UnreachableTargets,
  WalkFacing,
  YardDeliveryRoute,
];

const PERSON_COMPONENTS: readonly Component<unknown>[] = [
  Person,
  Age,
  Female,
  Hero,
  Monster,
  NameIdentity,
  ScriptedName,
  ScriptedLook,
  VisualScale,
  Equipment,
  Armor,
  NoRegeneration,
  Frost,
  FrostBlows,
  Stance,
  Health,
  SettlerProgress,
  SettlerNeeds,
  Settler,
];

const ANIMAL_COMPONENTS: readonly Component<unknown>[] = [
  AnimalForm,
  StashedPerson,
  Settler,
  SettlerNeeds,
  SettlerProgress,
  Health,
  Stance,
  MoveStepPeriod,
  AnimalRunning,
  Monster,
  Person,
];

const cloneSlot = (slot: DeepReadonly<EquipmentSlot> | null): EquipmentSlot | null =>
  slot === null ? null : { goodType: slot.goodType, degreeOfUse: slot.degreeOfUse };

function cloneEquipment(eq: DeepReadonly<EquipmentData>): EquipmentData {
  return {
    boots: cloneSlot(eq.boots),
    tool: cloneSlot(eq.tool),
    weapon: cloneSlot(eq.weapon),
    armor: cloneSlot(eq.armor),
    misc: eq.misc.map(cloneSlot),
  };
}

function cloneNeeds(needs: DeepReadonly<SettlerNeedsState>): SettlerNeedsState {
  return {
    hunger: needs.hunger,
    fatigue: needs.fatigue,
    piety: needs.piety,
    enjoyment: needs.enjoyment,
    asOf: needs.asOf,
    drain: needs.drain,
    ...(needs.drainPct === undefined ? {} : { drainPct: needs.drainPct }),
  };
}

function cloneProgress(progress: DeepReadonly<SettlerProgressState>): SettlerProgressState {
  return {
    experience: new Map(progress.experience),
    ...(progress.learned === undefined
      ? {}
      : {
          learned: {
            job: [...progress.learned.job],
            good: [...progress.learned.good],
          },
        }),
  };
}

/** Whether `e` may be turned into a living animal of `species` or, with `monster`, a placeable monster
 *  species by a script. */
export function mayTurnIntoAnimal(
  world: World,
  ctx: SystemContext,
  e: Entity,
  species: number,
  monster = false,
): boolean {
  if (!world.isAlive(e) || !world.has(e, Person) || world.has(e, AnimalForm)) return false;
  if (world.has(e, Age)) return false; // grown people only
  if (!world.has(e, Owner) || !world.has(e, Position)) return false;
  if (world.has(e, Rider) || world.has(e, Resting) || world.has(e, Garrison) || world.has(e, Sheltering))
    return false;
  if (monster) return contentIndex(ctx.content).species.has(species);
  if (!isAnimalTribe(ctx.content, species)) return false;
  return (animalHitpoints(ctx.content, species) ?? 0) > 0;
}

function stashPerson(world: World, e: Entity): StashedPersonState {
  const settler = world.get(e, Settler);
  const needs = world.get(e, SettlerNeeds);
  const progress = world.get(e, SettlerProgress);
  const health = world.get(e, Health);
  const stance = world.tryGet(e, Stance);
  const age = world.tryGet(e, Age);
  const female = world.tryGet(e, Female);
  const hero = world.tryGet(e, Hero);
  const monster = world.tryGet(e, Monster);
  const name = world.tryGet(e, NameIdentity);
  const scriptedName = world.tryGet(e, ScriptedName);
  const scriptedLook = world.tryGet(e, ScriptedLook);
  const visualScale = world.tryGet(e, VisualScale);
  const equipment = world.tryGet(e, Equipment);
  const armor = world.tryGet(e, Armor);
  const noRegeneration = world.tryGet(e, NoRegeneration);
  const frost = world.tryGet(e, Frost);
  const frostBlows = world.tryGet(e, FrostBlows);
  return {
    settler: {
      tribe: settler.tribe,
      jobType: settler.jobType,
      ...(settler.membership === 'seat' ? { membership: 'seat' as const } : {}),
    },
    needs: cloneNeeds(needs),
    progress: cloneProgress(progress),
    health: { hitpoints: health.hitpoints, max: health.max },
    stance: {
      mode: stance?.mode ?? MILITARY_MODE.DEFEND,
      anchorCell: stance?.anchorCell ?? null,
    },
    ...(age === undefined ? {} : { age: { ticks: age.ticks, asOf: age.asOf, stage: age.stage } }),
    ...(female === undefined ? {} : { female: { female: true as const } }),
    ...(hero === undefined ? {} : { hero: { hero: hero.hero } }),
    ...(monster === undefined ? {} : { monster: { species: monster.species } }),
    ...(name === undefined ? {} : { name: { pool: name.pool, name: name.name } }),
    ...(scriptedName === undefined ? {} : { scriptedName: { stringId: scriptedName.stringId } }),
    ...(scriptedLook === undefined ? {} : { scriptedLook: { recipes: [...scriptedLook.recipes] } }),
    ...(visualScale === undefined ? {} : { visualScale: { pct: visualScale.pct } }),
    ...(equipment === undefined ? {} : { equipment: cloneEquipment(equipment) }),
    ...(armor === undefined ? {} : { armor: { armorClass: armor.armorClass } }),
    ...(noRegeneration === undefined ? {} : { noRegeneration: { prohibited: true as const } }),
    ...(frost === undefined ? {} : { frost: { amount: frost.amount, tick: frost.tick } }),
    ...(frostBlows === undefined ? {} : { frostBlows: {} }),
  };
}

/**
 * Store the stashed person's bars as they stand at `through`, so time in animal form leaves them
 * untouched. The original drain class waits in the separate fields and returns when the form ends.
 */
function freezeStash(stash: StashedPersonState, through: number): StashedPersonState {
  const needs = stash.needs;
  const frozen = cloneNeeds(needs);
  frozen.hunger = needLevel(needs, 'hunger', through);
  frozen.fatigue = needLevel(needs, 'fatigue', through);
  frozen.enjoyment = needLevel(needs, 'enjoyment', through);
  frozen.asOf = through;
  frozen.drain = 'none';
  delete frozen.drainPct;
  return {
    ...stash,
    needs: frozen,
    needsDrain: needs.drain,
    ...(needs.drainPct === undefined ? {} : { needsDrainPct: needs.drainPct }),
  };
}

/** Turn owned adult person `e` into a living animal of `species` or, with `monster`, a monster of
 *  that species, keeping its entity id, owner, mission object id and durable bindings. The person's
 *  state waits in {@link StashedPerson}. */
export function turnPersonIntoAnimal(
  world: World,
  ctx: SystemContext,
  e: Entity,
  species: number,
  monster = false,
): boolean {
  if (!mayTurnIntoAnimal(world, ctx, e, species, monster)) return false;
  const monsterRow = monster ? contentIndex(ctx.content).species.get(species) : undefined;
  if (monster && monsterRow === undefined) return false;
  const owner = ownerOf(world, e);
  const anchor = ctx.terrain === undefined ? null : entityNode(world, ctx.terrain, e);
  const stash = freezeStash(stashPerson(world, e), Math.max(world.get(e, SettlerNeeds).asOf, ctx.tick - 1));
  // A wedding cannot wait on an animal: its partner's marker is cleared with it.
  const wedding = world.tryGet(e, Wedding);
  if (wedding !== undefined && world.isAlive(wedding.partner)) world.remove(wedding.partner, Wedding);
  world.remove(e, Wedding);
  removeCurrentAtomic(world, e);
  for (const component of DROPPED_IN_FORM) world.remove(e, component);
  for (const component of PERSON_COMPONENTS) world.remove(e, component);

  world.add(e, AnimalForm, {
    animal: true,
    ...(stash.name === undefined ? {} : { name: { ...stash.name } }),
    ...(stash.scriptedName === undefined ? {} : { scriptedName: { ...stash.scriptedName } }),
  });
  world.add(e, StashedPerson, stash);
  if (monsterRow !== undefined) {
    // A monster is a person of a monster tribe, so keep Person and mark its species.
    addPerson(world, e, {
      tribe: monsterRow.tribe,
      jobType: null,
      hunger: stash.needs.hunger,
      fatigue: stash.needs.fatigue,
      piety: stash.needs.piety,
      enjoyment: stash.needs.enjoyment,
    });
    world.add(e, Monster, { species });
    const stock = unitHitpoints(ctx.content, species);
    const pool = ruledUnitPool(world, owner, stock);
    world.add(e, Health, { hitpoints: pool, max: pool });
    world.add(e, Stance, { mode: MILITARY_MODE.DEFEND, anchorCell: anchor });
  } else {
    addWildlife(world, e, species);
    const stock = animalHitpoints(ctx.content, species) ?? 0;
    const pool = ruledUnitPool(world, owner, stock);
    world.add(e, Health, { hitpoints: pool, max: pool });
    const walkSpeed = locomotionOf(ctx.content, species)?.walkSpeed ?? 0;
    if (walkSpeed > 0) world.add(e, MoveStepPeriod, { ticks: walkSpeed });
    world.add(e, Stance, { mode: MILITARY_MODE.DEFEND, anchorCell: anchor });
  }
  noteSettlerProgress(world, e);
  notePlayedJobChange(world, e);
  return true;
}

/** Whether an animal-form entity may return to its stashed person. */
export function mayTurnIntoPerson(world: World, e: Entity): boolean {
  if (!world.isAlive(e) || !world.has(e, AnimalForm)) return false;
  if (!world.has(e, StashedPerson) || !world.has(e, Settler) || !world.has(e, Position)) return false;
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}

/** Return animal-form entity `e` to its stashed person, in place. The animal body is replaced by the
 *  person's stashed components; durable bindings are kept and checked. The bars resume from the tick
 *  before this one, so the time spent as an animal never drains them. */
export function turnAnimalIntoPerson(world: World, ctx: SystemContext, e: Entity): boolean {
  if (!mayTurnIntoPerson(world, e)) return false;
  const stash = world.get(e, StashedPerson);
  removeCurrentAtomic(world, e);
  for (const component of DROPPED_IN_FORM) world.remove(e, component);
  for (const component of ANIMAL_COMPONENTS) world.remove(e, component);

  const needs = cloneNeeds(stash.needs);
  needs.asOf = ctx.tick - 1;
  needs.drain = stash.needsDrain ?? stash.needs.drain;
  const drainPct = stash.needsDrain === undefined ? stash.needs.drainPct : stash.needsDrainPct;
  if (drainPct === undefined) delete needs.drainPct;
  else needs.drainPct = drainPct;
  const anchor =
    ctx.terrain === undefined || !world.has(e, Position) ? null : entityNode(world, ctx.terrain, e);

  world.add(e, Settler, {
    tribe: stash.settler.tribe,
    jobType: stash.settler.jobType,
    ...(stash.settler.membership === 'seat' ? { membership: 'seat' as const } : {}),
  });
  world.add(e, SettlerNeeds, needs);
  world.add(e, SettlerProgress, cloneProgress(stash.progress));
  world.add(e, Person, { person: true });
  world.add(e, Health, { hitpoints: stash.health.hitpoints, max: stash.health.max });
  world.add(e, Stance, { mode: stash.stance.mode, anchorCell: anchor });
  if (stash.age !== undefined) world.add(e, Age, { ...stash.age });
  if (stash.female !== undefined) world.add(e, Female, { female: true });
  if (stash.hero !== undefined) world.add(e, Hero, { hero: stash.hero.hero });
  if (stash.monster !== undefined) world.add(e, Monster, { species: stash.monster.species });
  if (stash.name !== undefined) world.add(e, NameIdentity, { ...stash.name });
  if (stash.scriptedName !== undefined) world.add(e, ScriptedName, { ...stash.scriptedName });
  if (stash.scriptedLook !== undefined)
    world.add(e, ScriptedLook, { recipes: [...stash.scriptedLook.recipes] });
  if (stash.visualScale !== undefined) world.add(e, VisualScale, { ...stash.visualScale });
  if (stash.equipment !== undefined) world.add(e, Equipment, cloneEquipment(stash.equipment));
  if (stash.armor !== undefined) world.add(e, Armor, { ...stash.armor });
  if (stash.noRegeneration !== undefined) world.add(e, NoRegeneration, { prohibited: true });
  if (stash.frost !== undefined) world.add(e, Frost, { ...stash.frost });
  if (stash.frostBlows !== undefined) world.add(e, FrostBlows, {});

  // Durable bindings may point at homes, jobs, spouses or flags removed while the person was an animal.
  const job = world.tryGet(e, JobAssignment);
  if (job !== undefined && (!world.isAlive(job.workplace) || !world.has(job.workplace, Building)))
    world.remove(e, JobAssignment);
  const residence = world.tryGet(e, Residence);
  if (residence !== undefined && (!world.isAlive(residence.home) || !world.has(residence.home, Building)))
    world.remove(e, Residence);
  const flag = world.tryGet(e, WorkFlag);
  if (flag !== undefined && !world.isAlive(flag.flag)) world.remove(e, WorkFlag);
  const training = world.tryGet(e, TrainingOrder);
  if (training !== undefined && !world.isAlive(training.house)) world.remove(e, TrainingOrder);
  const marriage = world.tryGet(e, Marriage);
  if (marriage !== undefined) {
    const spouse = marriage.spouse;
    const child = marriage.child;
    const spouseHolds = world.isAlive(spouse) && world.tryGet(spouse, Marriage)?.spouse === e;
    const childHolds = child !== null && world.isAlive(child);
    if (!spouseHolds && !childHolds) world.remove(e, Marriage);
  }
  noteSettlerProgress(world, e);
  notePlayedJobChange(world, e);
  return true;
}
