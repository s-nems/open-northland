import { PLACED_CONDITION_FULL_PCT } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { setBuildingCondition, sharedBuildingCondition } from '../../src/objects/building-fields.js';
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
