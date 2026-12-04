import { ActionLine } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { blankResult } from '../../../src/rules/script/blank.js';
import {
  addShortcut,
  deleteLine,
  moveAction,
  setLine,
  setShortcut,
} from '../../../src/rules/script/lines.js';
import { NO_OWN_GROUPS } from '../../../src/rules/script/people.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const stance = (player: number, otherPlayer: number, state: 'friend' | 'enemy' = 'friend'): ActionLine => ({
  kind: 'setStance',
  from: player,
  to: otherPlayer,
  stance: state,
});
const allow: ActionLine = { kind: 'allowHouseType', seat: 1, tribe: 'viking', houseType: 'barracks' };
const enable: ActionLine = { ...allow, kind: 'discoverHouseType' };
const won: ActionLine = { kind: 'winMatch', seat: 0 };

/** The rows of `actions`, each as its first line's index, its line count and the shortcut it makes. */
const rows = (actions: readonly ActionLine[]) =>
  actionRows(actions, NO_OWN_GROUPS).map(({ index, count, shortcut }) => [index, count, shortcut]);

/** The fixture with rule `r4` running `actions`. */
const withActions = (actions: ActionLine[]) =>
  withRule(rulesScript(), 'r4', (rule) => ({ ...rule, actions }));
const actionsOf = (script: ReturnType<typeof rulesScript>) => ruleOf(script, 'r4').actions;

describe('shortcuts', () => {
  it('reads two adjacent attitude lines of a pair the other way round as one „w obie strony” row', () => {
    expect(rows([stance(0, 2), stance(2, 0)])).toEqual([[0, 2, 'bothWays']]);
    expect(rows([won, stance(2, 0), stance(0, 2), won])).toEqual([
      [0, 1, null],
      [1, 2, 'bothWays'],
      [3, 1, null],
    ]);
  });

  it('reads any other pair of attitude lines as two', () => {
    expect(rows([stance(0, 2), stance(2, 0, 'enemy')])).toEqual([
      [0, 1, 'bothWays'],
      [1, 1, 'bothWays'],
    ]);
    expect(rows([stance(0, 2), stance(0, 2)]).map(([, count]) => count)).toEqual([1, 1]);
    expect(rows([stance(0, 2), won, stance(2, 0)]).map(([, count]) => count)).toEqual([1, 1, 1]);
    expect(rows([stance(0, 2), stance(2, 1)]).map(([, count]) => count)).toEqual([1, 1]);
  });

  it('pairs the first two of three attitude lines that answer each other', () => {
    expect(rows([stance(0, 2), stance(2, 0), stance(0, 2)])).toEqual([
      [0, 2, 'bothWays'],
      [2, 1, 'bothWays'],
    ]);
  });

  it('reads a map ban lifted and its discovery given, for one seat, tribe and name, as one unlock row', () => {
    expect(rows([allow, enable])).toEqual([[0, 2, 'unlockHouse']]);
    expect(rows([enable, allow]).map(([, count]) => count)).toEqual([1, 1]);
    expect(rows([allow, { ...enable, tribe: 'frank' }]).map(([, count]) => count)).toEqual([1, 1]);
    expect(rows([allow, { ...enable, seat: 2 }]).map(([, count]) => count)).toEqual([1, 1]);
    const job: ActionLine = { kind: 'allowProfession', seat: 1, figure: { profession: 'carrier' } };
    expect(rows([job, { ...job, kind: 'discoverProfession' }])).toEqual([[0, 2, 'unlockJob']]);
    const other: ActionLine = { ...job, kind: 'discoverProfession', figure: { profession: 'scout' } };
    expect(rows([job, other]).map(([, count]) => count)).toEqual([1, 1]);
  });

  it('writes a shortcut as its two lines, blank ones reading as the shortcut too', () => {
    const edit = addShortcut(rulesScript(), 'r4', 'bothWays', stance(0, 2));
    expect(actionsOf(edit.script)).toEqual([won, stance(0, 2), stance(2, 0)]);
    expect(edit.step.key).toBe('rules.steps.newAction');
    const blank = addShortcut(rulesScript(), 'r4', 'unlockGood', blankResult('allowGood'));
    expect(rows(actionsOf(blank.script)).at(-1)).toEqual([1, 2, 'unlockGood']);
    expect(() => addShortcut(rulesScript(), 'r4', 'bothWays', allow)).toThrow('setStance');
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('changes both lines of a shortcut row from its first', () => {
    const script = withActions([won, stance(0, 2), stance(2, 0)]);
    const edit = setLine(script, 'r4', 1, { list: 'actions', line: stance(0, 1, 'enemy') });
    expect(actionsOf(edit.script)).toEqual([won, stance(0, 1, 'enemy'), stance(1, 0, 'enemy')]);
    expect(edit.step.key).toBe('rules.steps.changeAction');
    expect(() => setLine(script, 'r4', 2, { list: 'actions', line: stance(0, 1) })).toThrow(RangeError);
  });

  it('switches a shortcut off down to its first line and on again to the two lines it was', () => {
    const script = withActions([stance(0, 2), stance(2, 0), won]);
    const off = setShortcut(script, 'r4', 0, false);
    expect(actionsOf(off.script)).toEqual([stance(0, 2), won]);
    expect(off.step.key).toBe('rules.steps.bothWays');
    const on = setShortcut(off.script, 'r4', 0, true);
    expect(actionsOf(on.script)).toEqual(actionsOf(script));
    expect(setShortcut(script, 'r4', 0, true).script).toBe(script);
    const unlock = setShortcut(withActions([allow]), 'r4', 0, true);
    expect(actionsOf(unlock.script)).toEqual([allow, enable]);
    expect(unlock.step.key).toBe('rules.steps.unlock');
    expect(() => setShortcut(script, 'r4', 2, true)).toThrow('starts no shortcut');
  });

  it('switches a row to another kind of its family whole: a pair to the pair the new kind starts', () => {
    const job: ActionLine = { kind: 'allowProfession', seat: 1, figure: null };
    const unlocked = setLine(withActions([allow, enable, won]), 'r4', 0, { list: 'actions', line: job });
    expect(actionsOf(unlocked.script)).toEqual([job, { ...job, kind: 'discoverProfession' }, won]);
    expect(unlocked.step.key).toBe('rules.steps.changeAction');
    const people = ActionLine.parse({ ...blankResult('spawnPeople'), seat: 0, into: 'gp9', count: 3 });
    const mead = ActionLine.parse({ kind: 'equipPeople', people: 'gp9', good: 'mead' });
    const animal = blankResult('spawnAnimal');
    const switched = setLine(withActions([people, mead, won]), 'r4', 0, { list: 'actions', line: animal });
    expect(actionsOf(switched.script)).toEqual([animal, won]);
    expect(() => setLine(withActions([won]), 'r4', 0, { list: 'actions', line: allow })).toThrow(
      'cannot become',
    );
  });

  it('deletes and moves a shortcut row as one action', () => {
    const script = withActions([won, stance(0, 2), stance(2, 0), allow]);
    expect(actionsOf(deleteLine(script, 'r4', 'actions', 1).script)).toEqual([won, allow]);
    expect(actionsOf(moveAction(script, 'r4', 1, 0).script)).toEqual([
      stance(0, 2),
      stance(2, 0),
      won,
      allow,
    ]);
    expect(actionsOf(moveAction(script, 'r4', 1, 2).script)).toEqual([
      won,
      allow,
      stance(0, 2),
      stance(2, 0),
    ]);
    expect(actionsOf(moveAction(script, 'r4', 3, 1).script)).toEqual([
      won,
      allow,
      stance(0, 2),
      stance(2, 0),
    ]);
    // A line moved between the two lines of a shortcut would split it.
    expect(() => moveAction(script, 'r4', 3, 2)).toThrow(RangeError);
    expect(() => deleteLine(script, 'r4', 'actions', 2)).toThrow(RangeError);
  });
});
