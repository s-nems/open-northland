import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type Objective, objective } from '../../../src/rules/recipes/objective.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Cel do wykonania', rule: 'Cel', page: 'Cel spełniony' };
const NOTHING_AFTER = { next: null, page: null };
const GOODS: Objective = {
  player: 0,
  text: 'Zgromadź 50 × Drewno w wiosce',
  active: true,
  ask: { kind: 'goods', good: 'wood', amount: 50, area: { held: 'a1' } },
  reward: { kind: 'goods', good: 'gold', amount: 20 },
  after: { next: null, page: { held: 'pg1' } },
};

/** The rules fixture with rule `r2`, off at the start, listed in the mission objectives. */
const withNextGoal = () => {
  const script = rulesScript();
  return ScriptDocument.parse({
    ...script,
    folders: script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, goalText: 't1' } : rule)),
    })),
  });
};

describe('„Cel do wykonania”', () => {
  it('lists the objective with its text and gives the reward, then the page, once the goods lie in the area', () => {
    const { model } = openWithScript(rulesScript());
    const { script, strings } = swapped(model, objective(model, null, GOODS, NAMES));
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

  it('asks a building, people or a place reached, rewarding with men, an unlock or a revealed area', () => {
    const { model } = openWithScript(rulesScript());
    const asked = (values: Partial<Objective>) => {
      const written = objective(model, null, { ...GOODS, after: NOTHING_AFTER, ...values }, NAMES);
      return swapped(model, written).script.folders.at(-1)?.rules[0];
    };
    const built = asked({
      ask: { kind: 'build', houseType: 'house', amount: 2 },
      reward: { kind: 'unlock', tribe: 'viking', thing: { kind: 'job', job: 'druid' } },
    });
    expect([built?.conditions, built?.actions]).toEqual([
      [{ op: 'BuildHouses', player: 0, houseType: 'house', amount: 2, buildings: 'untagged' }],
      [
        { op: 'AllowJob', player: 0, tribe: 'viking', job: 'druid' },
        { op: 'EnableJob', player: 0, tribe: 'viking', job: 'druid' },
      ],
    ]);
    const people = asked({
      ask: { kind: 'people', amount: 30 },
      reward: {
        kind: 'units',
        tribe: 'viking',
        job: 'soldier',
        amount: 4,
        point: { place: { kind: 'point', hx: 3, hy: 4 }, label: 'Brama' },
      },
    });
    expect(people?.actions[0]).toMatchObject({ op: 'SetHumanX', job: 'soldier', amount: 4 });
    const reached = asked({
      ask: { kind: 'reached', who: { group: { held: 'g1' } }, area: { held: 'a1' } },
      reward: { kind: 'reveal', area: 'wholeMap' },
    });
    expect([reached?.conditions, reached?.actions]).toEqual([
      [{ op: 'FindPosByHumans', people: 'g1', area: 'a1' }],
      [{ op: 'ExploreArea', player: 0, area: 'wholeMap' }],
    ]);
  });

  it('asks a tribute paid, a player defeated, a player met or a group killed, the reward optional', () => {
    const { model } = openWithScript(rulesScript());
    const asks = [
      { kind: 'tribute', tribute: 'tr1' },
      { kind: 'defeated', player: 2 },
      { kind: 'met', player: 0, other: 1 },
      { kind: 'died', people: { held: 'g1' } },
    ] as const;
    const conditions = asks.map((ask) => {
      const written = objective(model, null, { ...GOODS, ask, reward: null, after: NOTHING_AFTER }, NAMES);
      const rule = swapped(model, written).script.folders.at(-1)?.rules[0];
      expect(rule?.actions).toEqual([]);
      return rule?.conditions;
    });
    expect(conditions).toEqual([
      [{ op: 'PayTribute', tribute: 'tr1' }],
      [{ op: 'PlayerDied', player: 2 }],
      [{ op: 'PlayerSeen', player: 0, otherPlayer: 1 }],
      [{ op: 'HumansDied', people: 'g1' }],
    ]);
  });

  it('waits off the start for another rule, out of the list until shown, and switches the next goal on', () => {
    const { model } = openWithScript(withNextGoal());
    const values: Objective = { ...GOODS, active: false, reward: null, after: { next: 'r2', page: null } };
    const { script, strings } = swapped(model, objective(model, null, values, NAMES));
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      active: false,
      visible: false,
      actions: [
        { op: 'ActivateMission', rule: 'r2' },
        { op: 'SetVisible', rule: 'r2', flag: true },
      ],
    });
    expect(strings.texts[rule?.goalText ?? 't0']).toEqual({ pol: GOODS.text });
    // Without a text the objective stays out of the mission book.
    const hidden = objective(model, null, { ...values, text: ' ', active: true }, NAMES);
    const [quiet] = swapped(model, hidden).script.folders.at(-1)?.rules ?? [];
    expect([quiet?.visible, quiet?.goalText]).toEqual([false, undefined]);
    // A next goal that is on at the start no longer fits.
    expect(objective(model, null, { ...values, after: { next: 'r1', page: null } }, NAMES).refused).toBe(
      'unfit',
    );
  });
});
