import { CHEST_TYPES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { NO_OBJECT } from '../../../src/model/index.js';
import { type ChestReward, chestReward, EMPTY_CHEST } from '../../../src/rules/recipes/chest.js';
import { commitRecipe } from '../../../src/rules/recipes/commit.js';
import { CHEST_WATCH_RANGE } from '../../../src/rules/script/chests.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

const NAMES = { folder: 'Skrzynia', rule: 'Skrzynia otwarta', page: 'Skrzynia', place: 'Skrzynia' };
const CHEST: ChestReward = {
  at: { hx: 2, hy: 2 },
  chest: { name: 'chest wooden', stands: false, full: false },
  player: 0,
  reward: {
    kind: 'vehicle',
    tribe: 'viking',
    vehicleType: 'catapult',
    point: { place: { kind: 'point', hx: 2, hy: 2 }, label: 'Skrzynia' },
  },
  after: { next: null, page: { held: 'pg1' } },
};

describe('„Skrzynia z własną nagrodą”', () => {
  it('lays an empty chest and rewards once no closed chest is left beside it, all in one step', () => {
    const { model } = openWithScript(rulesScript());
    const before = model.main.script;
    const history = createHistory();
    commitRecipe(model, history, chestReward(model, null, CHEST, NAMES, PEOPLE));
    const { script, terrain } = model.main;
    const [area, point] = script.places.slice(before.places.length);
    expect(area).toMatchObject({ kind: 'area', hx: 2, hy: 2, range: CHEST_WATCH_RANGE, label: 'Skrzynia' });
    expect(script.folders.at(-1)?.rules[0]).toMatchObject({
      active: true,
      require: 'none',
      conditions: [{ kind: 'chestInArea', area: area?.id }],
      actions: [
        {
          kind: 'spawnVehicle',
          seat: 0,
          vehicleType: 'catapult',
          point: point?.id,
          into: 'none',
          withCaptain: true,
        },
        { kind: 'showPage', page: 'pg1', current: false },
      ],
    });
    const node = 2 * terrain.width * 2 + 2;
    expect(terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT]).toBe('chest wooden');
    expect(terrain.lanes.objectChest[node]).toBe(EMPTY_CHEST);
    history.undo();
    expect(model.main.script).toBe(before);
    expect(model.main.terrain.lanes.objectType[node]).toBe(NO_OBJECT);
  });

  it('empties a chest that stands and hands out something, leaves an empty one, and refuses another object', () => {
    const { model } = openWithScript(rulesScript());
    const standing = { name: 'chest wooden', stands: true, full: false };
    const goods = { kind: 'goods', good: 'gold', amount: 50 } as const;
    const kept = chestReward(model, null, { ...CHEST, chest: standing, reward: goods }, NAMES, PEOPLE);
    expect(kept.objects).toBeUndefined();
    commitRecipe(model, createHistory(), chestReward(model, null, CHEST, NAMES, PEOPLE));
    const { terrain } = model.main;
    const node = 2 * terrain.width * 2 + 2;
    // The author gives the standing chest contents of its own; the recipe takes them out in its step.
    const fullContents = CHEST_TYPES.food;
    const edit = model.editTerrain(null);
    edit.set('objectChest', node, fullContents);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const history = createHistory();
    const full = { ...standing, full: true };
    commitRecipe(
      model,
      history,
      chestReward(model, null, { ...CHEST, chest: full, reward: goods }, NAMES, PEOPLE),
    );
    expect(terrain.lanes.objectChest[node]).toBe(EMPTY_CHEST);
    history.undo();
    expect(terrain.lanes.objectChest[node]).toBe(fullContents);
    // A node another object holds takes no chest.
    const other = { ...CHEST, chest: { name: 'tree', stands: false, full: false } };
    expect(() =>
      commitRecipe(model, createHistory(), chestReward(model, null, other, NAMES, PEOPLE)),
    ).toThrow();
  });
});
