import { describe, expect, it } from 'vitest';
import { keptRanking, type StockBrowserRow, stockGoodsKey } from '../../src/parts/stock-browser.js';

const SHELF = 45;

function row(goodType: number, amount: number): StockBrowserRow {
  return {
    goodType,
    label: `good ${goodType}`,
    category: 0,
    marked: false,
    amount,
    capacity: SHELF,
    tooltip: '',
    action: null,
  };
}

describe('stock browser', () => {
  it('takes its order afresh only when the set of goods changes, never for an amount', () => {
    const before = stockGoodsKey([row(3, 0), row(1, 5)]);
    expect(stockGoodsKey([row(1, 0), row(3, 7)])).toBe(before);
    expect(stockGoodsKey([row(1, 0), row(4, 7)])).not.toBe(before);
  });

  it('keeps a ranking while the same goods lead and takes a new one when they change', () => {
    const shown = [row(1, 9), row(2, 5)];
    expect(
      keptRanking(shown, [row(2, 12), row(1, 9)]).map((entry) => [entry.goodType, entry.amount]),
    ).toEqual([
      [1, 9],
      [2, 12],
    ]);
    expect(keptRanking(shown, [row(3, 20), row(1, 9)]).map((entry) => entry.goodType)).toEqual([3, 1]);
  });
});
