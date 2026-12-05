import {
  type ContentSet,
  foldsHero,
  foldsPerson,
  heroJob,
  type PersonStage,
  personJob,
  speciesJob,
} from '@open-northland/data';
import { Age, Female, Hero, Monster, Settler, type SettlerView } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { CIVILIST_JOB } from '../../lifecycle/ageclass.js';

/** The stage of life `e` stands at before it is grown, or undefined for a grown settler. */
export function stageOf(world: World, e: Entity): PersonStage | undefined {
  return world.tryGet(e, Age)?.stage;
}

/** A grown man's trade-less shape: the civilian, or no job at all. Never a woman or a child, who hold the
 *  civilian's profession too, nor a monster, who holds none. */
export function hasNoTrade(world: World, e: Entity): boolean {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  if (jobType === null) return !world.has(e, Monster);
  return jobType === CIVILIST_JOB && !world.has(e, Female) && !world.has(e, Age);
}

/**
 * The job the rows of `e`'s own trade key by, without its stage, sex or hero folded in: its profession, or
 * for a monster, which holds none, the job its species is played as. Null for a settler without either.
 */
export function heldJobOf(world: World, content: ContentSet, e: Entity): number | null {
  const settler = world.tryGet(e, Settler);
  if (settler === undefined) return null;
  return settler.jobType ?? personJobOfSettler(world, content, e, settler);
}

/**
 * The job `e`'s profession is at its stage and sex and as the hero it is: the civilian's own job for a
 * woman, a girl, a boy or a baby (`personJob`), a hero's the job his hero is played as, else the
 * profession itself, a soldier's without the class his weapon plays him as; a monster's the job its
 * species is played as. What a rule keyed by the job a person holds reads (its allowed atomics, its needs,
 * the vehicles it may board, its hero's gear), where the job it is drawn as is `playedJobOf`. Null for a
 * settler without a job or species.
 */
export function personJobOf(world: World, content: ContentSet, e: Entity): number | null {
  const settler = world.tryGet(e, Settler);
  return settler === undefined ? null : personJobOfSettler(world, content, e, settler);
}

/** {@link personJobOf} of `e`, whose {@link Settler} the caller already holds. */
export function personJobOfSettler(
  world: World,
  content: ContentSet,
  e: Entity,
  settler: SettlerView,
): number | null {
  const job = settler.jobType;
  if (job === null) {
    const species = world.tryGet(e, Monster)?.species;
    return species === undefined ? null : (speciesJob(content, species) ?? null);
  }
  if (foldsHero(content, job)) {
    const hero = world.tryGet(e, Hero)?.hero;
    return hero === undefined ? job : (heroJob(content, hero) ?? job);
  }
  if (!foldsPerson(content, job)) return job;
  return personJob(content, job, world.tryGet(e, Age)?.stage, world.has(e, Female));
}
