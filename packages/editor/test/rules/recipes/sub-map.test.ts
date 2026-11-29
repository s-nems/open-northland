import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { commitRecipe } from '../../../src/rules/recipes/commit.js';
import { subMapTrip } from '../../../src/rules/recipes/sub-map.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';

const NAMES = { folder: 'Mapa podrzędna', enter: 'Wejście', leave: 'Powrót' };

describe('„Wejście do mapy podrzędnej”', () => {
  it('starts the sub-map once someone reaches the entrance, and returns once the seat reaches its exit there', () => {
    const { model } = openWithScript(rulesScript());
    const sub = model.subMaps.get(SUB_MAP);
    if (sub === undefined) throw new Error('the fixture holds a sub-map');
    model.setDocument(
      SUB_MAP,
      'script',
      { ...sub.script, places: [{ id: 'a1', kind: 'area', hx: 2, hy: 2, range: 3 }] },
      ['rules'],
    );
    const values = {
      who: { seat: 0 },
      entrance: { held: 'a1' },
      subMap: SUB_MAP,
      player: 0,
      exit: 'a1',
    } as const;
    const written = subMapTrip(model, null, values, NAMES);
    const before = { main: model.main.script, sub: model.subMaps.get(SUB_MAP)?.script };
    const history = createHistory();
    commitRecipe(model, history, written);
    expect(model.main.script.folders.at(-1)?.rules[0]).toMatchObject({
      label: 'Wejście',
      active: true,
      conditions: [{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }],
      actions: [{ op: 'StartSubMission', map: SUB_MAP }],
    });
    expect(model.subMaps.get(SUB_MAP)?.script.folders.at(-1)?.rules[0]).toMatchObject({
      label: 'Powrót',
      active: true,
      conditions: [{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }],
      actions: [{ op: 'EndSubMission' }],
    });
    // Both maps' rules are one step.
    history.undo();
    expect({ main: model.main.script, sub: model.subMaps.get(SUB_MAP)?.script }).toEqual(before);
    expect(model.main.script).toBe(before.main);
    expect(model.subMaps.get(SUB_MAP)?.script).toBe(before.sub);
  });

  it('refuses an exit the sub-map no longer holds and a sub-map that starts itself', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      who: { seat: 0 },
      entrance: { held: 'a1' },
      subMap: SUB_MAP,
      player: 0,
      exit: 'a9',
    } as const;
    expect(subMapTrip(model, null, values, NAMES).refused).toBe('gone');
    expect(() => subMapTrip(model, SUB_MAP, values, NAMES)).toThrow(RangeError);
  });
});
