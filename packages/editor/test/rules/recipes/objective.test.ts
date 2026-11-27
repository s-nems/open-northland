import { describe, expect, it } from 'vitest';
import { objectiveWithReward } from '../../../src/rules/recipes/objective.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Cel z nagrodą', rule: 'Cel', page: 'Cel spełniony' };

describe('„Cel z nagrodą”', () => {
  it('lists the objective with its text and gives the reward, then the page, once the goods lie in the area', () => {
    const { model } = openWithScript(rulesScript());
    const written = objectiveWithReward(
      model,
      null,
      {
        player: 0,
        text: 'Zgromadź 50 × Drewno w wiosce',
        ask: { kind: 'goods', good: 'wood', amount: 50, area: { held: 'a1' } },
        reward: { kind: 'goods', good: 'gold', amount: 20 },
        page: { held: 'pg1' },
      },
      NAMES,
    );
    const { script, strings } = swapped(model, written);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toEqual({
      id: 'r6',
      label: 'Cel',
      active: true,
      visible: true,
      goalText: rule?.goalText,
      require: 'all',
      conditions: [{ op: 'NumberOfGoodsInArea', player: 0, good: 'wood', amount: 50, area: 'a1' }],
      actions: [
        { op: 'AddGoodsToAnyStock', player: 0, good: 'gold', amount: 20 },
        { op: 'PlayCutscene', page: 'pg1', replay: false },
      ],
    });
    expect(strings.texts[rule?.goalText ?? 't0']).toEqual({ pol: 'Zgromadź 50 × Drewno w wiosce' });
  });

  it('asks for a building or people and rewards with men, an unlock or a revealed area', () => {
    const { model } = openWithScript(rulesScript());
    const build = objectiveWithReward(
      model,
      null,
      {
        player: 0,
        text: 'Zbuduj dwa domy',
        ask: { kind: 'build', houseType: 'house', amount: 2 },
        reward: { kind: 'unlock', tribe: 'viking', houseType: 'school' },
        page: null,
      },
      NAMES,
    );
    const [built] = swapped(model, build).script.folders.at(-1)?.rules ?? [];
    expect(built?.conditions).toEqual([
      { op: 'BuildHouses', player: 0, houseType: 'house', amount: 2, buildings: 'untagged' },
    ]);
    expect(built?.actions).toEqual([
      { op: 'AllowHouse', player: 0, tribe: 'viking', houseType: 'school' },
      { op: 'EnableHouse', player: 0, tribe: 'viking', houseType: 'school' },
    ]);
    const people = objectiveWithReward(
      model,
      null,
      {
        player: 0,
        text: 'Miej 30 mieszkańców',
        ask: { kind: 'people', amount: 30 },
        reward: {
          kind: 'units',
          tribe: 'viking',
          job: 'soldier',
          amount: 4,
          point: { place: { kind: 'point', hx: 3, hy: 4 }, label: 'Brama' },
        },
        page: null,
      },
      NAMES,
    );
    const { script } = swapped(model, people);
    const point = script.places.at(-1);
    expect(script.folders.at(-1)?.rules[0]?.actions).toEqual([
      {
        op: 'SetHumanX',
        player: 0,
        tribe: 'viking',
        job: 'soldier',
        point: point?.id,
        people: 'untagged',
        behaviour: 0,
        amount: 4,
      },
    ]);
    const reach = objectiveWithReward(
      model,
      null,
      {
        player: 0,
        text: 'Dotrzyj do wioski',
        ask: { kind: 'reach', area: { held: 'a1' } },
        reward: { kind: 'reveal', area: { held: 'a2' } },
        page: null,
      },
      NAMES,
    );
    const [reached] = swapped(model, reach).script.folders.at(-1)?.rules ?? [];
    expect([reached?.conditions, reached?.actions]).toEqual([
      [{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }],
      [{ op: 'ExploreArea', player: 0, area: 'a2' }],
    ]);
  });
});
