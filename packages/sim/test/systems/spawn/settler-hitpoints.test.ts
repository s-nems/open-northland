import {
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
  parseContentSet,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Health, VisualScale } from '../../../src/components/index.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import { Rng } from '../../../src/core/rng.js';
import { World } from '../../../src/ecs/world.js';
import { CHILD_FEMALE } from '../../../src/systems/index.js';
import { createSettler, HUMAN_HITPOINTS } from '../../../src/systems/spawn/index.js';
import { testContent } from '../../fixtures/content.js';

/** Every person spawns on the original's 5000-point pool, child or adult, unless the command sets one. */

const VIKING = 1;
const ORDERED_POOL = 250;

const spec = (tribe: number, hitpoints?: number) => ({
  jobType: 0, // the idle sentinel - valid on any content
  x: 0,
  y: 0,
  tribe,
  ...(hitpoints !== undefined ? { hitpoints } : {}),
});

/** The shared fixture plus the age-class job row (the child stage is matched by SLUG) to spawn a child into. */
function contentWithChildStage() {
  const base = testContent();
  return parseContentSet({ ...base, jobs: [...base.jobs, { typeId: CHILD_FEMALE, id: 'child_female' }] });
}

describe('createSettler - spawn hitpoints', () => {
  it('gives an adult and a child the 5000-point pool', () => {
    const world = new World();
    const e = createSettler(
      world,
      contentWithChildStage(),
      new Rng(1),
      {
        ...spec(VIKING),
        jobType: CHILD_FEMALE,
      },
      new PersonalNames(1, []),
    );
    const adult = createSettler(world, testContent(), new Rng(1), spec(VIKING), new PersonalNames(1, []));
    if (e === null || adult === null) throw new Error('spawn failed');
    expect(world.get(e, Health)).toEqual({ hitpoints: HUMAN_HITPOINTS, max: HUMAN_HITPOINTS });
    expect(world.get(adult, Health)).toEqual({ hitpoints: HUMAN_HITPOINTS, max: HUMAN_HITPOINTS });
  });

  it('an explicit positive command pool wins', () => {
    const world = new World();
    const e = createSettler(
      world,
      testContent(),
      new Rng(1),
      spec(VIKING, ORDERED_POOL),
      new PersonalNames(1, []),
    );
    if (e === null) throw new Error('spawn failed');
    expect(world.get(e, Health)).toEqual({ hitpoints: ORDERED_POOL, max: ORDERED_POOL });
  });
});

describe('createSettler - drawn size', () => {
  it('draws a settler at a placed size within the bounds, else at full size', () => {
    const world = new World();
    const spawn = (scalePct: number) => {
      const e = createSettler(
        world,
        testContent(),
        new Rng(1),
        { ...spec(VIKING), scalePct },
        new PersonalNames(1, []),
      );
      if (e === null) throw new Error('spawn failed');
      return world.tryGet(e, VisualScale);
    };
    expect(spawn(PLACED_SCALE_MAX_PCT)).toEqual({ pct: PLACED_SCALE_MAX_PCT });
    expect(spawn(PLACED_SCALE_FULL_PCT)).toBeUndefined();
    expect(spawn(PLACED_SCALE_MIN_PCT - 1)).toBeUndefined();
  });
});
