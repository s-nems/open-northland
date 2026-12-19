import type { BuildingReport, Entity, PlayerBuildingsView } from '@open-northland/sim';
import { components, TICKS_PER_MINUTE } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { STATISTICS_RANGES_MINUTES } from '../../../../../src/hud/statistics/reads.js';
import {
  BELOW_LEAST_UNITS,
  buildingGroups,
  buildingLines,
  groupOpens,
  RATE_LEAST_MINUTES,
  YOUNG_MINUTES,
} from '../../../../../src/hud/statistics/tabs/buildings/report.js';

const content = sandboxContent();
const typeOf = (id: string): number => {
  const found = content.buildings.find((building) => building.id === id);
  if (found === undefined) throw new Error(`no building '${id}'`);
  return found.typeId;
};
const BAKERY = typeOf('work_bakery_00');
const HOME = typeOf('home_level_00');
const HANDCART = typeOf('handcart');
const WALL = typeOf('defence_wall');
const BREAD = 19;
const CANDY = 20;
const MINUTE = TICKS_PER_MINUTE;
const NOW = 100 * MINUTE;
/** The windows the sim reads, each starting at the bucket its minutes reach back into. */
const WINDOWS = [10, 30, 60, 120].map((minutes) => ({ minutes, fromTick: NOW - (minutes + 2) * MINUTE }));

/** One good's output whose current tier made all of it. */
const made = (goodType: number, recent30: number, total = recent30 * 2) => ({
  goodType,
  recent: [0, recent30, recent30, recent30],
  total,
  recentSinceStanding: [0, recent30, recent30, recent30],
  totalSinceStanding: total,
});

const bakery = (entity: number, recent30: number, parts: Partial<BuildingReport> = {}): BuildingReport => ({
  entity: entity as Entity,
  buildingType: BAKERY,
  stage: 'standing',
  finishedTick: 0,
  standingSince: 0,
  refills: false,
  staffed: 1,
  posts: 1,
  home: false,
  idle: null,
  output: [made(BREAD, recent30)],
  ...parts,
});

const viewOf = (buildings: readonly BuildingReport[]): PlayerBuildingsView => ({
  player: 0,
  tick: NOW,
  windows: WINDOWS,
  buildings,
});

describe('building groups', () => {
  it('groups by type in kind order, counts the sites apart and leaves a vehicle yard off', () => {
    const groups = buildingGroups(
      viewOf([
        { ...bakery(9, 0), buildingType: HOME, home: true, staffed: 1, posts: 2, output: [] },
        bakery(3, 32),
        bakery(4, 0, { stage: 'site', finishedTick: null, standingSince: null, output: [] }),
        { ...bakery(5, 0), buildingType: HANDCART, stage: 'site', finishedTick: null, output: [] },
      ]),
      30,
      content,
    );
    expect(groups.map((group) => [group.type, group.standing, group.sites])).toEqual([
      [BAKERY, 1, 1],
      [HOME, 1, 0],
    ]);
    expect(groups[0]?.members.map((member) => member.id)).toEqual([3, 4]);
    expect(groups[1]?.home).toBe(true);
  });

  it('reads a building’s rate since it stood within the range, and its type’s over the whole range', () => {
    const late = NOW - 16 * MINUTE;
    const [group] = buildingGroups(
      viewOf([
        bakery(1, 32),
        bakery(2, 8, { finishedTick: late, standingSince: late }),
        bakery(3, 0, { standingSince: NOW - (YOUNG_MINUTES - 1) * MINUTE }),
      ]),
      30,
      content,
    );
    // The first worked the window's whole 32 minutes; the second only its last 16.
    expect(group?.members.map((member) => member.rate)).toEqual([1, 0.5, 0]);
    expect(group?.members.map((member) => member.young)).toEqual([false, false, true]);
    // The type made 40 units over the range's 32 minutes, as the economy counts them.
    expect(group?.rate).toBe(40 / 32);
    const [whole] = buildingGroups(viewOf([bakery(1, 32)]), null, content);
    expect(whole?.members[0]?.rate).toBe(64 / 100);
    expect(whole?.rate).toBe(64 / 100);
  });

  it('judges an upgraded building by what it made since it stood again, and keeps its type’s units whole', () => {
    const upgraded = NOW - 16 * MINUTE;
    const earlierTier = 20;
    const [group] = buildingGroups(
      viewOf([
        bakery(1, 32),
        bakery(2, 0, {
          standingSince: upgraded,
          output: [
            {
              ...made(BREAD, 8 + earlierTier),
              recentSinceStanding: [0, 8, 8, 8],
              totalSinceStanding: 8,
            },
          ],
        }),
      ]),
      30,
      content,
    );
    expect(group?.members.map((member) => member.rate)).toEqual([1, 0.5]);
    expect(group?.members.map((member) => member.warning)).toEqual([null, 'below']);
    expect(group?.rate).toBe((32 + 8 + earlierTier) / 32);
  });

  it('reads no rate over a span shorter than the least one', () => {
    const now = (RATE_LEAST_MINUTES * MINUTE) / 2;
    const view: PlayerBuildingsView = { player: 0, tick: now, windows: WINDOWS, buildings: [bakery(1, 1)] };
    const [group] = buildingGroups(view, null, content);
    expect(group?.rate).toBeNull();
    expect(group?.members[0]?.rate).toBeNull();
    expect(group?.members[0]?.goods.map((good) => good.units)).toEqual([2]);
  });

  it('never judges a self-filling house nor counts its post among the staff', () => {
    const [group] = buildingGroups(
      viewOf([bakery(1, 32, { refills: true, staffed: 0 }), bakery(2, 4, { refills: true, staffed: 0 })]),
      30,
      content,
    );
    expect(group?.members.map((member) => member.warning)).toEqual([null, null]);
    expect(group?.members.map((member) => member.share)).toEqual([null, null]);
    expect([group?.refills, group?.posts]).toEqual([true, 0]);
  });

  it('reads every range the window offers off a window the sim sums', () => {
    expect(STATISTICS_RANGES_MINUTES.filter((minutes) => minutes !== null)).toEqual([
      ...components.OUTPUT_WINDOW_MINUTES,
    ]);
  });

  it('marks a building clearly below its best judged sibling, never a young one or before enough was made', () => {
    const young = NOW - MINUTE;
    const [group] = buildingGroups(
      viewOf([
        bakery(1, 32),
        bakery(2, 30),
        bakery(3, 10),
        bakery(4, 0, { finishedTick: young, standingSince: young }),
        bakery(5, 0, { idle: 'unstaffed', staffed: 0 }),
      ]),
      30,
      content,
    );
    expect(group?.members.map((member) => member.warning)).toEqual([null, null, 'below', null, 'unstaffed']);
    expect(group?.members.map((member) => member.share)).toEqual([1, 30 / 32, 10 / 32, null, 0]);
    expect(group?.warnings).toEqual(
      new Map([
        ['below', 1],
        ['unstaffed', 1],
      ]),
    );
    const [early] = buildingGroups(viewOf([bakery(1, BELOW_LEAST_UNITS - 1), bakery(2, 0)]), 30, content);
    expect(early?.members.map((member) => member.warning)).toEqual([null, null]);
  });

  it('sums every good a building makes, the most made first', () => {
    const [group] = buildingGroups(
      viewOf([
        bakery(1, 0, {
          output: [made(BREAD, 8, 8), made(CANDY, 24, 24)],
        }),
      ]),
      30,
      content,
    );
    expect(group?.members[0]?.goods.map((good) => good.goodType)).toEqual([CANDY, BREAD]);
    expect(group?.rate).toBe(1);
  });

  it('opens a type of two or more onto its buildings, and a wall of nothing to tell never', () => {
    const wall = (entity: number): BuildingReport => ({
      ...bakery(entity, 0),
      buildingType: WALL,
      posts: 0,
      output: [],
    });
    const groups = buildingGroups(viewOf([bakery(1, 10), bakery(2, 10), wall(3), wall(4)]), 30, content);
    expect(groups.map(groupOpens)).toEqual([true, false]);
    const lines = buildingLines(groups, new Set([BAKERY, WALL]));
    expect(lines.map((line) => line.key)).toEqual([`t${BAKERY}`, 'b1', 'b2', `t${WALL}`]);
  });
});
