import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { NO_OBJECT } from '../../../src/model/index.js';
import { type ChestReward, chestReward, EMPTY_CHEST } from '../../../src/rules/recipes/chest.js';
import { commitRecipe } from '../../../src/rules/recipes/commit.js';
import { CHEST_WATCH_RANGE } from '../../../src/rules/script/chests.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

const NAMES = { folder: 'Skrzynia', rule: 'Skrzynia otwarta', page: 'Skrzynia', place: 'Skrzynia' };
const CHEST: ChestReward = {
  at: { hx: 2, hy: 2 },
  lays: 'chest wooden',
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
    commitRecipe(model, history, chestReward(model, null, CHEST, NAMES));
    const { script, terrain } = model.main;
    const [area, point] = script.places.slice(before.places.length);
    expect(area).toMatchObject({ kind: 'area', hx: 2, hy: 2, range: CHEST_WATCH_RANGE, label: 'Skrzynia' });
    expect(script.folders.at(-1)?.rules[0]).toMatchObject({
      active: true,
      require: 'none',
      conditions: [{ op: 'ChestNearPos', area: area?.id }],
      actions: [
        {
          op: 'SetVehicle',
          player: 0,
          tribe: 'viking',
          vehicleType: 'catapult',
          point: point?.id,
          vehicles: 'untagged',
          withCaptain: true,
        },
        { op: 'PlayCutscene', page: 'pg1', replay: false },
      ],
    });
    const node = 2 * terrain.width * 2 + 2;
    expect(terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT]).toBe('chest wooden');
    expect(terrain.lanes.objectLevel[node]).toBe(EMPTY_CHEST);
    history.undo();
    expect(model.main.script).toBe(before);
    expect(model.main.terrain.lanes.objectType[node]).toBe(NO_OBJECT);
  });

  it('lays nothing beside a chest that stands, and refuses a node another object took', () => {
    const { model } = openWithScript(rulesScript());
    const written = chestReward(
      model,
      null,
      { ...CHEST, lays: null, reward: { kind: 'goods', good: 'gold', amount: 50 } },
      NAMES,
    );
    expect(written.objects).toBeUndefined();
    const laid = chestReward(model, null, CHEST, NAMES);
    commitRecipe(model, createHistory(), laid);
    expect(() => commitRecipe(model, createHistory(), chestReward(model, null, CHEST, NAMES))).toThrow();
  });
});
