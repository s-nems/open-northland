import { fx, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import {
  computeExperienceStars,
  type ExperienceStarInputs,
  starTier,
} from '../../../src/view/projections/experience-stars.js';

const TRIBE = 1;
const PLAYER = 0;
const ENEMY = 1;
const SOLDIER_JOB = 31;
const SWORD_SOLDIER_JOB = 33;
const WOODCUTTER_JOB = 5;
const SPEAR_GOOD = 40;
const SWORD_GOOD = 41;
const WOOD_TRACK = 12;
const SOLDIER_TRACK = 69;
const FIGHT = systems.FIGHT_EXPERIENCE_TYPE.PERSONAL;

/** The fixture's people: a soldier holding the sword is played as the sword class, anyone else as the
 *  job he stores. */
const playedJobOf = (e: Ent): number | undefined => {
  const job = (e.components.Settler as { jobType?: number } | undefined)?.jobType;
  const held = (e.components.Equipment as { weapon?: { goodType?: number } } | undefined)?.weapon?.goodType;
  return job === SOLDIER_JOB && held === SWORD_GOOD ? SWORD_SOLDIER_JOB : job;
};

const RULES: Omit<ExperienceStarInputs, 'viewer' | 'selected'> = {
  isSoldierJob: (job) => job === SOLDIER_JOB || job === SWORD_SOLDIER_JOB,
  heldJobOf: (e) => (e.components.Settler as { jobType?: number } | undefined)?.jobType,
  tradeTracksOf: (job) =>
    job === WOODCUTTER_JOB ? [WOOD_TRACK] : job === SOLDIER_JOB ? [SOLDIER_TRACK] : [],
  playedJobOf,
};

const human = (
  id: number,
  jobType: number,
  experience: [number, number][],
  extra: Record<string, unknown> = {},
  player = PLAYER,
): Ent => ({
  id,
  components: {
    Settler: { tribe: TRIBE, jobType },
    Owner: { player },
    Person: { person: true },
    Position: { x: fx.fromInt(id), y: fx.fromInt(1) },
    SettlerProgress: { experience },
    ...extra,
  },
});

const starsOf = (entities: Ent[], selected?: ReadonlySet<number>) =>
  computeExperienceStars(snapshotOf(entities), { ...RULES, viewer: PLAYER, selected });

describe('starTier', () => {
  it('shows from a quarter of the range and grows a size per quarter, capped at four', () => {
    expect([0, 24, 25, 49, 50, 75, 99, 100, 5000].map(starTier)).toEqual([0, 0, 1, 1, 2, 3, 3, 4, 4]);
  });
});

describe('computeExperienceStars - the weapon star', () => {
  it('a soldier of another player, visible, wears the star for his personal fight experience', () => {
    const screen = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    const snapshot = snapshotOf([
      human(1, SWORD_SOLDIER_JOB, [[FIGHT, systems.fightUnitsOfPoints(60)]], {}, ENEMY),
    ]);
    expect(computeExperienceStars(snapshot, { ...RULES, viewer: PLAYER }, screen)).toEqual([
      { id: 1, x: fx.fromInt(1), y: fx.fromInt(1), weaponTier: 2, jobTier: 0 },
    ]);
  });

  it('a change of weapon keeps it, and too little experience wears none', () => {
    const spear = { Equipment: { weapon: { goodType: SPEAR_GOOD } } };
    expect(starsOf([human(1, SWORD_SOLDIER_JOB, [[FIGHT, systems.fightUnitsOfPoints(100)]], spear)])).toEqual(
      [{ id: 1, x: fx.fromInt(1), y: fx.fromInt(1), weaponTier: 4, jobTier: 0 }],
    );
    expect(starsOf([human(2, SWORD_SOLDIER_JOB, [[FIGHT, systems.fightUnitsOfPoints(24)]])])).toEqual([]);
  });

  it('a civilian never wears it, whatever he hit', () => {
    expect(starsOf([human(1, WOODCUTTER_JOB, [[FIGHT, systems.fightUnitsOfPoints(100)]])])).toEqual([]);
  });

  it('nobody indoors wears one', () => {
    expect(
      starsOf([
        human(1, SWORD_SOLDIER_JOB, [[FIGHT, systems.fightUnitsOfPoints(100)]], { Resting: { at: 9 } }),
      ]),
    ).toEqual([]);
  });
});

describe('computeExperienceStars - the trade star', () => {
  const MASTER_XP = 1_000_000;
  const woodcutter = (player = PLAYER) => human(1, WOODCUTTER_JOB, [[WOOD_TRACK, MASTER_XP]], {}, player);

  it('only the viewer’s own selected people wear it', () => {
    expect(starsOf([woodcutter()])).toEqual([]);
    expect(starsOf([woodcutter()], new Set([1]))[0]?.jobTier).toBe(4);
    expect(starsOf([woodcutter(ENEMY)], new Set([1]))).toEqual([]);
  });

  it("reads the tracks of the class a soldier's weapon plays him as, which trains none of the soldier's", () => {
    const soldier = (id: number, weapon: Record<string, unknown>) =>
      human(id, SOLDIER_JOB, [[SOLDIER_TRACK, MASTER_XP]], weapon);
    const stars = starsOf(
      [soldier(1, {}), soldier(2, { Equipment: { weapon: { goodType: SWORD_GOOD } } })],
      new Set([1, 2]),
    );
    expect(stars.map((s) => [s.id, s.jobTier])).toEqual([[1, 4]]);
  });

  it('reads the selected inside a box as well as the indexed fighters', () => {
    const box = { minX: 0, minY: 0, maxX: 64, maxY: 64 };
    const snapshot = snapshotOf([
      woodcutter(),
      human(2, SWORD_SOLDIER_JOB, [[FIGHT, systems.fightUnitsOfPoints(30)]]),
    ]);
    const stars = computeExperienceStars(snapshot, { ...RULES, viewer: PLAYER, selected: new Set([1]) }, box);
    expect(stars.map((s) => [s.id, s.weaponTier, s.jobTier])).toEqual([
      [1, 0, 4],
      [2, 1, 0],
    ]);
  });
});
