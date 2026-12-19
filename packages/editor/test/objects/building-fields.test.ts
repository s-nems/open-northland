import { PLACED_CONDITION_FULL_PCT } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  setBuildingCondition,
  setBuildingHitpoints,
  setBuildingNoUpgrade,
  sharedBuildingCondition,
  sharedBuildingHitpoints,
  sharedBuildingNoUpgrade,
} from '../../src/objects/building-fields.js';
import { playersScript } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { readonly kind: 'building' }>;

const HOME: Building = {
  id: 'u1',
  kind: 'building',
  hx: 4,
  hy: 4,
  seat: 0,
  houseType: 'viking home',
  set: 'viking',
};
const HURT = 35;
const FORTRESS = 9000;

describe("a building's condition", () => {
  it('is written for the buildings named and left out at full, the very script where nothing changes', () => {
    const other: Building = { ...HOME, id: 'u2', hx: 8 };
    const script = { ...playersScript(), units: [HOME, other] };
    const hurt = setBuildingCondition(script, new Set(['u1'] as const), HURT);
    expect(hurt.units).toEqual([{ ...HOME, conditionPct: HURT }, other]);
    const buildings = hurt.units.filter((unit): unit is Building => unit.kind === 'building');
    expect(sharedBuildingCondition(buildings)).toEqual({ kind: 'mixed' });
    const mended = setBuildingCondition(hurt, new Set(['u1'] as const), PLACED_CONDITION_FULL_PCT);
    expect(mended.units).toEqual([HOME, other]);
    expect(setBuildingCondition(mended, new Set(['u1', 'u2'] as const), PLACED_CONDITION_FULL_PCT)).toBe(
      mended,
    );
    expect(sharedBuildingCondition([HOME, other])).toEqual({
      kind: 'same',
      value: PLACED_CONDITION_FULL_PCT,
    });
    expect(sharedBuildingCondition([])).toBeNull();
  });
});

describe("a building's own pool", () => {
  it("is written for the buildings named and left out for the type's, the very script where nothing changes", () => {
    const other: Building = { ...HOME, id: 'u2', hx: 8 };
    const script = { ...playersScript(), units: [HOME, other] };
    const strong = setBuildingHitpoints(script, new Set(['u1'] as const), FORTRESS);
    expect(strong.units).toEqual([{ ...HOME, hitpoints: FORTRESS }, other]);
    const buildings = strong.units.filter((unit): unit is Building => unit.kind === 'building');
    expect(sharedBuildingHitpoints(buildings)).toEqual({ kind: 'mixed' });
    expect(setBuildingHitpoints(strong, new Set(['u1'] as const), FORTRESS)).toBe(strong);
    expect(setBuildingHitpoints(strong, new Set(['u1'] as const), undefined).units).toEqual([HOME, other]);
    expect(sharedBuildingHitpoints([HOME, other])).toEqual({ kind: 'same', value: undefined });
  });
});

describe("a building's hold on its tier", () => {
  it('is written for the buildings named and left out when lifted, the very script where nothing changes', () => {
    const other: Building = { ...HOME, id: 'u2', hx: 8 };
    const script = { ...playersScript(), units: [HOME, other] };
    const held = setBuildingNoUpgrade(script, new Set(['u1'] as const), true);
    expect(held.units).toEqual([{ ...HOME, noUpgrade: true }, other]);
    const buildings = held.units.filter((unit): unit is Building => unit.kind === 'building');
    expect(sharedBuildingNoUpgrade(buildings)).toEqual({ kind: 'mixed' });
    expect(setBuildingNoUpgrade(held, new Set(['u1'] as const), true)).toBe(held);
    expect(setBuildingNoUpgrade(held, new Set(['u1'] as const), false).units).toEqual([HOME, other]);
  });
});
