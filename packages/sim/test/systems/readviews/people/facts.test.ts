import { describe, expect, it } from 'vitest';
import { Settler, setSettlerJob } from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { isFighter, personJobOf } from '../../../../src/systems/readviews/index.js';
import { testContent } from '../../../fixtures/content.js';
import { personOf } from './support.js';

const CIVILIAN = 6;
const SOLDIER = 31;

describe('person facts', () => {
  it('answer anew after a write to a component they read', () => {
    const content = testContent();
    const world = new World();
    const settler = personOf(world, CIVILIAN);
    expect(isFighter(world, content, settler)).toBe(false);
    setSettlerJob(world, settler, SOLDIER);
    expect([isFighter(world, content, settler), personJobOf(world, content, settler)]).toEqual([
      true,
      SOLDIER,
    ]);
  });

  it('are reported stale by the cache verifier after a write the world did not log', () => {
    const content = testContent();
    const world = new World();
    const settler = personOf(world, CIVILIAN);
    isFighter(world, content, settler);
    (world.get(settler, Settler) as { jobType: number | null }).jobType = SOLDIER;
    expect(world.verifyCaches()).toEqual([
      `person facts of entity ${settler} are stale: a write the change feed missed`,
    ]);
  });
});
