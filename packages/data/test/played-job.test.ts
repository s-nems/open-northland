import { describe, expect, it } from 'vitest';
import {
  foldsHero,
  heroJob,
  heroPersonOf,
  isHeroine,
  type PlayedJobRows,
  personJobOfView,
  playedJob,
  postPlayedJob,
  speciesJob,
  withPlayedPosts,
} from '../src/index.js';

const VIKING = 1;
const WERESNAKE = 5;
const CIVILIAN = 6;
const GIRL = 3;
const WOMAN = 5;
const FARMER = 18;
const SOLDIER = 31;
const SPEAR_CLASS = 32;
const HERO = 42;
const XENA = 47;
const XENA_HERO = 5;
const UNARMED_HERO = 1;
const UNKNOWN_HERO = 9;
const LION = 2;
const SPEAR_ROW = 4;
const FIST_ROW = 1;
const SPEAR_GOOD = 37;
/** A good no weapon row of the tribe names. */
const STONE_GOOD = 4;

const ROWS: PlayedJobRows = {
  jobs: [
    { typeId: GIRL, plays: { profession: CIVILIAN, stage: 'child', female: true } },
    { typeId: WOMAN, plays: { profession: CIVILIAN, female: true } },
    { typeId: CIVILIAN, plays: { profession: CIVILIAN } },
    { typeId: FARMER, plays: { profession: FARMER } },
    { typeId: SOLDIER, plays: { profession: SOLDIER } },
    { typeId: SPEAR_CLASS, plays: { profession: SOLDIER, armed: true } },
    { typeId: HERO, plays: { profession: HERO, hero: UNARMED_HERO } },
    { typeId: XENA, plays: { profession: HERO, hero: XENA_HERO } },
  ],
  heroes: [
    { typeId: UNARMED_HERO, playedJob: HERO },
    { typeId: XENA_HERO, playedJob: XENA, female: true },
  ],
  species: [{ typeId: LION, playedJob: SPEAR_CLASS }],
  weapons: [
    { tribeType: VIKING, typeId: FIST_ROW, jobType: SOLDIER },
    { tribeType: VIKING, typeId: SPEAR_ROW, jobType: SPEAR_CLASS, goodType: SPEAR_GOOD },
  ],
};

describe('the played job', () => {
  it('folds a civilian by stage and sex, and leaves a woman with a trade her trade', () => {
    expect(playedJob(ROWS, { tribe: VIKING, jobType: CIVILIAN, stage: 'child', female: true })).toBe(GIRL);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: CIVILIAN, female: true })).toBe(WOMAN);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: CIVILIAN })).toBe(CIVILIAN);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: FARMER, female: true })).toBe(FARMER);
  });

  it('plays a soldier as the class the good in his weapon slot arms, and as the soldier without one', () => {
    expect(playedJob(ROWS, { tribe: VIKING, jobType: SOLDIER, weaponGood: SPEAR_GOOD })).toBe(SPEAR_CLASS);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: SOLDIER, weaponGood: STONE_GOOD })).toBe(SOLDIER);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: SOLDIER })).toBe(SOLDIER);
    // A class belongs to the soldier: a farmer holding the spear is still played as a farmer.
    expect(playedJob(ROWS, { tribe: VIKING, jobType: FARMER, weaponGood: SPEAR_GOOD })).toBe(FARMER);
  });

  it('plays a hero and a species as their own rows say, and a person without a profession as none', () => {
    expect(playedJob(ROWS, { tribe: VIKING, jobType: HERO, hero: XENA_HERO, female: true })).toBe(XENA);
    expect(playedJob(ROWS, { tribe: WERESNAKE, jobType: null, species: LION })).toBe(SPEAR_CLASS);
    expect(playedJob(ROWS, { tribe: VIKING, jobType: null })).toBeNull();
  });

  it("holds a hero's job as the one his hero is played as, the hero profession's own the hero it plays", () => {
    expect(personJobOfView(ROWS, { jobType: HERO, hero: XENA_HERO })).toBe(XENA);
    expect(personJobOfView(ROWS, { jobType: HERO, hero: UNARMED_HERO })).toBe(HERO);
    expect(personJobOfView(ROWS, { jobType: HERO, hero: UNKNOWN_HERO })).toBe(HERO);
    // A hero beside another profession folds nothing; a stage and a sex still fold the civilian.
    expect(personJobOfView(ROWS, { jobType: FARMER, hero: XENA_HERO })).toBe(FARMER);
    expect(personJobOfView(ROWS, { jobType: CIVILIAN, stage: 'child', female: true })).toBe(GIRL);
    expect([foldsHero(ROWS, HERO), foldsHero(ROWS, XENA), foldsHero(ROWS, CIVILIAN)]).toEqual([
      true,
      false,
      false,
    ]);
    expect([heroJob(ROWS, XENA_HERO), heroJob(ROWS, UNKNOWN_HERO)]).toEqual([XENA, undefined]);
    expect(heroPersonOf(ROWS, XENA)).toEqual({ profession: HERO, hero: XENA_HERO });
    expect(heroPersonOf(ROWS, HERO)).toEqual({ profession: HERO, hero: UNARMED_HERO });
    expect(heroPersonOf(ROWS, SOLDIER)).toBeUndefined();
    expect([isHeroine(ROWS, XENA_HERO), isHeroine(ROWS, UNARMED_HERO)]).toEqual([true, false]);
  });

  it("holds a monster's job as the one its species is played as, none without a known species", () => {
    expect(personJobOfView(ROWS, { jobType: null, species: LION })).toBe(SPEAR_CLASS);
    expect(personJobOfView(ROWS, { jobType: null, species: LION + 1 })).toBeNull();
    expect(personJobOfView(ROWS, { jobType: null })).toBeNull();
    expect([speciesJob(ROWS, LION), speciesJob(ROWS, LION + 1)]).toEqual([SPEAR_CLASS, undefined]);
  });

  it("names a soldier's post as the class its weapon good plays, any other post as its profession", () => {
    const rows: PlayedJobRows = {
      ...ROWS,
      weapons: [{ tribeType: VIKING, typeId: SPEAR_ROW, jobType: SPEAR_CLASS, goodType: SPEAR_GOOD }],
    };
    const tower = {
      workers: [
        { jobType: SOLDIER, count: 3, weaponGood: SPEAR_GOOD },
        { jobType: FARMER, count: 1 },
      ],
    };
    expect(postPlayedJob(rows, { jobType: SOLDIER, weaponGood: SPEAR_GOOD })).toBe(SPEAR_CLASS);
    expect(withPlayedPosts(rows, tower).workers).toEqual([
      { jobType: SPEAR_CLASS, count: 3 },
      { jobType: FARMER, count: 1 },
    ]);
  });
});
