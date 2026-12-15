import { expect, it } from 'vitest';
import { samePlain } from '../../../../src/editor/view/world/same-plain.js';

it('compares structured-cloneable data by value', () => {
  const data = () => ({
    units: [{ id: 'u1', hx: 3, stock: Uint8Array.of(1, 2) }],
    seats: new Map([[1, new Set(['a'])]]),
    none: null,
  });
  expect(samePlain(data(), structuredClone(data()))).toBe(true);
  expect(samePlain({ ...data(), units: [{ id: 'u1', hx: 4, stock: Uint8Array.of(1, 2) }] }, data())).toBe(
    false,
  );
  expect(samePlain({ ...data(), units: [{ id: 'u1', hx: 3, stock: Uint8Array.of(1, 3) }] }, data())).toBe(
    false,
  );
  expect(samePlain({ ...data(), seats: new Map([[1, new Set(['b'])]]) }, data())).toBe(false);
});

it('tells an absent key from one holding undefined, and a typed array from its kind', () => {
  expect(samePlain({ a: undefined }, {})).toBe(false);
  expect(samePlain(Uint8Array.of(1), Uint16Array.of(1))).toBe(false);
  expect(samePlain([1, 2], { 0: 1, 1: 2 })).toBe(false);
});
