import { describe, expect, it } from 'vitest';
import {
  appendHistorySamples,
  HISTORY_SAMPLE_TICKS,
  type PlayerSample,
  soldierKitKey,
  zeroHistoryTotals,
} from '../../src/components/index.js';
import { World } from '../../src/ecs/world.js';
import { goodRates, playerHistory } from '../../src/index.js';

const PLAYER = 2;
const BREAD = 7;
const SWORD = 30;
/** Per sample: units held, and units produced and consumed since the game began. */
const SAMPLES: readonly (readonly [stock: number, produced: number, consumed: number])[] = [
  [10, 10, 0],
  [14, 20, 6],
  [12, 26, 14],
  [6, 30, 24],
];
const MINUTE = HISTORY_SAMPLE_TICKS;

function sampledWorld(): World {
  const world = new World();
  SAMPLES.forEach(([stock, produced, consumed], i) => {
    const sample: PlayerSample = {
      totals: zeroHistoryTotals(),
      stock: new Map([[BREAD, stock]]),
      worn: new Map(),
      produced: new Map([[BREAD, produced]]),
      consumed: new Map([[BREAD, consumed]]),
      soldiersKilled: new Map([[soldierKitKey(SWORD, undefined), 2 * i]]),
      buildingsRazed: new Map(),
      buildingTypes: new Map(),
      soldierKits: new Map([[soldierKitKey(SWORD, undefined), { soldiers: i, experience: 0 }]]),
    };
    appendHistorySamples(world, (i + 1) * MINUTE, new Map([[PLAYER, sample]]));
  });
  return world;
}

describe('player history read view', () => {
  it('reads the samples of a tick range, both ends inclusive', () => {
    const view = playerHistory(sampledWorld(), PLAYER, 2 * MINUTE, 3 * MINUTE);
    expect(view.ticks).toEqual([2 * MINUTE, 3 * MINUTE]);
    expect(view.stock.get(BREAD)).toEqual([14, 12]);
    expect(view.soldierKits).toEqual([
      { weaponGood: SWORD, armorGood: undefined, soldiers: [1, 2], experience: [0, 0] },
    ]);
    expect(view.soldiersKilled).toEqual([{ weaponGood: SWORD, armorGood: undefined, killed: [2, 4] }]);
    // A player never sampled reads zero on the same axis.
    expect(playerHistory(sampledWorld(), PLAYER + 1).totals.adults).toEqual(SAMPLES.map(() => 0));
  });

  it('derives per-minute rates over a window and how long a shrinking stock lasts', () => {
    const view = playerHistory(sampledWorld(), PLAYER);
    // The last two minutes: produced 30 - 20, consumed 24 - 6, six units left.
    expect(goodRates(view, BREAD, 2 * MINUTE)).toEqual({
      minutes: 2,
      producedPerMinute: 5,
      consumedPerMinute: 9,
      balancePerMinute: -4,
      stock: 6,
      lastsMinutes: 1.5,
    });
    // A window longer than the history starts at the game's start, where nothing was counted yet.
    expect(goodRates(view, BREAD, 60 * MINUTE)).toEqual({
      minutes: 4,
      producedPerMinute: 7.5,
      consumedPerMinute: 6,
      balancePerMinute: 1.5,
      stock: 6,
      lastsMinutes: null,
    });
  });
});
