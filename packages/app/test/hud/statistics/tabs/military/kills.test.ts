import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { ALL_OPPONENTS, killRows } from '../../../../../src/hud/statistics/tabs/military/kills.js';
import { combatSummary, noPeople } from '../../../../support/statistics.js';

const SWORD = components.soldierKitKey(40, undefined);
const BARE = components.soldierKitKey(undefined, undefined);
const FARM = 12;
const TOWER = 13;

const combat = combatSummary({
  kills: new Map([
    [components.UNOWNED_KEY, { ...noPeople(), monster: new Map([[BARE, 2]]) }],
    [2, { ...noPeople(), soldier: new Map([[SWORD, 3]]), civilian: new Map([[BARE, 4]]) }],
    [1, { ...noPeople(), soldier: new Map([[SWORD, 1]]) }],
  ]),
  buildingsRazed: new Map([
    [1, new Map([[FARM, 1]])],
    [
      2,
      new Map([
        [FARM, 2],
        [TOWER, 1],
      ]),
    ],
  ]),
});

describe('enemies killed', () => {
  it('sums a kind and kit over the owners the filter takes, civilians last', () => {
    expect(killRows(combat, ALL_OPPONENTS).map((row) => [row.key, row.killed])).toEqual([
      [`soldier:${SWORD}`, 4],
      [`monster:${BARE}`, 2],
      [`civilian:${BARE}`, 4],
    ]);
    expect(killRows(combat, 1).map((row) => [row.key, row.killed])).toEqual([[`soldier:${SWORD}`, 1]]);
  });
});
