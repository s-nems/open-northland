import type { PersonStage } from '@open-northland/data';
import { Settler } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { BABY_FEMALE, BABY_MALE, CHILD_FEMALE, CHILD_MALE, CIVILIST_JOB } from '../../lifecycle/ageclass.js';

/** The stage of life `e` stands at before it is grown, or undefined for a grown settler. A settler's job
 *  holds its stage: the baby and child jobs of `logicdefines.inc`. */
export function stageOf(world: World, e: Entity): PersonStage | undefined {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  if (jobType === BABY_FEMALE || jobType === BABY_MALE) return 'baby';
  if (jobType === CHILD_FEMALE || jobType === CHILD_MALE) return 'child';
  return undefined;
}

/** A grown man's trade-less shape: the civilian, or no job at all. Never a woman, whose job is her own. */
export function hasNoTrade(world: World, e: Entity): boolean {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  return jobType === CIVILIST_JOB || jobType === null;
}
