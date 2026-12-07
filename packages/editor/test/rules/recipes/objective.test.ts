import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type Objective, objective } from '../../../src/rules/recipes/objective.js';
import { PEOPLE } from '../../fixtures/people.js';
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
      rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, objective: 't1' } : rule)),
    })),
  });
};

describe('„Cel do wykonania”', () => {
  it('lists the objective with its text and gives the reward, then the page, once the goods lie in the area', () => {
    const { model } = openWithScript(rulesScript());
    const { script, texts } = swapped(model, objective(model, null, GOODS, NAMES, PEOPLE));
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toEqual({
      id: 'r6',
      label: 'Cel',
      active: true,
      visible: true,
      objective: rule?.objective,
      require: 'all',
      conditions: [{ kind: 'goodsAmountInArea', seat: 0, good: 'wood', amount: 50, area: 'a1' }],
      actions: [
        { kind: 'addGoodsToStock', seat: 0, good: 'gold', amount: 20 },
        { kind: 'showPage', page: 'pg1', current: false },
      ],
    });
    expect(texts.texts[rule?.objective ?? 't0']).toEqual({ pol: 'Zgromadź 50 × Drewno w wiosce' });
  });

  it('asks a building, people or a place reached, rewarding with men, an unlock or a revealed area', () => {
    const { model } = openWithScript(rulesScript());
    const asked = (values: Partial<Objective>) => {
      const written = objective(model, null, { ...GOODS, after: NOTHING_AFTER, ...values }, NAMES, PEOPLE);
      return swapped(model, written).script.folders.at(-1)?.rules[0];
    };
    const built = asked({
      ask: { kind: 'build', houseType: 'house', amount: 2 },
      reward: { kind: 'unlock', tribe: 'viking', thing: { kind: 'job', job: 'druid' } },
    });
    expect([built?.conditions, built?.actions]).toEqual([
      [{ kind: 'buildingCount', seat: 0, houseType: 'house', count: 2, into: 'keep' }],
      [
        { kind: 'allowProfession', seat: 0, figure: { profession: 'druid' } },
        { kind: 'discoverProfession', seat: 0, figure: { profession: 'druid' } },
      ],
    ]);
    // A soldier class unlocks the soldier's one job, which no weapon names.
    const soldiers = asked({
      reward: { kind: 'unlock', tribe: 'viking', thing: { kind: 'job', job: 'soldier_sword_short' } },
    });
    expect(soldiers?.actions.slice(0, 2)).toEqual([
      { kind: 'allowProfession', seat: 0, figure: { profession: 'soldier' } },
      { kind: 'discoverProfession', seat: 0, figure: { profession: 'soldier' } },
    ]);
    const people = asked({
      ask: { kind: 'people', amount: 30 },
      reward: {
        kind: 'units',
        tribe: 'frank',
        job: 'soldier_bow_short',
        amount: 4,
        point: { place: { kind: 'point', hx: 3, hy: 4 }, label: 'Brama' },
      },
    });
    // Men of another people than the player's name it, and their class by its weapon.
    expect(people?.actions[0]).toMatchObject({
      kind: 'spawnPeople',
      figure: { tribe: 'frank', profession: 'soldier', weapon: 'bow_short' },
      count: 4,
    });
    const reached = asked({
      ask: { kind: 'reached', who: { group: { held: 'gp200' } }, area: { held: 'a1' } },
      reward: { kind: 'reveal', area: 'wholeMap' },
    });
    expect([reached?.conditions, reached?.actions]).toEqual([
      [{ kind: 'groupInArea', group: 'gp200', area: 'a1' }],
      [{ kind: 'revealArea', seat: 0, area: 'wholeMap' }],
    ]);
  });

  it('asks a tribute paid, a player defeated, a player met or a group killed, the reward optional', () => {
    const { model } = openWithScript(rulesScript());
    const asks = [
      { kind: 'tribute', tribute: 'tr1' },
      { kind: 'defeated', player: 2 },
      { kind: 'met', player: 0, other: 1 },
      { kind: 'died', people: { held: 'gp200' } },
    ] as const;
    const conditions = asks.map((ask) => {
      const written = objective(
        model,
        null,
        { ...GOODS, ask, reward: null, after: NOTHING_AFTER },
        NAMES,
        PEOPLE,
      );
      const rule = swapped(model, written).script.folders.at(-1)?.rules[0];
      expect(rule?.actions).toEqual([]);
      return rule?.conditions;
    });
    expect(conditions).toEqual([
      [{ kind: 'tributePaid', tribute: 'tr1' }],
      [{ kind: 'seatDefeated', seat: 2 }],
      [{ kind: 'seatMet', seer: 0, seen: 1 }],
      [{ kind: 'groupGone', group: 'gp200' }],
    ]);
  });

  it('waits off the start for another rule, out of the list until shown, and switches the next goal on', () => {
    const { model } = openWithScript(withNextGoal());
    const values: Objective = { ...GOODS, active: false, reward: null, after: { next: 'r2', page: null } };
    const { script, texts } = swapped(model, objective(model, null, values, NAMES, PEOPLE));
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      actions: [
        { kind: 'switchOnRule', rule: 'r2' },
        { kind: 'setRuleVisible', rule: 'r2', visible: true },
      ],
    });
    expect(texts.texts[rule?.objective ?? 't0']).toEqual({ pol: GOODS.text });
    // Without a text the objective stays out of the mission book.
    const hidden = objective(model, null, { ...values, text: ' ', active: true }, NAMES, PEOPLE);
    const [quiet] = swapped(model, hidden).script.folders.at(-1)?.rules ?? [];
    expect([quiet?.visible, quiet?.objective]).toEqual([undefined, undefined]);
    // A next goal that is on at the start no longer fits.
    expect(
      objective(model, null, { ...values, after: { next: 'r1', page: null } }, NAMES, PEOPLE).refused,
    ).toBe('unfit');
  });
});
