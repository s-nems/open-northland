import { describe, expect, it } from 'vitest';
import {
  ARMY_RESERVE_UNITS,
  type ArmyNeed,
  STOCK_BAND_DIVISOR,
  type StockCraftPlan,
  type StockReads,
  stockSeats,
} from '../../../../src/systems/computer-player/workforce/craft-stock.js';

const PLATE = 1;
const SWORD = 2;
const SPEAR = 3;
const SHORT = 4;
const GOODS: Readonly<Record<string, number>> = { plate: PLATE, sword: SWORD, spear: SPEAR, short: SHORT };
const PRODUCTS = [PLATE, SWORD, SPEAR, SHORT];
/** Operators of the workshops consuming {@link SHORT} in the fake seat. */
const SHORT_CONSUMERS = 3;

const PLAN: StockCraftPlan = {
  wants: [
    { goods: ['plate'], target: { kind: 'army', need: 'armour' } },
    { goods: ['sword'], target: { kind: 'army', need: 'sword' } },
    { goods: ['spear'], target: { kind: 'army', need: 'spear' } },
    { goods: ['short'], target: { kind: 'army', need: 'sword' }, until: 'sword' },
    { goods: ['short'], target: { kind: 'consumers', perConsumer: 1 } },
  ],
  overflow: [['sword', 'spear'], ['plate']],
};

function reads(
  stock: Readonly<Partial<Record<number, number>>> = {},
  recruits: Readonly<Partial<Record<ArmyNeed, number>>> = {},
  unearned: readonly string[] = [],
  readying = false,
): StockReads {
  return {
    typeOf: (id) => GOODS[id],
    units: (good) => stock[good] ?? 0,
    consumers: (good) => (good === SHORT ? SHORT_CONSUMERS : 0),
    recruits: (need) => recruits[need] ?? 0,
    earned: (id) => !unearned.includes(id),
    readying: () => readying,
  };
}

/** The seats of a crew of `crew` operators with nothing selected yet. */
function fresh(crew: number): (readonly number[])[] {
  return Array.from({ length: crew }, () => []);
}

describe('stock-driven craft seats', () => {
  it('gives every army want a man first, the most lacking first, then the inputs, then the larger lack', () => {
    const r = reads({}, { armour: 10, sword: 2 });
    expect(stockSeats(PLAN, r, PRODUCTS, fresh(2)).seats).toEqual([['plate'], ['sword']]);
    // Five men: one each on the three army wants and the input buffer, and a second on the armour, which
    // lacks the most beyond the share its first man covers; the places fill in rank order.
    expect(stockSeats(PLAN, r, PRODUCTS, fresh(5)).seats).toEqual([
      ['plate'],
      ['plate'],
      ['sword'],
      ['spear'],
      ['short'],
    ]);
  });

  it('holds the army wants to the recruits still to arm and a reserve', () => {
    const target = 7 + ARMY_RESERVE_UNITS;
    expect(stockSeats(PLAN, reads({ [SWORD]: target - 1 }, { sword: 7 }), [SWORD], [[SWORD]]).seats).toEqual([
      ['sword'],
    ]);
    // At the line every want is met and the man works the overflow.
    expect(stockSeats(PLAN, reads({ [SWORD]: target }, { sword: 7 }), [SWORD], [[SWORD]]).seats).toEqual([
      ['sword', 'spear'],
    ]);
  });

  it('takes a want nobody works up again only under its band', () => {
    const band = Math.ceil(ARMY_RESERVE_UNITS / STOCK_BAND_DIVISOR);
    const work = (units: number) =>
      stockSeats(PLAN, reads({ [SPEAR]: units }), [SPEAR], [[SWORD, SPEAR]]).seats;
    expect(work(ARMY_RESERVE_UNITS - band)).toEqual([['sword', 'spear']]);
    expect(work(ARMY_RESERVE_UNITS - band - 1)).toEqual([['spear']]);
  });
});
