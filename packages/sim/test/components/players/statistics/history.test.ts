import { describe, expect, it } from 'vitest';
import {
  appendHistorySamples,
  HISTORY_FULL_RESOLUTION_PAGES,
  HISTORY_MAX_PAGES,
  HISTORY_PAGE_SAMPLES,
  HISTORY_SAMPLE_TICKS,
  historyPages,
  type PlayerSample,
  zeroHistoryTotals,
} from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { playerHistory } from '../../../../src/index.js';

const PLAYER = 0;
const LATE_PLAYER = 1;
const WOOD = 1;
const STONE = 2;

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

  it('seals full pages and, past the cap, merges the ones behind the full-resolution pages in pairs', () => {
    const world = new World();
    const taken = (HISTORY_MAX_PAGES + 1) * HISTORY_PAGE_SAMPLES;
    for (let sample = 1; sample <= taken; sample++) {
      // Stone turns up on the last page only, so the pages before it hold no column for it.
      const extra = new Map(sample > taken - HISTORY_PAGE_SAMPLES ? [[STONE, 1]] : []);
      appendHistorySamples(
        world,
        sample * HISTORY_SAMPLE_TICKS,
        new Map([[PLAYER, sampleOf(sample, extra)]]),
      );
    }

    const oldPages = HISTORY_MAX_PAGES + 1 - HISTORY_FULL_RESOLUTION_PAGES;
    const mergedPages = Math.ceil(oldPages / 2);
    // The sealed pages and the fresh open one.
    expect(historyPages(world)).toHaveLength(mergedPages + HISTORY_FULL_RESOLUTION_PAGES + 1);

    const view = playerHistory(world, PLAYER);
    const sampleNumbers = view.ticks.map((tick) => tick / HISTORY_SAMPLE_TICKS);
    // The later of each pair survives, and an unpaired old page keeps every sample.
    const pairedSamples = Math.floor(oldPages / 2) * 2 * HISTORY_PAGE_SAMPLES;
    const expected: number[] = [];
    for (let sample = 2; sample <= pairedSamples; sample += 2) expected.push(sample);
    for (let sample = pairedSamples + 1; sample <= taken; sample++) expected.push(sample);
    expect(sampleNumbers).toEqual(expected);
    // Every column stays aligned with the axis: each figure is still the one of its tick.
    expect(view.totals.settlersBorn).toEqual(sampleNumbers);
    expect(view.stock.get(WOOD)).toEqual(sampleNumbers);
    expect(view.stock.get(STONE)).toEqual(
      sampleNumbers.map((sample) => (sample > taken - HISTORY_PAGE_SAMPLES ? 1 : 0)),
    );
  });
});
