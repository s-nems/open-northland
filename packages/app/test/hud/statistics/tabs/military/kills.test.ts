import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  ALL_OPPONENTS,
  hadFights,
  killRows,
  opponentsOf,
  razedTypes,
} from '../../../../../src/hud/statistics/tabs/military/kills.js';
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
  it('lists the seats fought in seat order and the wild and neutral last', () => {
    expect(opponentsOf(combat)).toEqual([
      { owner: 1, killed: 1 },
      { owner: 2, killed: 7 },
      { owner: components.UNOWNED_KEY, killed: 2 },
    ]);
  });

  it('sums a kind and kit over the owners the filter takes, civilians last', () => {
    expect(killRows(combat, ALL_OPPONENTS).map((row) => [row.key, row.killed])).toEqual([
      [`soldier:${SWORD}`, 4],
      [`monster:${BARE}`, 2],
      [`civilian:${BARE}`, 4],
    ]);
    expect(killRows(combat, 1).map((row) => [row.key, row.killed])).toEqual([[`soldier:${SWORD}`, 1]]);
  });

  it('counts the buildings razed per type of the owners the filter takes, the most first', () => {
    expect(razedTypes(combat, ALL_OPPONENTS)).toEqual([
      { type: FARM, count: 3 },
      { type: TOWER, count: 1 },
    ]);
    expect(razedTypes(combat, 1)).toEqual([{ type: FARM, count: 1 }]);
  });

  it('tells a seat that has fought from one that has not', () => {
    expect(hadFights(combat)).toBe(true);
    expect(hadFights(combatSummary())).toBe(false);
    expect(hadFights(combatSummary({ losses: { ...noPeople(), soldier: new Map([[SWORD, 1]]) } }))).toBe(
      true,
    );
  });
});
