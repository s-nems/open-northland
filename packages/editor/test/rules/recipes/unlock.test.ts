import { describe, expect, it } from 'vitest';
import { unlock } from '../../../src/rules/recipes/unlock.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Odblokuj', rule: 'Odblokowanie', page: 'Odblokowanie' };

describe('„Odblokuj budynek, zawód lub wyrób”', () => {
  it('lifts the map ban and gives the discovery of a building, a profession or a product', () => {
    const { model } = openWithScript(rulesScript());
    const trigger = { kind: 'time', seconds: 300 } as const;
    const lines = (thing: Parameters<typeof unlock>[2]['thing']) => {
      const written = unlock(model, null, { player: 0, tribe: 'viking', thing, trigger, page: null }, NAMES);
      return swapped(model, written).script.folders.at(-1)?.rules[0];
    };
    expect(lines({ kind: 'house', houseType: 'school' })).toMatchObject({
      active: true,
      conditions: [{ op: 'TimeGone', seconds: 300 }],
      actions: [
        { op: 'AllowHouse', player: 0, tribe: 'viking', houseType: 'school' },
        { op: 'EnableHouse', player: 0, tribe: 'viking', houseType: 'school' },
      ],
    });
    expect(lines({ kind: 'job', job: 'smith' })?.actions).toEqual([
      { op: 'AllowJob', player: 0, tribe: 'viking', job: 'smith' },
      { op: 'EnableJob', player: 0, tribe: 'viking', job: 'smith' },
    ]);
    expect(lines({ kind: 'good', good: 'sword' })?.actions).toEqual([
      { op: 'AllowGood', player: 0, tribe: 'viking', good: 'sword' },
      { op: 'EnableGood', player: 0, tribe: 'viking', good: 'sword' },
    ]);
  });

  it('unlocks once a group reached an area and shows the page', () => {
    const { model } = openWithScript(rulesScript());
    const written = unlock(
      model,
      null,
      {
        player: 0,
        tribe: 'frank',
        thing: { kind: 'house', houseType: 'school' },
        trigger: { kind: 'reached', who: { group: { held: 'g1' } }, area: { held: 'a1' } },
        page: { held: 'pg1' },
      },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect([rule?.conditions, rule?.actions.at(-1)]).toEqual([
      [{ op: 'FindPosByHumans', people: 'g1', area: 'a1' }],
      { op: 'PlayCutscene', page: 'pg1', replay: false },
    ]);
  });
});
