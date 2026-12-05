import type { PlayedJobRows } from '@open-northland/data';
import { components, fx, type SettlerNeedsView, Simulation, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import {
  customRulesIn,
  heldJobType,
  isMonster,
  personJobResolver,
  personJobType,
  playedJobType,
  type SnapshotEntity,
  settlerJobType,
  settlerNeedsOf,
} from '../../../src/game/snapshot/index.js';

const NEEDS_RATE_PCT = 150;
const AI_SEAT = 1;

describe('customRulesIn', () => {
  it('reads the standard game from a world that set no rule, and the rules a world set', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    sim.step();
    expect(customRulesIn(sim.snapshot())).toEqual(components.standardCustomRules());
    sim.enqueueSetup({ kind: 'setCustomRules', needsRatePct: NEEDS_RATE_PCT, aiSeats: [AI_SEAT] });
    sim.step();
    expect(customRulesIn(sim.snapshot())).toEqual({
      ...components.standardCustomRules(),
      needsRatePct: NEEDS_RATE_PCT,
      aiSeats: 1 << AI_SEAT,
    });
  });
});

describe('settlerNeedsOf', () => {
  it('derives a bar at the rate the sim stored with it', () => {
    const slowPct = 10;
    const readAt = 1000;
    const stored: SettlerNeedsView = {
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
      asOf: 0,
      drain: 'body',
      drainPct: slowPct,
    };
    const entity = { id: 1, components: { SettlerNeeds: stored } } as unknown as SnapshotEntity;
    const hunger = systems.needLevel(stored, 'hunger', readAt);
    expect(hunger).toBeLessThan(systems.needLevel({ ...stored, drainPct: undefined }, 'hunger', readAt));
    expect(settlerNeedsOf(entity, readAt)?.hunger).toBe(hunger);
  });
});

const VIKING = 1;
const HERO_PROFESSION = 42;
const SIGURD_JOB = 43;
const UNARMED_HERO = 1;
const SIGURD = 2;
const WERESNAKE_TRIBE = 5;
const SOLDIER_SPEAR = 32;
const WERESNAKE_LION = 4;

const ROWS: PlayedJobRows = {
  jobs: [
    { typeId: HERO_PROFESSION, plays: { profession: HERO_PROFESSION, hero: UNARMED_HERO } },
    { typeId: SIGURD_JOB, plays: { profession: HERO_PROFESSION, hero: SIGURD } },
  ],
  heroes: [
    { typeId: UNARMED_HERO, playedJob: HERO_PROFESSION },
    { typeId: SIGURD, playedJob: SIGURD_JOB },
  ],
  species: [{ typeId: WERESNAKE_LION, playedJob: SOLDIER_SPEAR }],
  weapons: [],
};

const hero = (which: number): SnapshotEntity => ({
  id: 1,
  components: { Settler: { tribe: VIKING, jobType: HERO_PROFESSION }, Person: {}, Hero: { hero: which } },
});

describe('a snapshot hero', () => {
  it('holds and is played as the job his hero is played as, storing the hero profession', () => {
    expect(settlerJobType(hero(SIGURD))).toBe(HERO_PROFESSION);
    expect(playedJobType(ROWS, hero(SIGURD))).toBe(SIGURD_JOB);
    expect(personJobType(ROWS, hero(SIGURD))).toBe(SIGURD_JOB);
    expect(personJobType(ROWS, hero(UNARMED_HERO))).toBe(HERO_PROFESSION);
    expect(personJobResolver(ROWS)({ jobType: HERO_PROFESSION, hero: SIGURD })).toBe(SIGURD_JOB);
  });
});

describe('a snapshot monster', () => {
  it('holds no trade and is played, counted and ruled as the job its species is played as', () => {
    const lion: SnapshotEntity = {
      id: 2,
      components: {
        Settler: { tribe: WERESNAKE_TRIBE, jobType: null },
        Person: {},
        Monster: { species: WERESNAKE_LION },
      },
    };
    expect(isMonster(lion)).toBe(true);
    expect(settlerJobType(lion)).toBeUndefined();
    expect(playedJobType(ROWS, lion)).toBe(SOLDIER_SPEAR);
    expect(personJobType(ROWS, lion)).toBe(SOLDIER_SPEAR);
    expect(heldJobType(ROWS, lion)).toBe(SOLDIER_SPEAR);
    expect(personJobResolver(ROWS)({ jobType: null, species: WERESNAKE_LION })).toBe(SOLDIER_SPEAR);
  });
});
