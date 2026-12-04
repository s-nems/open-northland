import { describe, expect, it } from 'vitest';
import { World } from '../../../../src/ecs/world.js';
import {
  BABY_FEMALE,
  CHILD_MALE,
  CIVILIST_JOB,
  WOMAN_JOB,
} from '../../../../src/systems/lifecycle/ageclass.js';
import { hasNoTrade, stageOf } from '../../../../src/systems/readviews/index.js';
import { personOf } from './support.js';

const SMITH = 13;

describe('settler stage', () => {
  it('reads a baby and a child off the stage jobs, every other settler as grown', () => {
    const world = new World();
    const people = [BABY_FEMALE, CHILD_MALE, WOMAN_JOB, CIVILIST_JOB].map((job) => personOf(world, job));
    expect(people.map((e) => stageOf(world, e))).toEqual(['baby', 'child', undefined, undefined]);
  });

  it('counts the civilian and the jobless as trade-less, never a woman or a trade', () => {
    const world = new World();
    const people = [CIVILIST_JOB, null, WOMAN_JOB, SMITH].map((job) => personOf(world, job));
    expect(people.map((e) => hasNoTrade(world, e))).toEqual([true, true, false, false]);
  });
});
