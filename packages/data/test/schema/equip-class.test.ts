import { describe, expect, it } from 'vitest';
import { EquipClass } from '../../src/schema/actors/equipment.js';

// The equip effect axis: optional integer-percent effect fields + rated uses on a good's EquipClass.
// Magnitudes are project balance (user rule 2026-07-24); the schema only enforces their shape.

describe('EquipClass', () => {
  it('rejects out-of-range or fractional percents and zero uses', () => {
    const bottle = { category: 'misc', wears: true, uses: 2 } as const; // a valid draught but for the percent
    expect(() => EquipClass.parse({ ...bottle, restorePct: { hunger: 0 } })).toThrow();
    expect(() => EquipClass.parse({ ...bottle, restorePct: { fatigue: 101 } })).toThrow();
    expect(() => EquipClass.parse({ ...bottle, restorePct: { healthMax: 50.5 } })).toThrow();
    expect(() => EquipClass.parse({ category: 'tool', uses: 0 })).toThrow();
    expect(() => EquipClass.parse({ category: 'tool', productionBonusPct: -40 })).toThrow();
    expect(() => EquipClass.parse({ category: 'boots', speedBonusPct: 40 })).toThrow(); // no such field
  });

  it('rejects a wearing item without rated uses (it would never break)', () => {
    expect(() => EquipClass.parse({ category: 'boots', wears: true })).toThrow(/rate its uses/);
    expect(EquipClass.parse({ category: 'boots', wears: true, uses: 1 }).uses).toBe(1);
  });

  it('lets a permanent item top up a need but rejects one that heals without wearing', () => {
    expect(EquipClass.parse({ category: 'misc', restorePct: { hunger: 40 } }).restorePct).toEqual({
      hunger: 40,
    });
    expect(() => EquipClass.parse({ category: 'misc', restorePct: { healthMax: 50 } })).toThrow(/wear down/);
  });

  it('lets only a hunger or fatigue draught stop its bearer to drink', () => {
    const bottle = { category: 'misc', wears: true, uses: 2, stopsToDrink: true } as const;
    expect(EquipClass.parse({ ...bottle, restorePct: { hunger: 50, fatigue: 50 } }).stopsToDrink).toBe(true);
    expect(() => EquipClass.parse({ ...bottle, restorePct: { healthMax: 30 } })).toThrow(/stops its bearer/);
  });
});
