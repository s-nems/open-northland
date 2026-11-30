import type { GoalLine, ResultLine, Rule, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { moveActionRow, moveCondition, movedConditions } from '../../../src/rules/script/moves.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';

const died: GoalLine = { op: 'PlayerDied', player: 2 };
const always: GoalLine = { op: 'True' };
const pause: GoalLine = { op: 'TimeGone', seconds: 60 };
const won: ResultLine = { op: 'MissionWon', player: 0 };
const people: ResultLine = {
  op: 'SetHumanX',
  player: 0,
  tribe: 'viking',
  job: 'soldier_sword_short',
  point: 'p1',
  people: 'g9',
  amount: 10,
  behaviour: 0,
} as ResultLine;
const mead = { op: 'EquipHumans', people: 'g9', good: 'mead' } as ResultLine;

/** A repeating rule whose every condition must hold, with `conditions`. */
const repeating = (conditions: readonly GoalLine[]): Rule => ({
  ...ruleOf(rulesScript(), 'r3'),
  conditions: [...conditions],
});
const ops = (lines: readonly { readonly op: string }[] | null) => lines?.map((line) => line.op) ?? null;

describe('moving a condition within its rule', () => {
  it('moves it to the place it is dropped at, counted without it, as one named step', () => {
    const script = withRule(rulesScript(), 'r4', (rule) => ({ ...rule, conditions: [always, died, pause] }));
    const edit = moveCondition(script, 'r4', 0, 2);
    expect(ops(edit === null ? null : ruleOf(edit.script, 'r4').conditions)).toEqual([
      'PlayerDied',
      'TimeGone',
      'True',
    ]);
    expect(edit?.at).toBe(2);
    expect(edit?.step.key).toBe('rules.steps.moveCondition');
    expect(moveCondition(script, 'r4', 1, 1)).toBe(null);
  });

  it('keeps the pause of a repeating rule last and its interval from becoming the pause', () => {
    // The pause neither moves nor lets a line past it.
    expect(movedConditions(repeating([died, always, pause]), 2, 0)).toBe(null);
    expect(movedConditions(repeating([died, always, pause]), 0, 2)).toBe(null);
    expect(ops(movedConditions(repeating([died, always, pause]), 0, 1))).toEqual([
      'True',
      'PlayerDied',
      'TimeGone',
    ]);
    // The interval stays one: it never lands last, and no line leaves it last.
    expect(movedConditions(repeating([pause, died, always]), 0, 2)).toBe(null);
    expect(movedConditions(repeating([died, pause, always]), 2, 0)).toBe(null);
    expect(ops(movedConditions(repeating([pause, died, always]), 0, 1))).toEqual([
      'PlayerDied',
      'TimeGone',
      'True',
    ]);
    // A rule that fires once has no pause to keep.
    expect(ops(movedConditions({ ...ruleOf(rulesScript(), 'r4'), conditions: [died, pause] }, 1, 0))).toEqual(
      ['TimeGone', 'PlayerDied'],
    );
  });
});

describe('moving an action row within its rule', () => {
  /** Rule `r4` running `actions`, group `g9` given by its people line alone. */
  const withActions = (actions: readonly ResultLine[]): ScriptDocument => {
    const script = rulesScript();
    const grouped = { ...script, groups: [...script.groups, { id: 'g9', kind: 'people', number: 9 }] };
    return withRule(grouped as ScriptDocument, 'r4', (rule) => ({ ...rule, actions: [...actions] }));
  };

  it('moves people with their equipment whole, to a place among the other rows', () => {
    const script = withActions([people, mead, won]);
    const down = moveActionRow(script, 'r4', 0, 1);
    expect(ops(down === null ? null : ruleOf(down.script, 'r4').actions)).toEqual([
      'MissionWon',
      'SetHumanX',
      'EquipHumans',
    ]);
    expect(down?.at).toBe(1);
    const up = moveActionRow(script, 'r4', 2, 0);
    expect(ops(up === null ? null : ruleOf(up.script, 'r4').actions)).toEqual([
      'MissionWon',
      'SetHumanX',
      'EquipHumans',
    ]);
    expect(up?.at).toBe(0);
    expect(moveActionRow(script, 'r4', 0, 0)).toBe(null);
  });
});
