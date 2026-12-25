import { describe, expect, it } from 'vitest';
import {
  cleanedBalance,
  clearWeaponDamage,
  commitBalance,
  setBuildingConstruction,
  setBuildingHitpoints,
  setPersonHitpoints,
  setWeaponDamage,
} from '../../src/balance/index.js';
import { createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import { openedFixture } from '../fixtures/map.js';

function opened() {
  const { map } = openedFixture();
  return { model: openMapModel(map), history: createHistory() };
}

describe('editor balance edits', () => {
  it('sets and clears person hit points, dropping an empty balance', () => {
    expect(setPersonHitpoints(undefined, 7000)).toEqual({ personHitpoints: 7000 });
    expect(setPersonHitpoints({ personHitpoints: 7000 }, null)).toBeUndefined();
  });

  it('keeps only changed weapon damage columns and drops a weapon without columns', () => {
    const set = setWeaponDamage(undefined, 'viking', 'fist', 2, 250);
    expect(set).toEqual({
      weapons: [{ tribe: 'viking', weapon: 'fist', damage: [{ armor: 2, value: 250 }] }],
    });
    const added = setWeaponDamage(set, 'viking', 'fist', 0, 400);
    expect(added?.weapons?.[0]?.damage).toEqual([
      { armor: 0, value: 400 },
      { armor: 2, value: 250 },
    ]);
    const cleared = setWeaponDamage(added, 'viking', 'fist', 2, null);
    expect(cleared?.weapons?.[0]?.damage).toEqual([{ armor: 0, value: 400 }]);
    expect(clearWeaponDamage(cleared, 'viking', 'fist')).toBeUndefined();
    expect(setWeaponDamage(cleared, 'viking', 'fist', 0, null)).toBeUndefined();
  });

  it('edits building hit points and construction without losing the other field', () => {
    const withHp = setBuildingHitpoints(undefined, 'home_level_00', 35000);
    const withCost = setBuildingConstruction(withHp, 'home_level_00', [{ good: 'timber', amount: 2 }]);
    expect(withCost?.buildings?.[0]).toEqual({
      house: 'home_level_00',
      hitpoints: 35000,
      construction: [{ good: 'timber', amount: 2 }],
    });
    expect(setBuildingHitpoints(withCost, 'home_level_00', null)?.buildings?.[0]).toEqual({
      house: 'home_level_00',
      construction: [{ good: 'timber', amount: 2 }],
    });
    expect(setBuildingConstruction(withCost, 'home_level_00', [])?.buildings?.[0]?.construction).toEqual([]);
    expect(
      cleanedBalance({
        weapons: [{ tribe: 'viking', weapon: 'fist', damage: [] }],
        buildings: [{ house: 'home_level_00' }],
      }),
    ).toBeUndefined();
  });

  it('commits one undo step and reverts the balance on undo', () => {
    const { model, history } = opened();
    commitBalance(model, history, { personHitpoints: 7000 });
    expect(model.meta.balance).toEqual({ personHitpoints: 7000 });
    expect(history.nextUndo?.name).toEqual({ key: 'balance.steps.change', params: {} });
    history.undo();
    expect(model.meta.balance).toBeUndefined();
    history.redo();
    expect(model.meta.balance).toEqual({ personHitpoints: 7000 });
  });

  it('ignores an edit that leaves the balance as it was', () => {
    const { model, history } = opened();
    commitBalance(model, history, undefined);
    expect(history.nextUndo).toBeNull();
  });
});
