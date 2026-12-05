import { type ContentSet, heroPersonOf, type PersonStage } from '@open-northland/data';
import {
  addPerson,
  addWildlife,
  Hero,
  type NeedLevels,
  Position,
  type SettlerInitialState,
  SettlerNeeds as SettlerNeedsComponent,
  SettlerProgress,
  setSettlerJob,
} from '../../src/components/index.js';
import { ZERO } from '../../src/core/fixed.js';
import type { Entity, World } from '../../src/ecs/world.js';
import type { Fixed, Simulation } from '../../src/index.js';
import { isAnimalTribe, mutNeeds, needLevels } from '../../src/systems/index.js';
import { fixtureTick } from './context.js';

/** Tribe 1 in the synthetic fixtures - the default settler tribe. */
const VIKING = 1;

/** Per-need overrides; any need left out defaults to `ZERO` (a freshly-spawned, contented settler). */
export interface SettlerNeeds {
  readonly hunger?: Fixed;
  readonly fatigue?: Fixed;
  readonly piety?: Fixed;
  readonly enjoyment?: Fixed;
}

export interface SettlerSpec {
  /** Trade the settler works; `null` for an unassigned settler. */
  readonly jobType: number | null;
  /** Owning tribe; defaults to {@link VIKING}. */
  readonly tribe?: number;
  /** Need levels; each omitted need is `ZERO`. */
  readonly needs?: SettlerNeeds;
  /** Where to place it. Omit to build a Position-less settler (e.g. XP-only progression tests). */
  readonly position?: { readonly x: Fixed; readonly y: Fixed };
}

/**
 * The one Settler factory the direct-fixture tests share: an entity carrying a `Settler` component
 * (needs default to `ZERO`, `experience` empty) and, when a position is given, a `Position`. Folder
 * wrappers layer their extras (Health, Owner, preset needs/job) on top of the entity this returns.
 *
 * Personhood follows the tribe ({@link addSettlerOfTribe}), so a fixture asking for a bear gets a
 * creature and one asking for a viking gets a person, exactly as the two spawn paths do.
 */
export function settlerAt(sim: Simulation, spec: SettlerSpec): Entity {
  const e = sim.world.create();
  if (spec.position !== undefined) {
    sim.world.add(e, Position, { x: spec.position.x, y: spec.position.y });
  }
  addSettlerOfTribe(sim, e, {
    tribe: spec.tribe ?? VIKING,
    jobType: spec.jobType,
    hunger: spec.needs?.hunger ?? ZERO,
    fatigue: spec.needs?.fatigue ?? ZERO,
    piety: spec.needs?.piety ?? ZERO,
    enjoyment: spec.needs?.enjoyment ?? ZERO,
  });
  return e;
}

/**
 * Add a `Settler` whose personhood follows its tribe: `addWildlife` for a tribe with an `[animaltype]`
 * record, `addPerson` otherwise - the fixture stand-in for choosing a spawn path. A fixture that always
 * means a person should call `addPerson` directly.
 *
 * Wildlife takes only its tribe, so a bear asked for in a trade throws rather than silently dropping
 * the rest of `state`: no spawn path produces that shape.
 */
export function addSettlerOfTribe(
  sim: { world: World; content: ContentSet },
  e: Entity,
  state: SettlerInitialState,
): void {
  if (!isAnimalTribe(sim.content, state.tribe)) {
    addPerson(sim.world, e, state);
    return;
  }
  if (state.jobType !== null) {
    throw new Error(`fixture: tribe ${state.tribe} is wildlife, which holds no trade (got ${state.jobType})`);
  }
  addWildlife(sim.world, e, state.tribe);
}

/** `e`'s four bars as they stand at the fixture's current tick. */
export function needsOf(sim: Simulation, e: Entity): NeedLevels {
  return needLevels(sim.world.get(e, SettlerNeedsComponent), fixtureTick(sim));
}

/** Overwrite some of `e`'s bars as they stand at the fixture's current tick. */
export function setNeeds(sim: Simulation, e: Entity, levels: SettlerNeeds): void {
  Object.assign(mutNeeds(sim.world, e, fixtureTick(sim)), levels);
}

/** Record that `e` held `jobType` before, as a trade change leaves it learned: a former soldier may
 *  take the soldier trades again without a barracks term. */
export function heldTrade(world: World, e: Entity, jobType: number): void {
  const progress = world.mut(e, SettlerProgress);
  progress.learned ??= { job: [], good: [] };
  progress.learned.job.push(jobType);
}

/** A person a spawn makes, named as the sim stores him: his profession's job, and beside it his stage of
 *  life, her sex or the hero he is. */
export interface PersonFields {
  readonly jobType: number;
  readonly stage?: PersonStage;
  readonly female?: true;
  readonly hero?: number;
}

/** Who a fixture spawns: a grown man by his profession's job, or a person named whole. */
export type SpawnedPerson = number | PersonFields;

/** The `spawnSettler` person fields of `who`. */
export function personFields(who: SpawnedPerson): PersonFields {
  return typeof who === 'number' ? { jobType: who } : who;
}

/** The fixtures' civilian profession (`civilian`), whose stages and sexes the person lanes fold. */
const CIVILIAN = 6;
/** The civilians the fixtures spawn besides a grown man. */
export const WOMAN_FIELDS: PersonFields = { jobType: CIVILIAN, female: true };
export const BABY_BOY_FIELDS: PersonFields = { jobType: CIVILIAN, stage: 'baby' };
export const BABY_GIRL_FIELDS: PersonFields = { jobType: CIVILIAN, stage: 'baby', female: true };

/** Make `e`, a person of the hero profession, the hero the content plays as `jobType`, as a spawn of that
 *  hero stamps him: the profession stored and his {@link Hero} beside it. */
export function makeHeroOf(world: World, content: ContentSet, e: Entity, jobType: number): void {
  const hero = heroPersonOf(content, jobType);
  if (hero === undefined) throw new Error(`fixture: job ${jobType} plays no hero`);
  setSettlerJob(world, e, hero.profession);
  world.add(e, Hero, { hero: hero.hero });
}
