import type { CustomItem } from '@open-northland/data';
import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import {
  cloneCustomItem,
  commitItems,
  newCustomItem,
  nextCustomItemId,
  nextCustomItemTypeId,
  removeCustomItem,
} from '../../src/items/index.js';
import { openMapModel } from '../../src/model/index.js';
import { openedFixture } from '../fixtures/map.js';

const MEAD: CustomItem = {
  id: 'custom-brew',
  typeId: 1001,
  name: 'Honey Brew',
  base: 'mead',
  slot: 'misc',
  icon: { kind: 'good', good: 'mead' },
  ground: { kind: 'picture', asset: '0123456789abcdef' },
  values: {
    restorePct: { hunger: 40 },
    criticalHit: { chancePct: 15, damagePct: 200 },
    weaponDamage: [{ armor: 1, value: 100 }],
  },
};

describe('editor item edits', () => {
  it('commits a changed item list as one undo step and drops an empty list', () => {
    const model = openMapModel(openedFixture().map);
    const history = createHistory();
    commitItems(model, history, [MEAD], 'add');
    expect(model.meta.items).toEqual([MEAD]);
    expect(history.nextUndo?.name).toEqual({ key: 'items.steps.add', params: {} });
    history.undo();
    expect(model.meta.items).toBeUndefined();
    history.redo();
    expect(model.meta.items).toEqual([MEAD]);
    commitItems(model, history, [], 'remove');
    expect(model.meta.items).toBeUndefined();
  });

  it('allocates free slugs and type ids and copies values deeply', () => {
    expect(nextCustomItemId(['mead'], [])).toBe('item-1');
    expect(nextCustomItemId(['mead', 'item-1'], [])).toBe('item-2');
    expect(nextCustomItemId([], [{ ...MEAD, id: 'item-1' }])).toBe('item-2');
    expect(nextCustomItemTypeId([1, 55], [])).toBe(1001);
    expect(nextCustomItemTypeId([1, 1001], [])).toBe(1002);
    const copied = cloneCustomItem(MEAD, 'copy', 1002, 'Copy');
    expect(copied.ground).toEqual(MEAD.ground);
    expect(copied.ground).not.toBe(MEAD.ground);
    expect(copied.values).toEqual(MEAD.values);
    expect(copied.values).not.toBe(MEAD.values);
    expect(copied.values?.restorePct).not.toBe(MEAD.values?.restorePct);
    expect(copied.values?.criticalHit).not.toBe(MEAD.values?.criticalHit);
    expect(copied.values?.weaponDamage).not.toBe(MEAD.values?.weaponDamage);
    expect(newCustomItem('item-1', 1001, 'New', 'mead', 'misc')).toEqual({
      id: 'item-1',
      typeId: 1001,
      name: 'New',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
    });
  });

  it('removes an item, moves script, balance and icon uses to its base and can undo it', () => {
    const { map } = openedFixture();
    const script = ScriptDocument.parse({
      ...map.main.script,
      units: map.main.script.units.map((unit) =>
        unit.kind === 'person' && unit.id === 'u1' ? { ...unit, equipment: { misc: [MEAD.id] } } : unit,
      ),
    });
    const other: CustomItem = {
      id: 'other',
      typeId: 1002,
      name: 'Other',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: MEAD.id },
      ground: { kind: 'good', good: MEAD.id },
    };
    const meta = {
      ...map.meta,
      items: [MEAD, other],
      balance: { weapons: [{ tribe: 'viking', weapon: MEAD.id }] },
    };
    const model = openMapModel({ ...map, meta, main: { ...map.main, script } });
    const history = createHistory();
    removeCustomItem(model, history, MEAD);
    expect(model.meta.items).toEqual([
      { ...other, icon: { kind: 'good', good: 'mead' }, ground: { kind: 'good', good: 'mead' } },
    ]);
    expect(model.meta.balance?.weapons?.[0]?.weapon).toBe('mead');
    const unit = model.main.script.units.find((each) => each.id === 'u1');
    expect(unit?.kind === 'person' ? unit.equipment?.misc : undefined).toEqual(['mead']);
    history.undo();
    expect(model.meta.items).toEqual([MEAD, other]);
    expect(model.meta.balance?.weapons?.[0]?.weapon).toBe(MEAD.id);
    const restored = model.main.script.units.find((each) => each.id === 'u1');
    expect(restored?.kind === 'person' ? restored.equipment?.misc : undefined).toEqual([MEAD.id]);
  });
});
