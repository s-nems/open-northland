import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Age, Female, Hero, Settler } from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { CIVILIST_JOB } from '../../../../src/systems/lifecycle/ageclass.js';
import { hasNoTrade, personJobOf, playedJobOf, stageOf } from '../../../../src/systems/readviews/index.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../../fixtures/content.js';
import { personOf } from './support.js';

const SMITH = 13;
/** The jobs the civilian's stage and sex fold into, as the pack numbers them. */
const CHILD_FEMALE_JOB = 3;
const WOMAN_JOB = 5;

/** The civilian with a girl's and a woman's job beside it, and a trade no stage folds. */
function civilianContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [
        {
          typeId: CHILD_FEMALE_JOB,
          id: 'child_female',
          plays: { profession: CIVILIST_JOB, stage: 'child', female: true },
        },
        { typeId: WOMAN_JOB, id: 'woman', plays: { profession: CIVILIST_JOB, female: true } },
        { typeId: CIVILIST_JOB, id: 'civilian', plays: { profession: CIVILIST_JOB } },
        { typeId: SMITH, id: 'smith', plays: { profession: SMITH } },
      ],
      tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
    }),
  );
}

/** A civilian of the sex `female` says, at `stage` when one is given. */
function civilian(world: World, female: boolean, stage?: 'baby' | 'child') {
  const e = personOf(world, CIVILIST_JOB);
  if (female) world.add(e, Female, { female: true });
  if (stage !== undefined) world.add(e, Age, { ticks: 0, asOf: null, stage });
  return e;
}

describe('settler stage', () => {
  it('reads the stage off Age, every settler without one as grown', () => {
    const world = new World();
    const people = [civilian(world, true, 'baby'), civilian(world, false, 'child'), civilian(world, true)];
    expect(people.map((e) => stageOf(world, e))).toEqual(['baby', 'child', undefined]);
  });

  it('counts a grown man without a trade as trade-less, never a woman, a child or a trade', () => {
    const world = new World();
    const people = [
      civilian(world, false),
      personOf(world, null),
      civilian(world, true),
      civilian(world, false, 'child'),
      personOf(world, SMITH),
    ];
    expect(people.map((e) => hasNoTrade(world, e))).toEqual([true, true, false, false, false]);
  });

  it("folds a civilian's stage and sex into the job the content plays them as", () => {
    const content = civilianContent();
    const world = new World();
    const people = [
      civilian(world, true, 'child'),
      civilian(world, true),
      civilian(world, false),
      civilian(world, false, 'baby'),
      personOf(world, SMITH),
    ];
    // A stage and sex the content folds no job for play the profession itself.
    const folded = [CHILD_FEMALE_JOB, WOMAN_JOB, CIVILIST_JOB, CIVILIST_JOB, SMITH];
    expect(people.map((e) => personJobOf(world, content, e))).toEqual(folded);
    expect(people.map((e) => playedJobOf(world, content, e))).toEqual(folded);
  });
});

describe('a hero', () => {
  it('holds and is played as the job his hero is played as, the hero profession stored', () => {
    // The fixture's hero profession and Hatchie, the hero it plays as job 45.
    const HERO_PROFESSION = 42;
    const HATSCHI = 4;
    const HATSCHI_JOB = 45;
    const content = testContent();
    const world = new World();
    const hero = personOf(world, HERO_PROFESSION);
    world.add(hero, Hero, { hero: HATSCHI });
    expect(personJobOf(world, content, hero)).toBe(HATSCHI_JOB);
    expect(playedJobOf(world, content, hero)).toBe(HATSCHI_JOB);
    expect(world.get(hero, Settler).jobType).toBe(HERO_PROFESSION);
  });
});
