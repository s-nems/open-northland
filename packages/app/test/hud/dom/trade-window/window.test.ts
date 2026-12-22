import { describe, expect, it } from 'vitest';
import {
  TRADE_LIMIT_MAX,
  TRADE_LIMIT_NONE,
  TRADE_SLOT_A,
  TRADE_SLOT_B,
  type TradePanelModel,
} from '../../../../src/hud/details-panel/model/index.js';
import type { TradeMarkChange } from '../../../../src/hud/dom/settler-panel/actions.js';
import { createTradeCommands } from '../../../../src/hud/dom/trade-window/commands.js';
import {
  DIRECTIONS,
  houseRows,
  transferLine,
  UP_TO_UNLIMITED,
} from '../../../../src/hud/dom/trade-window/model.js';
import {
  flowAllowed,
  flowChanges,
  keepsOpenTab,
  rowPress,
  stopHouse,
  type TradeGood,
} from '../../../../src/hud/dom/trade-window/route.js';
import {
  BREAD,
  FOOD,
  FOOD_AT_A,
  FOOD_TAB,
  HOUSE_A,
  HOUSE_B,
  ownRoute,
  SWORD,
  stockRow,
  transfer,
} from '../../../support/trade-route.js';

const CEILING = 10;
const RESERVE = 2;
const TRADER = 5;
/** Food the home of the bread route holds already. */
const HOME_FOOD = 3;

/** The house's rows its browser lists under `category`. */
function tabRows(trade: TradePanelModel, slot: number, category: number) {
  return houseRows(trade, slot).filter((row) => row.category === category);
}

function good(flow: TradeGood['flow'], extra: Partial<TradeGood> = {}): TradeGood {
  return {
    goodType: SWORD,
    flow,
    upTo: TRADE_LIMIT_NONE,
    keep: TRADE_LIMIT_NONE,
    storedA: true,
    storedB: true,
    ...extra,
  };
}

/** The commands against `trade`, with every order the window sends recorded. */
function recorded(trade: TradePanelModel) {
  const marks: TradeMarkChange[][] = [];
  const limits: { house: number; goodType: number; upTo: number; keep: number }[] = [];
  const commands = createTradeCommands(
    {
      setTradeMarks: (_id, changes) => marks.push([...changes]),
      setTradeImportLimits: (_id, house, goodType, upTo, keep) =>
        limits.push({ house, goodType, upTo, keep }),
    },
    () => ({ trader: TRADER, trade }),
  );
  return { commands, marks, limits };
}

describe('trade route marks', () => {
  const houses = { a: HOUSE_A, b: HOUSE_B };

  it('moves only the marks that change', () => {
    expect(flowChanges(good('none'), 'toB', houses)).toEqual([{ house: HOUSE_B, goodType: SWORD, on: true }]);
    expect(flowChanges(good('toA'), 'toB', houses)).toEqual([
      { house: HOUSE_A, goodType: SWORD, on: false },
      { house: HOUSE_B, goodType: SWORD, on: true },
    ]);
    expect(flowChanges(good('both'), 'none', houses)).toEqual([
      { house: HOUSE_A, goodType: SWORD, on: false },
      { house: HOUSE_B, goodType: SWORD, on: false },
    ]);
  });

  it('sets a kept mark again when the good turns balanced, so it sheds the limits it no longer shows', () => {
    expect(flowChanges(good('toB', { upTo: CEILING }), 'both', houses)).toEqual([
      { house: HOUSE_A, goodType: SWORD, on: true },
      { house: HOUSE_B, goodType: SWORD, on: false },
      { house: HOUSE_B, goodType: SWORD, on: true },
    ]);
    expect(flowChanges(good('toB'), 'both', houses)).toEqual([{ house: HOUSE_A, goodType: SWORD, on: true }]);
  });

  it('refuses a flow into a house that does not store the good', () => {
    const onlyA = good('none', { storedB: false });
    expect(flowAllowed(onlyA, 'toA')).toBe(true);
    expect(flowAllowed(onlyA, 'toB')).toBe(false);
    expect(flowAllowed(onlyA, 'both')).toBe(false);
    expect(flowAllowed(onlyA, 'none')).toBe(true);
  });

  it('adds a transfer out of the row’s house, balances on Ctrl and drops a transfer on a lit arrow', () => {
    expect(rowPress('none', TRADE_SLOT_A, false)).toBe('toB');
    expect(rowPress('none', TRADE_SLOT_B, false)).toBe('toA');
    expect(rowPress('toA', TRADE_SLOT_A, false)).toBe('none');
    expect(rowPress('both', TRADE_SLOT_B, false)).toBe('none');
    expect(rowPress('none', TRADE_SLOT_A, true)).toBe('both');
    expect(rowPress('toB', TRADE_SLOT_A, true)).toBe('both');
    expect(rowPress('both', TRADE_SLOT_A, true)).toBe('none');
  });
});

describe('trade window model', () => {
  it('carries a dish into a house that stores the food it travels as, never back into its bakery', () => {
    const bread = { ...stockRow(BREAD, FOOD_TAB, FOOD_AT_A), carriedAs: FOOD };
    const route = ownRoute();
    const trade = { ...route, stock: { a: [bread], b: [stockRow(FOOD, FOOD_TAB, HOME_FOOD)] } };
    const [row] = tabRows(trade, TRADE_SLOT_A, FOOD_TAB);
    expect(row?.action?.enabled).toBe(true);
    // The home's count is of the food the bread travels as.
    expect(row?.tooltip).toContain(`B ${HOME_FOOD}`);
    const line = transferLine(trade, transfer(BREAD, 'toB', { carriedAs: FOOD }));
    expect(DIRECTIONS.filter((direction) => line.directions[direction].enabled === false)).toEqual([
      'both',
      'toA',
    ]);
  });
});

describe('trade window reopen', () => {
  it('keeps a house’s open tab only for the same trader and the same house in the slot', () => {
    const house = stopHouse(ownRoute(), TRADE_SLOT_A);
    expect(house).toBe(HOUSE_A);
    expect(keepsOpenTab(true, HOUSE_A, house)).toBe(true);
    expect(keepsOpenTab(false, HOUSE_A, house)).toBe(false);
    expect(keepsOpenTab(true, HOUSE_B, house)).toBe(false);
    expect(keepsOpenTab(true, null, house)).toBe(false);
  });
});

describe('trade window commands', () => {
  it('adds a transfer into the other house from a row’s arrow, and a balance with Ctrl', () => {
    const { commands, marks } = recorded(ownRoute());
    commands.arrow(TRADE_SLOT_A, SWORD, false);
    commands.arrow(TRADE_SLOT_B, SWORD, true);
    expect(marks).toEqual([
      [{ house: HOUSE_B, goodType: SWORD, on: true }],
      [
        { house: HOUSE_A, goodType: SWORD, on: true },
        { house: HOUSE_B, goodType: SWORD, on: true },
      ],
    ]);
  });

  it('sends the counters to the house the transfer fills, ∞ as no ceiling', () => {
    const { commands, limits } = recorded(ownRoute([transfer(SWORD, 'toB')]));
    commands.setLimits(SWORD, CEILING, RESERVE);
    commands.setLimits(SWORD, UP_TO_UNLIMITED, TRADE_LIMIT_MAX);
    expect(limits).toEqual([
      { house: HOUSE_B, goodType: SWORD, upTo: CEILING, keep: RESERVE },
      { house: HOUSE_B, goodType: SWORD, upTo: TRADE_LIMIT_NONE, keep: TRADE_LIMIT_MAX },
    ]);
    const balanced = recorded(ownRoute([transfer(SWORD, 'both')]));
    balanced.commands.setLimits(SWORD, CEILING, RESERVE);
    expect(balanced.limits).toEqual([]);
  });
});
