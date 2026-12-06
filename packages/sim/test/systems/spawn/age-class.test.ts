import { type ContentSet, IR_VERSION, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Age, Female, Hero, Settler } from '../../../src/components/index.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import { Rng } from '../../../src/core/rng.js';
import { World } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { ADULT_AGE_TICKS, CIVILIST_JOB, stageOf } from '../../../src/systems/index.js';
import { createSettler } from '../../../src/systems/spawn/index.js';
import { withLooks } from '../../fixtures/content/looks.js';

/**
 * A settler spawned at a stage before grown - an authored map's `sethuman` children - is the civilian
 * with an `Age` at its stage's starting tick, exactly like a born baby: `Age` is what makes the renderer
 * draw the young body and the GrowthSystem mature it. A woman's and a child's own jobs are no profession.
 */

const VIKING = 1;
const CHILD_FEMALE_JOB = 3;
const FARMER = 18;
const SOLDIER = 31;
/** The spawn's job of a person of no profession. */
const IDLE = 0;
const HERO_JOB = 42;
const HEROINE_JOB = 47;
/** The heroine's number in the heroes lane. */
const XENA = 5;

/** The civilian with a girl's job beside it, as the pack folds them, and a heroine. */
function personContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' },
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [
        { typeId: 0, id: 'idle' },
        {
          typeId: CHILD_FEMALE_JOB,
          id: 'child_female',
          plays: { profession: CIVILIST_JOB, stage: 'child', female: true },
        },
        { typeId: CIVILIST_JOB, id: 'civilian', plays: { profession: CIVILIST_JOB } },
        { typeId: FARMER, id: 'farmer' },
        { typeId: SOLDIER, id: 'soldier_unarmed' },
        { typeId: HERO_JOB, id: 'hero_unarmed', plays: { profession: HERO_JOB, hero: 1 } },
        { typeId: HEROINE_JOB, id: 'heroine_bow_xena', plays: { profession: HERO_JOB, hero: XENA } },
      ],
      heroes: [
        { typeId: 1, id: 'unarmed', playedJob: HERO_JOB },
        { typeId: XENA, id: 'xena', playedJob: HEROINE_JOB, female: true },
      ],
      buildings: [],
    }),
  );
}

const spec = (
  jobType: number,
  person: { stage?: 'baby' | 'child'; female?: boolean; hero?: number } = {},
) => ({
  jobType,
  x: 0,
  y: 0,
  tribe: VIKING,
  ...person,
});

describe('createSettler stamps a stage and a sex as state', () => {
  it('a baby and a child both spawn at age 0 at their stage', () => {
    const world = new World();
    const content = personContent();
    const names = new PersonalNames(1, []);
    const baby = createSettler(world, content, new Rng(1), spec(CIVILIST_JOB, { stage: 'baby' }), names);
    const child = createSettler(
      world,
      content,
      new Rng(1),
      spec(CIVILIST_JOB, { stage: 'child', female: true }),
      names,
    );
    if (baby === null || child === null) throw new Error('spawn failed');
    expect(world.get(baby, Age)).toEqual({ ticks: 0, asOf: null, stage: 'baby' });
    expect(world.has(baby, Female)).toBe(false);
    // Original behavior: a placed child's age starts at 0 too, so it lives the whole span to adulthood.
    expect(world.get(child, Age)).toEqual({ ticks: 0, asOf: null, stage: 'child' });
    expect(world.has(child, Female)).toBe(true);
    expect(world.get(child, Settler).jobType).toBe(CIVILIST_JOB);
  });

  it('refuses the job a stage and a sex fold into: a girl is the civilian at her stage', () => {
    const world = new World();
    expect(
      createSettler(world, personContent(), new Rng(1), spec(CHILD_FEMALE_JOB), new PersonalNames(1, [])),
    ).toBeNull();
  });

  it('refuses a stage or a sex beside a profession that does not fold them', () => {
    const world = new World();
    const make = (jobType: number, person: { stage?: 'baby' | 'child'; female?: boolean; hero?: number }) =>
      createSettler(world, personContent(), new Rng(1), spec(jobType, person), new PersonalNames(1, []));
    expect(make(SOLDIER, { stage: 'baby' })).toBeNull();
    expect(make(FARMER, { female: true })).toBeNull();
    // The idle sentinel makes a man of no profession, never a woman or a child.
    expect(make(IDLE, { female: true })).toBeNull();
    expect(make(IDLE, { stage: 'child' })).toBeNull();
    // A heroine's sex is her hero's, so no hero takes one from the spawn.
    expect(make(HERO_JOB, { female: true })).toBeNull();
    expect(make(HERO_JOB, { hero: XENA, female: true })).toBeNull();
    expect(make(HERO_JOB, { hero: XENA, stage: 'child' })).toBeNull();
    expect(world.entityCount).toBe(0);
  });

  it('stamps the female marker on the heroine so her voice and hit reactions use the female pools', () => {
    const world = new World();
    const heroine = createSettler(
      world,
      personContent(),
      new Rng(1),
      spec(HERO_JOB, { hero: XENA }),
      new PersonalNames(1, []),
    );
    if (heroine === null) throw new Error('spawn failed');
    expect(world.get(heroine, Hero)).toEqual({ hero: XENA });
    expect(world.has(heroine, Female)).toBe(true);
    expect(world.has(heroine, Age)).toBe(false);
  });

  it("refuses a hero's own job, a hero beside another profession and a hero the content lacks", () => {
    const world = new World();
    const make = (jobType: number, hero?: number) =>
      createSettler(
        world,
        personContent(),
        new Rng(1),
        spec(jobType, hero === undefined ? {} : { hero }),
        new PersonalNames(1, []),
      );
    const UNKNOWN_HERO = 9;
    expect(make(HEROINE_JOB)).toBeNull();
    expect(make(CIVILIST_JOB, XENA)).toBeNull();
    expect(make(HERO_JOB, UNKNOWN_HERO)).toBeNull();
    // The hero profession alone is the hero its own job is played as.
    const unarmed = make(HERO_JOB);
    if (unarmed === null) throw new Error('spawn failed');
    expect(world.get(unarmed, Hero)).toEqual({ hero: 1 });
    expect(world.has(unarmed, Female)).toBe(false);
  });

  it('a map-spawned girl stays a child until her age reaches adulthood, then is a grown woman', () => {
    const content = personContent();
    const sim = new Simulation({ seed: 1, content });
    const girl = createSettler(
      sim.world,
      content,
      new Rng(1),
      spec(CIVILIST_JOB, { stage: 'child', female: true }),
      new PersonalNames(1, []),
    );
    if (girl === null) throw new Error('spawn failed');

    sim.run(ADULT_AGE_TICKS - 1); // one short of adulthood: still a child, never demoted to a baby
    expect(stageOf(sim.world, girl)).toBe('child');

    sim.run(1); // crosses ADULT_AGE_TICKS of lifetime: grown up
    expect(sim.world.has(girl, Age)).toBe(false);
    expect(sim.world.has(girl, Female)).toBe(true);
    expect(sim.world.get(girl, Settler).jobType).toBe(CIVILIST_JOB);
  });
});
