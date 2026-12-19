import { describe, expect, it } from 'vitest';
import {
  attachedRange,
  frozenOrder,
  nestedOrder,
  nextSort,
  scrollToRow,
  sortedKeys,
  stepRow,
} from '../../src/parts/table-grid-model.js';

interface Good {
  readonly name: string;
  readonly stock: number;
  readonly active: boolean;
}

const GOODS: readonly Good[] = [
  { name: 'bread', stock: 18, active: true },
  { name: 'stone', stock: 0, active: false },
  { name: 'wood', stock: 41, active: true },
  { name: 'gold', stock: 3, active: false },
  { name: 'meat', stock: 27, active: true },
];
const byStock = (a: Good, b: Good): number => a.stock - b.stock;
const nameOf = (good: Good): string => good.name;
const inactive = (good: Good): boolean => !good.active;

describe('table grid model', () => {
  it('reverses on a second press of a head and opens another column its own way', () => {
    const sort = { column: 'stock', descending: false };
    expect(nextSort(sort, 'stock', true)).toEqual({ column: 'stock', descending: true });
    expect(nextSort(sort, 'vacant', true)).toEqual({ column: 'vacant', descending: true });
  });

  it('sinks inactive rows below the rest in either direction', () => {
    expect(sortedKeys(GOODS, nameOf, byStock, false, inactive)).toEqual([
      'bread',
      'meat',
      'wood',
      'stone',
      'gold',
    ]);
    expect(sortedKeys(GOODS, nameOf, byStock, true, inactive)).toEqual([
      'wood',
      'meat',
      'bread',
      'gold',
      'stone',
    ]);
  });

  it('keeps a frozen order while figures change, dropping gone rows and placing new ones above the sunk', () => {
    const frozen = ['bread', 'meat', 'wood', 'stone'];
    const resorted = ['fish', 'wood', 'meat', 'stone'];
    const sunk = (key: string): boolean => key === 'stone';
    expect(frozenOrder(frozen, resorted, sunk)).toEqual(['meat', 'wood', 'fish', 'stone']);
    expect(frozenOrder(null, resorted, sunk)).toEqual(resorted);
  });

  it('moves a row behind the row it stays under, a new one after the rows already there', () => {
    const parents: Readonly<Record<string, string>> = { rye: 'bread', wheat: 'bread', pine: 'wood' };
    const parentOf = (key: string): string | null => parents[key] ?? null;
    expect(nestedOrder(['wood', 'rye', 'bread', 'pine', 'wheat'], parentOf)).toEqual([
      'wood',
      'pine',
      'bread',
      'rye',
      'wheat',
    ]);
    expect(nestedOrder(['rye', 'wood'], parentOf)).toEqual(['rye', 'wood']);
  });

  it('steps the keyboard row within the list and enters it from either end', () => {
    expect(stepRow(-1, 1, 5)).toBe(0);
    expect(stepRow(-1, -1, 5)).toBe(4);
    expect(stepRow(3, 10, 5)).toBe(4);
    expect(stepRow(0, -1, 5)).toBe(0);
    expect(stepRow(-1, 1, 0)).toBe(-1);
  });

  it('attaches the visible rows with a margin and scrolls a row clear of the sticky head', () => {
    expect(attachedRange(280, 140, 28, 100, 2, 40)).toEqual({ first: 8, last: 17 });
    expect(attachedRange(0, 0, 28, 100, 2, 40)).toEqual({ first: 0, last: 39 });
    expect(scrollToRow(2, 280, 140, 28, 28)).toBe(56);
    expect(scrollToRow(20, 280, 140, 28, 28)).toBe(476);
    expect(scrollToRow(12, 280, 140, 28, 28)).toBe(280);
  });
});
