import {
  type ContentSet,
  type EquipCategory,
  foldsHero,
  heroJob,
  heroPersonOf,
  isHeroine,
  MISSION_BEHAVIOUR,
  stagedPersonOf,
} from '@open-northland/data';
import {
  Age,
  Armor,
  addPerson,
  Equipment,
  type EquipmentSlot,
  Female,
  Health,
  Hero,
  MISC_EQUIP_SLOTS,
  Monster,
  MoveSpeed,
  nameHuman,
  Owner,
  Position,
  ScriptedLook,
  Settler,
  setVisualScale,
  setWornWeapon,
  stampMissionBehaviour,
  stampMissionId,
  stampOwner,
  WorkFlag,
} from '../../components/index.js';
import type { Command, SettlerEquipment, SettlerEquipmentSlot } from '../../core/commands/index.js';
import { contentIndex } from '../../core/content-index.js';
import { fx, ONE } from '../../core/fixed.js';
import type { PersonalNames } from '../../core/personal-names.js';
import type { Rng } from '../../core/rng.js';
import type { Entity, World } from '../../ecs/world.js';
import { positionOfNode } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { holdToGatherGood } from '../economy/gather-goods.js';
import { jobCanHarvestGood, syncWorkFlagToJob } from '../economy/work-flag.js';
import { rollInitialNeed } from '../lifecycle/needs/index.js';
import { evictSettlerFromBlockedSpawn } from '../movement/evict.js';
import { anchorAtFeet, stampDefaultStance } from '../orders/index.js';
import {
  heroMayCarry,
  isAnimalTribe,
  isArmedClassJob,
  isMonsterTribe,
  mayChangeEquipment,
  personJobOf,
} from '../readviews/index.js';
import { attachAuthoredBuildings, attachAuthoredVehicle } from './attach.js';

/**
 * The data of a settler to create: the `spawnSettler` command payload minus its `kind`, so a scene's direct
 * pre-tick-0 placement and the runtime command share one entity-assembly path. `x`/`y` are half-cell node
 * coords, like every sim command. The authored attachment anchors are absent because binding a settler to
 * a standing building is the runtime seam's work, not entity assembly.
 */
export type SettlerSpec = Omit<
  Extract<Command, { kind: 'spawnSettler' }>,
  'kind' | 'home' | 'workplace' | 'vehicle'
>;

export { HUMAN_HITPOINTS } from '../lifecycle/unit-health.js';

import { unitHitpoints } from '../lifecycle/unit-health.js';
import { ruledUnitPool } from '../match/strength-rules.js';

/** The idle/unemployed job sentinel: the command wire form of `jobType: null`, since a command field cannot
 *  carry null. Valid on any content, including one whose job table starts at typeId 1. */
export const IDLE_JOB_TYPE = 0;

/** The `spawnSettler` fields of who a script line or a map-AI task makes: a person by the job of his
 *  profession, a monster by its species alone. One naming neither makes nobody: the spawn refuses it. */
export function spawnedWho(
  jobType: number | undefined,
  species: number | undefined,
): { readonly jobType?: number; readonly species?: number } {
  if (species !== undefined) return { species };
  return jobType === undefined ? {} : { jobType };
}

/** Original behavior: every hero is created wearing new shoes that never wear out, so it walks at the
 *  shod pace from its first step. */
const HERO_SHOES_GOOD = 'shoes';
/** Original behavior: every hero is created with these behaviour bits beside its spawn's own mask, so its
 *  needs never change, its job is fixed, its shoes never wear and its fighting never improves; a script
 *  may clear them. The original also sets the import bit (7) on most heroes; it is left out because this
 *  build draws that bit as the import marker. */
export const HERO_BEHAVIOUR =
  MISSION_BEHAVIOUR.NEEDS_FROZEN |
  MISSION_BEHAVIOUR.JOB_LOCKED |
  MISSION_BEHAVIOUR.SHOES_DO_NOT_WEAR |
  MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE;

/**
 * The hero a spawn makes: its `hero`, else the hero the profession's own job is played as; undefined
 * for a spawn of another profession, null for one the content refuses (a hero beside another
 * profession, or one it does not know).
 */
function spawnedHero(content: ContentSet, spec: SettlerSpec): number | undefined | null {
  const jobType = spec.jobType ?? null;
  if (!foldsHero(content, jobType)) return spec.hero === undefined ? undefined : null;
  const hero = spec.hero ?? heroPersonOf(content, jobType)?.hero;
  return hero !== undefined && heroJob(content, hero) !== undefined ? hero : null;
}

/**
 * The species a spawn makes: its `species`, or undefined for a person; null for one the content refuses (a
 * species beside a profession, a stage, a sex or a hero, one the content lacks or of another tribe, and a
 * person of a monster tribe without one).
 */
function spawnedSpecies(content: ContentSet, spec: SettlerSpec): number | undefined | null {
  if (spec.species === undefined) return isMonsterTribe(content, spec.tribe) ? null : undefined;
  if (contentIndex(content).species.get(spec.species)?.tribe !== spec.tribe) return null;
  const person =
    spec.jobType !== undefined || spec.stage !== undefined || spec.female === true || spec.hero !== undefined;
  return person ? null : spec.species;
}

/**
 * Assemble a settler entity from a {@link SettlerSpec}, or return null for an unknown job id, an animal
 * tribe, a soldier class job, the job a stage or a sex folds a profession into, the job a hero is played
 * as, a hero the spawn may not make, or a species it may not make ({@link spawnedSpecies}).
 * Shared by the `spawnSettler` command handler and the sanctioned pre-tick-0 scene helpers; it emits no
 * event, because the birth event belongs to the runtime seam only.
 *
 * Stamp set and order are hash-significant. It draws four values from `rng` to seed the starting needs
 * ({@link rollInitialNeed}) in the order hunger, fatigue, piety, enjoyment, which is part of the
 * deterministic RNG stream.
 */
export function createSettler(
  world: World,
  content: ContentSet,
  rng: Rng,
  spec: SettlerSpec,
  names: PersonalNames,
): Entity | null {
  // A person names his profession's job, or none with the idle sentinel; a monster its species alone.
  const jobType = spec.jobType;
  if (jobType === undefined ? spec.species === undefined : spec.species !== undefined) return null;
  if (jobType !== undefined && jobType !== IDLE_JOB_TYPE && !contentIndex(content).commandJobs.has(jobType))
    return null;
  // This path mints a person, so an animal tribe is bad input: creatures come from `spawnAnimalHerd`,
  // and a `Person` on one is the exact state the personhood invariant rejects.
  if (isAnimalTribe(content, spec.tribe)) return null;
  // A soldier class is no trade: a soldier is made as the soldier with the weapon in his hands.
  if (jobType !== undefined && isArmedClassJob(content, jobType)) return null;
  // Nor is a stage or a sex: a woman or a child is made as the civilian with her stage and sex beside it.
  if (jobType !== undefined && stagedPersonOf(content, jobType) !== undefined) return null;
  // Nor a hero's own job: a hero is made as the hero profession with his hero beside it.
  const heroPerson = jobType === undefined ? undefined : heroPersonOf(content, jobType);
  if (heroPerson !== undefined && heroPerson.profession !== jobType) return null;
  const hero = spawnedHero(content, spec);
  if (hero === null) return null;
  const species = spawnedSpecies(content, spec);
  if (species === null) return null;
  const female = spec.female === true;
  // A hero keeps his people and a monster its kind, so neither is ever of his seat's.
  const membership = hero === undefined && species === undefined ? spec.membership : undefined;

  const e = world.create();
  world.add(e, Position, positionOfNode(spec.x, spec.y));
  addPerson(
    world,
    e,
    {
      tribe: spec.tribe,
      jobType: jobType === undefined || jobType === IDLE_JOB_TYPE ? null : jobType,
      ...(membership === undefined ? {} : { membership }),
      hunger: rollInitialNeed(rng),
      fatigue: rollInitialNeed(rng),
      piety: rollInitialNeed(rng),
      enjoyment: rollInitialNeed(rng),
    },
    {
      // The map hashes in sorted-key order, so a spawned veteran's starting XP is order-independent.
      experience: new Map<number, number>(spec.experience ?? []),
    },
  );
  if (hero !== undefined) world.add(e, Hero, { hero });
  if (species !== undefined) world.add(e, Monster, { species });
  // A heroine's sex is her hero's; anyone else's is the spawn's.
  if (female || (hero !== undefined && isHeroine(content, hero))) {
    world.add(e, Female, { female: true });
  }
  names.assign(world, e, spec.tribe, world.has(e, Female) ? 'female' : 'male');
  // A settler spawned at a stage before grown (an authored map's `sethuman` children) starts its age at 0
  // like a born baby, whatever its stage; `Age` is what makes the GrowthSystem mature it.
  if (spec.stage !== undefined) {
    world.add(e, Age, { ticks: 0, asOf: null, stage: spec.stage });
  }
  // An explicit positive `hitpoints` wins over the person's pool; the owner's hitpoint rule sizes either.
  const stock =
    spec.hitpoints !== undefined && spec.hitpoints > 0 ? spec.hitpoints : unitHitpoints(content, species);
  const hitpoints = ruledUnitPool(world, spec.owner, stock);
  world.add(e, Health, { hitpoints, max: hitpoints });
  const index = contentIndex(content);
  // A hero's gear is his hero's: the rows of the job he is played as.
  const heroPlayed = hero === undefined ? undefined : heroJob(content, hero);
  const fixedHeroArmor = heroPlayed === undefined ? undefined : index.jobs.get(heroPlayed)?.fixedArmorType;
  const armorClass = fixedHeroArmor ?? spec.armorClass;
  if (armorClass !== undefined && armorClass > 0) {
    world.add(e, Armor, { armorClass });
  }
  if (spec.weaponTypeId !== undefined && spec.weaponTypeId > 0) {
    setWornWeapon(world, e, spec.weaponTypeId);
  }
  // A hero's weapon, armor and shoes are part of the authored class, not player-controlled inventory.
  // Resolve the weapon from the same (tribe, job) record combat uses and the armor good from the fixed
  // armor type, so map placement, mission `sethuman` and admin spawning all produce the same loadout.
  const fixedHeroWeapon =
    heroPlayed === undefined
      ? undefined
      : index.weaponsByTribeAndJob.get(spec.tribe)?.get(heroPlayed)?.goodType;
  const fixedHeroArmorGood =
    fixedHeroArmor === undefined ? undefined : index.armor.get(fixedHeroArmor)?.goodType;
  const isHero = hero !== undefined;
  const heroShoes = isHero ? index.goodTypeBySlug.get(HERO_SHOES_GOOD) : undefined;
  // The bag is the one part of a hero's gear a spawn may fill, with the goods a hero may carry.
  const heroBag = isHero ? (spec.equipment?.misc ?? []).filter((slot) => heroCarries(content, slot)) : [];
  if (
    isHero &&
    (fixedHeroWeapon !== undefined ||
      fixedHeroArmorGood !== undefined ||
      heroShoes !== undefined ||
      heroBag.length > 0)
  ) {
    world.add(
      e,
      Equipment,
      equipmentFromCommand({
        ...(fixedHeroWeapon !== undefined ? { weapon: { goodType: fixedHeroWeapon } } : {}),
        ...(fixedHeroArmorGood !== undefined ? { armor: { goodType: fixedHeroArmorGood } } : {}),
        ...(heroShoes !== undefined ? { boots: { goodType: heroShoes } } : {}),
        ...(heroBag.length > 0 ? { misc: heroBag } : {}),
      }),
    );
  } else if (mayChangeEquipment(world, e)) {
    // A woman and a child wear nothing, so a payload's equipment for them is dropped.
    const equipment = fittingEquipment(content, spec.equipment);
    if (equipment !== undefined) world.add(e, Equipment, equipmentFromCommand(equipment));
  }
  if (spec.moveSpeed !== undefined && spec.moveSpeed > 0) {
    world.add(e, MoveSpeed, { perTick: fx.div(ONE, fx.fromInt(spec.moveSpeed)) });
  }
  stampOwner(world, e, spec.owner);
  stampMissionId(world, e, spec.missionId);
  stampMissionBehaviour(world, e, (spec.behaviourFlags ?? 0) | (isHero ? HERO_BEHAVIOUR : 0));
  if (spec.nameStringId !== undefined) nameHuman(world, e, spec.nameStringId);
  if (spec.paletteRecipes !== undefined && spec.paletteRecipes.length > 0) {
    world.add(e, ScriptedLook, { recipes: [...spec.paletteRecipes] });
  }
  if (spec.scalePct !== undefined) setVisualScale(world, e, spec.scalePct);
  // The default stance is owned-only, so an unowned or golden settler carries no Stance at all.
  if (world.has(e, Owner)) stampDefaultStance(world, content, e, world.get(e, Settler).jobType);
  return e;
}

/**
 * The `spawnSettler` command handler: create the settler and announce `settlerBorn` for render and audio.
 * An unknown job id yields no entity and no event, and is still logged so replay stays faithful.
 */
export function spawnSettler(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'spawnSettler' }>,
): Entity | null {
  const e = createSettler(world, ctx.content, ctx.rng, command, ctx.names);
  if (e === null) return null;
  // A commanded spawn takes its (x,y) on trust and authored maps routinely name a cell inside a house body,
  // so the eviction must run before anything reads the position, including the work flag planted below.
  evictSettlerFromBlockedSpawn(world, ctx, e);
  anchorAtFeet(world, ctx, e);
  // Before the flag: a settler its map posts to a workplace is not a flag gatherer, and planting one first
  // would only destroy it again.
  attachAuthoredBuildings(world, ctx, e, command);
  // An unposted gatherer or fisher is bound to a work flag planted at its feet the moment it is born.
  // Building-employed collectors instead bank their harvest into the building they are posted to.
  // By the job of the person's stage and sex: a woman's is no gatherer's.
  const job = personJobOf(world, ctx.content, e) ?? command.jobType ?? IDLE_JOB_TYPE;
  syncWorkFlagToJob(world, ctx, e, job);
  stampGatherGood(world, ctx, e, command, job);
  // After the flag: the attach order sets a carried load down and gives the workplace up, so a crewman
  // spawns exactly as a settler ordered aboard from a post would.
  attachAuthoredVehicle(world, ctx, e, command);
  ctx.events.emit({ kind: 'settlerBorn', entity: e });
  return e;
}

/**
 * Hold a freshly spawned flag gatherer to its authored `gatherGood` (a decoded map's `setproducedgood`)
 * through its production counters, so an imported wood collector does not start on the gather-everything
 * default. Bad input leaves that default: no pick, a trade with no flag, or a good the trade cannot harvest.
 *
 * Approximation: only a flag-harvestable pick on an unposted settler lands. A settler its map also posts
 * to a workplace has no flag left to narrow by the time this runs, and a workshop product, a farm-bound
 * farmer's crop and a `hunter` → `prey` never had one.
 */
function stampGatherGood(
  world: World,
  ctx: SystemContext,
  e: Entity,
  command: Extract<Command, { kind: 'spawnSettler' }>,
  job: number,
): void {
  const goodType = command.gatherGood;
  if (goodType === undefined) return;
  if (!world.has(e, WorkFlag) || !jobCanHarvestGood(ctx, job, goodType)) return;
  holdToGatherGood(world, ctx, e, job, goodType);
}

function heroCarries(content: ContentSet, slot: SettlerEquipmentSlot | null): slot is SettlerEquipmentSlot {
  return slot !== null && heroMayCarry(content, slot.goodType);
}

/** One command equipment slot → the component's {@link EquipmentSlot} (or null for an empty slot). The raw
 *  `degreeOfUsePct` (0..100) becomes the `Fixed` fraction `degreeOfUse`. */
function toEquipmentSlot(input: SettlerEquipmentSlot | null | undefined): EquipmentSlot | null {
  if (input === null || input === undefined) return null;
  const pct = Math.max(0, Math.min(100, Math.trunc(input.degreeOfUsePct ?? 0)));
  return { goodType: input.goodType, degreeOfUse: fx.div(fx.fromInt(pct), fx.fromInt(100)) };
}

/** The slots that hold one good each. */
const SINGLE_SLOTS = ['boots', 'tool', 'weapon', 'armor'] as const satisfies readonly EquipCategory[];

/**
 * The payload's equipment without a good that does not fill the slot it names, such as a good of no
 * equip class or armour in the boots: the map checks it, but the spawn does not trust the payload.
 */
function fittingEquipment(
  content: ContentSet,
  equipment: SettlerEquipment | null | undefined,
): SettlerEquipment | undefined {
  // A command is the replay wire format, where an explicit `null` also means "no equipment".
  if (equipment === null || equipment === undefined) return undefined;
  const goods = contentIndex(content).goods;
  const fits = (slot: SettlerEquipmentSlot | null | undefined, category: EquipCategory) =>
    slot === null || slot === undefined || goods.get(slot.goodType)?.equip?.category === category;
  const fitting: { -readonly [Slot in keyof SettlerEquipment]: SettlerEquipment[Slot] } = {};
  for (const category of SINGLE_SLOTS) {
    const slot = equipment[category];
    if (slot !== undefined && fits(slot, category)) fitting[category] = slot;
  }
  if (equipment.misc !== undefined)
    fitting.misc = equipment.misc.map((slot) => (fits(slot, 'misc') ? slot : null));
  return fitting;
}

/** Build the {@link Equipment} component value from a command payload - the `misc` list is normalised to
 *  the fixed {@link MISC_EQUIP_SLOTS} length (excess dropped, short padded with empty slots). */
function equipmentFromCommand(equipment: SettlerEquipment): {
  boots: EquipmentSlot | null;
  tool: EquipmentSlot | null;
  weapon: EquipmentSlot | null;
  armor: EquipmentSlot | null;
  misc: ReadonlyArray<EquipmentSlot | null>;
} {
  const misc: (EquipmentSlot | null)[] = [];
  for (let i = 0; i < MISC_EQUIP_SLOTS; i++) misc.push(toEquipmentSlot(equipment.misc?.[i]));
  return {
    boots: toEquipmentSlot(equipment.boots),
    tool: toEquipmentSlot(equipment.tool),
    weapon: toEquipmentSlot(equipment.weapon),
    armor: toEquipmentSlot(equipment.armor),
    misc,
  };
}
