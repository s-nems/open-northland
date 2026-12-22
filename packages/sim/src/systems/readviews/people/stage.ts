import type { ContentSet, PersonStage } from '@open-northland/data';
import { Age, Female, Monster, Settler } from '../../../components/index.js';
import { CIVILIST_JOB } from '../../../core/content-index/jobs.js';
import type { Entity, World } from '../../../ecs/world.js';
import { heldPersonJob } from './facts.js';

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
  return settler.jobType ?? heldPersonJob(world, content, e);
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
  return heldPersonJob(world, content, e);
}
