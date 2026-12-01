import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { pastedUnits, seatedOn, seatedUnits } from '../../src/objects/copies.js';

type Unit = ScriptDocument['units'][number];

const HOME: Unit = {
  id: 'u1',
  kind: 'building',
  hx: 4,
  hy: 4,
  seat: 0,
  house: 'home',
  level: 0,
  group: 'g1',
};
const CART: Unit = { id: 'u2', kind: 'vehicle', hx: 6, hy: 4, seat: 1, tribe: 'viking', vehicle: 'cart' };
const WOMAN: Unit = {
  id: 'u3',
  kind: 'person',
  hx: 8,
  hy: 4,
  seat: 0,
  tribe: 'viking',
  job: 'woman',
  home: 'u1',
  work: 'u9',
  crews: { vehicle: 'u2', inside: false },
};
const MAN: Unit = { id: 'u4', kind: 'person', hx: 10, hy: 4, seat: 0, tribe: 'viking', job: 'man' };
const WOLF: Unit = { id: 'u5', kind: 'animal', hx: 12, hy: 4, seat: 'wild', species: 'wolves' };
const FAMILIES: ScriptDocument['families'] = [
  { kind: 'marry', woman: 'u3', man: 'u4' },
  { kind: 'childOf', child: 'u4', woman: 'u3' },
];
const at = (unit: Unit) => ({ unit, at: { hx: unit.hx, hy: unit.hy + 2 } });

describe('copies of units', () => {
  it('stand on a map that has their seat, the wild’s always, the links to those left out dropped', () => {
    expect(seatedOn(new Set([0]), 'wild')).toBe(true);
    expect(seatedOn(new Set([0]), 1)).toBe(false);
    const entries = [HOME, CART, WOMAN, MAN, WOLF].map((unit) => ({ unit }));
    const all = seatedUnits(entries, FAMILIES, new Set([0, 1]));
    expect(all.units).toBe(entries);
    const without = seatedUnits(entries, FAMILIES, new Set([1]));
    expect(without.units.map(({ unit }) => unit.id)).toEqual(['u2', 'u5']);
    expect(without).toMatchObject({ families: [], seatless: 3 });
  });

  it('take ids past every id taken, outside their groups, with the ties between them taken over', () => {
    const pasted = pastedUnits(
      [HOME, WOMAN, MAN].map(at),
      FAMILIES,
      ['u1', 'u2', 'u3', 'u4', 'u5', 'u9'],
      new Set(['u4']),
    );
    if (pasted === null) throw new Error('no ids');
    expect(pasted.units.map((unit) => [unit.id, unit.hy])).toEqual([
      ['u10', 6],
      ['u11', 6],
      ['u12', 6],
    ]);
    expect(pasted.units[0]).not.toHaveProperty('group');
    // The woman keeps her home among the copies and loses the workplace and the cart left behind.
    expect(pasted.units[1]).toMatchObject({ home: 'u10' });
    expect(pasted.units[1]).not.toHaveProperty('work');
    expect(pasted.units[1]).not.toHaveProperty('crews');
    // The man the game names by his group keeps the name on the original.
    expect(pasted.left).toEqual({ homes: 1, crews: 1, groups: 1, names: 1 });
    expect(pasted.families).toEqual([
      { kind: 'marry', woman: 'u11', man: 'u12' },
      { kind: 'childOf', child: 'u12', woman: 'u11' },
    ]);
  });

  it('take no ids once they run out', () => {
    expect(pastedUnits([at(MAN)], [], ['u999999999'])).toBeNull();
  });
});
