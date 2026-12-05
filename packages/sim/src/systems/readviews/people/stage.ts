import { type ContentSet, foldsPerson, type PersonStage, personJob } from '@open-northland/data';
import { Age, Female, Settler, type SettlerView } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { CIVILIST_JOB } from '../../lifecycle/ageclass.js';

/** The stage of life `e` stands at before it is grown, or undefined for a grown settler. */
export function stageOf(world: World, e: Entity): PersonStage | undefined {
  return world.tryGet(e, Age)?.stage;
}

/** A grown man's trade-less shape: the civilian, or no job at all. Never a woman or a child, who hold the
 *  civilian's profession too. */
export function hasNoTrade(world: World, e: Entity): boolean {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  if (jobType === null) return true;
  return jobType === CIVILIST_JOB && !world.has(e, Female) && !world.has(e, Age);
}

/**
 * The job `e`'s profession is at its stage and sex: the civilian's own job for a woman, a girl, a boy or
 * a baby (`personJob`), else the profession itself, a soldier's without the class his weapon plays him
 * as. What a rule keyed by the job a person holds reads (its allowed atomics, its needs, the vehicles it
 * may board), where the job it is drawn as is `playedJobOf`. Null for a settler without a job.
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
  if (job === null || !foldsPerson(content, job)) return job;
  return personJob(content, job, world.tryGet(e, Age)?.stage, world.has(e, Female));
}
