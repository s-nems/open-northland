import {
  ActionLine,
  type ConditionLine,
  MAX_RULE_LINES,
  type Rule,
  ScriptDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import { commitScriptEdit } from '../../../src/rules/script/edit.js';
import {
  lineTransferRefused,
  moveActionRow,
  moveCondition,
  movedConditions,
  moveLineToRule,
} from '../../../src/rules/script/moves.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { SAVE_STAMP } from '../../support/save-stamps.js';

const died: ConditionLine = { kind: 'seatDefeated', seat: 2 };
const always: ConditionLine = { kind: 'always' };
const pause: ConditionLine = { kind: 'timePassed', seconds: 60 };
const won: ActionLine = { kind: 'winMatch', seat: 0 };
const people = ActionLine.parse({
  kind: 'spawnPeople',
  seat: 0,
  figure: { profession: 'soldier', weapon: 'sword_short' },
  point: 'p1',
  into: 'gp9',
  count: 10,
  behavior: [],
});
const mead = ActionLine.parse({ kind: 'equipPeople', people: 'gp9', good: 'mead' });

/** A repeating rule whose every condition must hold, with `conditions`. */
const repeating = (conditions: readonly ConditionLine[]): Rule => ({
  ...ruleOf(rulesScript(), 'r3'),
  conditions: [...conditions],
});
const kinds = (lines: readonly { readonly kind: string }[] | null) => lines?.map((line) => line.kind) ?? null;

describe('moving a condition within its rule', () => {
  it('moves it to the place it is dropped at, counted without it, as one named step', () => {
    const script = withRule(rulesScript(), 'r4', (rule) => ({ ...rule, conditions: [always, died, pause] }));
    const edit = moveCondition(script, 'r4', 0, 2);
    expect(kinds(edit === null ? null : ruleOf(edit.script, 'r4').conditions)).toEqual([
      'seatDefeated',
      'timePassed',
      'always',
    ]);
    expect(edit?.at).toBe(2);
    expect(edit?.step.key).toBe('rules.steps.moveCondition');
    expect(moveCondition(script, 'r4', 1, 1)).toBe(null);
  });

  it('keeps the pause of a repeating rule last and its interval from becoming the pause', () => {
    // The pause neither moves nor lets a line past it.
    expect(movedConditions(repeating([died, always, pause]), 2, 0)).toBe(null);
    expect(movedConditions(repeating([died, always, pause]), 0, 2)).toBe(null);
    expect(kinds(movedConditions(repeating([died, always, pause]), 0, 1))).toEqual([
      'always',
      'seatDefeated',
      'timePassed',
    ]);
    // The interval stays one: it never lands last, and no line leaves it last.
    expect(movedConditions(repeating([pause, died, always]), 0, 2)).toBe(null);
    expect(movedConditions(repeating([died, pause, always]), 2, 0)).toBe(null);
    expect(kinds(movedConditions(repeating([pause, died, always]), 0, 1))).toEqual([
      'seatDefeated',
      'timePassed',
      'always',
    ]);
    // A rule that fires once has no pause to keep.
    expect(
      kinds(movedConditions({ ...ruleOf(rulesScript(), 'r4'), conditions: [died, pause] }, 1, 0)),
    ).toEqual(['timePassed', 'seatDefeated']);
  });
});

/** Rule `r4` running `actions`, group `g9` given by its people line alone. */
function withActions(actions: readonly ActionLine[]): ScriptDocument {
  const script = rulesScript();
  const grouped = ScriptDocument.parse({
    ...script,
    groups: [...script.groups, { id: 'gp9', kind: 'people' }],
  });
  return withRule(grouped, 'r4', (rule) => ({ ...rule, actions: [...actions] }));
}

describe('moving an action row within its rule', () => {
  it('moves people with their equipment whole, to a place among the other rows', () => {
    const script = withActions([people, mead, won]);
    const down = moveActionRow(script, 'r4', 0, 1);
    expect(kinds(down === null ? null : ruleOf(down.script, 'r4').actions)).toEqual([
      'winMatch',
      'spawnPeople',
      'equipPeople',
    ]);
    expect(down?.at).toBe(1);
    const up = moveActionRow(script, 'r4', 2, 0);
    expect(kinds(up === null ? null : ruleOf(up.script, 'r4').actions)).toEqual([
      'winMatch',
      'spawnPeople',
      'equipPeople',
    ]);
    expect(up?.at).toBe(0);
    expect(moveActionRow(script, 'r4', 0, 0)).toBe(null);
  });
});

describe('moving a line to another rule', () => {
  it('moves an action row whole to the end of the other rule, as one step an undo takes back exactly', () => {
    const script = withActions([people, mead, won]);
    const { model, stored } = openWithScript(script);
    const history = createHistory();
    const edit = moveLineToRule(model.main.script, 'r4', 'actions', 0, 'r1');
    expect(edit.refused).toBe(null);
    expect(edit.step.key).toBe('rules.steps.actionToRule');
    expect(kinds(ruleOf(edit.script, 'r4').actions)).toEqual(['winMatch']);
    expect(kinds(ruleOf(edit.script, 'r1').actions)).toEqual([
      'showPage',
      'revealArea',
      'switchOnRule',
      'spawnPeople',
      'equipPeople',
    ]);
    commitScriptEdit(model, history, edit);
    expect(model.main.script).toBe(edit.script);
    history.undo();
    expect(model.main.script).toBe(script);
    expect(saveDocuments(model, model.edited(0), stored, SAVE_STAMP).writes).toEqual([]);
  });

  it('puts a condition before the pause the other rule keeps last', () => {
    const edit = moveLineToRule(rulesScript(), 'r4', 'conditions', 0, 'r3');
    expect(edit.step.key).toBe('rules.steps.conditionToRule');
    expect(ruleOf(edit.script, 'r4').conditions).toEqual([]);
    expect(kinds(ruleOf(edit.script, 'r3').conditions)).toEqual([
      'seatDefeated',
      'ruleLastHeld',
      'timePassed',
    ]);
  });

  it('makes a time the interval of a repeating rule nothing paced, as adding it there does', () => {
    const script = withRule(
      withRule(rulesScript(), 'r4', (rule) => ({ ...rule, conditions: [pause] })),
      'r1',
      (rule) => ({ ...rule, repeat: true }),
    );
    const edit = moveLineToRule(script, 'r4', 'conditions', 0, 'r1');
    expect(edit.refused).toBe(null);
    expect(kinds(ruleOf(edit.script, 'r1').conditions)).toEqual(['timePassed', 'always']);
  });

  it('refuses the rule it is in, a full list, and a time that would change how often a rule repeats', () => {
    const script = rulesScript();
    expect(lineTransferRefused(script, 'r4', 'conditions', 0, 'r4')).toBe('sameRule');
    // The pause of a repeating rule leaves it unpaced; a time joins a repeating rule as its pause.
    expect(lineTransferRefused(script, 'r3', 'conditions', 1, 'r4')).toBe('pace');
    const timed = withRule(script, 'r4', (rule) => ({ ...rule, conditions: [pause] }));
    expect(lineTransferRefused(timed, 'r4', 'conditions', 0, 'r3')).toBe('pace');
    expect(lineTransferRefused(timed, 'r4', 'conditions', 0, 'r1')).toBe(null);
    const full = withRule(script, 'r1', (rule) => ({
      ...rule,
      conditions: Array.from({ length: MAX_RULE_LINES }, () => ({ kind: 'always' as const })),
      actions: Array.from({ length: MAX_RULE_LINES }, () => won),
    }));
    expect(lineTransferRefused(full, 'r4', 'actions', 0, 'r1')).toBe('listFull');
    expect(lineTransferRefused(full, 'r4', 'conditions', 0, 'r1')).toBe('listFull');
    const refused = moveLineToRule(full, 'r4', 'actions', 0, 'r1');
    expect(refused.script).toBe(full);
  });
});
