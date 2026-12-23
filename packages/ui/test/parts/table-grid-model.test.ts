import { describe, expect, it } from 'vitest';
import { frozenOrder, sortedKeys, stepRow } from '../../src/parts/table-grid-model.js';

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

  it('steps the keyboard row within the list and enters it from either end', () => {
    expect(stepRow(-1, 1, 5)).toBe(0);
    expect(stepRow(-1, -1, 5)).toBe(4);
    expect(stepRow(3, 10, 5)).toBe(4);
    expect(stepRow(0, -1, 5)).toBe(0);
    expect(stepRow(-1, 1, 0)).toBe(-1);
  });
});
