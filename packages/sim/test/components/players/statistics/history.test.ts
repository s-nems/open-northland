import { describe, expect, it } from 'vitest';
import {
  appendHistorySamples,
  HISTORY_FULL_RESOLUTION_PAGES,
  HISTORY_MAX_PAGES,
  HISTORY_PAGE_SAMPLES,
  HISTORY_SAMPLE_TICKS,
  historyPages,
  type PlayerSample,
  soldierKitKey,
  soldierKitOf,
  zeroHistoryTotals,
} from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { playerHistory } from '../../../../src/index.js';

const PLAYER = 0;
const LATE_PLAYER = 1;
const WOOD = 1;
const STONE = 2;
/** Far past any id the content holds. */
const LARGE_GOOD_ID = 50_000;

/** A sample whose born counter and wood stock are `born`, with `extra` stock beside it. */
function sampleOf(born: number, extra: ReadonlyMap<number, number> = new Map()): PlayerSample {
  const totals = zeroHistoryTotals();
  totals.settlersBorn = born;
  return {
    totals,
    stock: new Map([[WOOD, born], ...extra]),
    worn: new Map(),
    produced: new Map(),
    consumed: new Map(),
    soldiersKilled: new Map(),
    buildingsRazed: new Map(),
    buildingTypes: new Map(),
    soldierKits: new Map(),
  };
}

describe('statistics history', () => {
  it('names a kit of any good ids and reads its goods back', () => {
    for (const [weapon, armor] of [
      [undefined, undefined],
      [WOOD, undefined],
      [undefined, STONE],
      [STONE, LARGE_GOOD_ID],
    ] as const) {
      expect(soldierKitOf(soldierKitKey(weapon, armor))).toEqual({ weaponGood: weapon, armorGood: armor });
    }
  });

  it('zero-fills a player and a good that first appear at a later sample', () => {
    const world = new World();
    appendHistorySamples(world, HISTORY_SAMPLE_TICKS, new Map([[PLAYER, sampleOf(1)]]));
    appendHistorySamples(
      world,
      2 * HISTORY_SAMPLE_TICKS,
      new Map([
        [PLAYER, sampleOf(2, new Map([[STONE, 7]]))],
        [LATE_PLAYER, sampleOf(5)],
      ]),
    );
    appendHistorySamples(world, 3 * HISTORY_SAMPLE_TICKS, new Map([[PLAYER, sampleOf(3)]]));

    expect(playerHistory(world, PLAYER).ticks).toEqual([1, 2, 3].map((n) => n * HISTORY_SAMPLE_TICKS));
    expect(playerHistory(world, PLAYER).stock.get(STONE)).toEqual([0, 7, 0]);
    expect(playerHistory(world, LATE_PLAYER).totals.settlersBorn).toEqual([0, 5, 0]);
  });

  it('past the cap merges one pair of old pages a seal, keeping every figure with its tick', () => {
    const world = new World();
    const taken = (HISTORY_MAX_PAGES + 1) * HISTORY_PAGE_SAMPLES;
    for (let sample = 1; sample <= taken; sample++) {
      // Stone turns up on the second page only, so the page it merges into holds no column for it.
      const onSecondPage = sample > HISTORY_PAGE_SAMPLES && sample <= 2 * HISTORY_PAGE_SAMPLES;
      const extra = new Map(onSecondPage ? [[STONE, 1]] : []);
      appendHistorySamples(
        world,
        sample * HISTORY_SAMPLE_TICKS,
        new Map([[PLAYER, sampleOf(sample, extra)]]),
      );
    }

    // The sealed pages and the fresh open one.
    expect(historyPages(world)).toHaveLength(HISTORY_MAX_PAGES + 1);
    const view = playerHistory(world, PLAYER);
    const sampleNumbers = view.ticks.map((tick) => tick / HISTORY_SAMPLE_TICKS);
    // The two oldest pages keep the earlier sample of each pair; the rest keep every sample.
    const mergedSamples = 2 * HISTORY_PAGE_SAMPLES;
    const expected: number[] = [];
    for (let sample = 1; sample <= mergedSamples; sample += 2) expected.push(sample);
    for (let sample = mergedSamples + 1; sample <= taken; sample++) expected.push(sample);
    expect(sampleNumbers).toEqual(expected);
    expect(view.totals.settlersBorn).toEqual(sampleNumbers);
    expect(view.stock.get(STONE)).toEqual(
      sampleNumbers.map(
        (sample) => (sample > HISTORY_PAGE_SAMPLES ? 1 : 0) * (sample <= mergedSamples ? 1 : 0),
      ),
    );
  });

  it('spans a fifty-hour game from its first sample within the page cap', () => {
    const world = new World();
    const taken = 50 * 60;
    for (let sample = 1; sample <= taken; sample++) {
      appendHistorySamples(world, sample * HISTORY_SAMPLE_TICKS, new Map([[PLAYER, sampleOf(sample)]]));
    }

    expect(historyPages(world).length).toBeLessThanOrEqual(HISTORY_MAX_PAGES + 1);
    const view = playerHistory(world, PLAYER);
    const sampleNumbers = view.ticks.map((tick) => tick / HISTORY_SAMPLE_TICKS);
    expect(sampleNumbers[0]).toBe(1);
    expect(view.totals.settlersBorn).toEqual(sampleNumbers);
    // The full-resolution pages hold every minute up to the last sample.
    const minutely = HISTORY_FULL_RESOLUTION_PAGES * HISTORY_PAGE_SAMPLES;
    expect(sampleNumbers.slice(-minutely)).toEqual(
      Array.from({ length: minutely }, (_, i) => taken - minutely + 1 + i),
    );
    // Samples lie no closer together the older they are.
    const gaps = sampleNumbers.slice(1).map((sample, i) => sample - (sampleNumbers[i] ?? 0));
    expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
  });
});
