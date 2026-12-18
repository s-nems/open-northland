import type { ActionLine, ConditionLine } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { blankGoal, blankResult } from '../../../src/rules/script/blank.js';
import {
  addEntry,
  addLine,
  addRuleWith,
  deleteLine,
  moveAction,
  setConditionNegated,
  setLine,
} from '../../../src/rules/script/lines.js';
import { setRequire } from '../../../src/rules/script/repeat.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const time = (seconds: number): ConditionLine => ({ kind: 'timePassed', seconds });
const seen: ConditionLine = { kind: 'seatMet', seer: 0, seen: 2 };
const won: ActionLine = { kind: 'winMatch', seat: 1 };
const dead: ConditionLine = { kind: 'seatDefeated', seat: 2 };
const randomTime: ConditionLine = { kind: 'randomTimePassed', seconds: 120 };

/** The fixture with `r3` repeating on its interval of 5 min. */
const timedRepeating = () =>
  withRule(rulesScript(), 'r3', (rule) => ({ ...rule, conditions: [time(300), dead] }));

describe('rule lines', () => {
  it('starts a new line with its required fields empty and its optional parts at rest', () => {
    expect(blankResult('spawnPeople')).toEqual({
      kind: 'spawnPeople',
      seat: null,
      figure: null,
      point: null,
      into: 'none',
      behavior: [],
      count: 1,
    });
    expect(blankResult('tintArea')).toMatchObject({ landOnly: false });
    expect(blankResult('placeObject')).toMatchObject({ size: 1 });
    expect(blankGoal('personCount')).toMatchObject({ into: 'keep' });
  });

  it('adds a line last, before the pause of a repeating rule', () => {
    const action = addLine(rulesScript(), 'r4', { list: 'actions', line: won });
    expect(ruleOf(action.script, 'r4').actions.at(-1)).toEqual(won);
    expect(action.step.key).toBe('rules.steps.newAction');
    const condition = addLine(rulesScript(), 'r3', { list: 'conditions', line: seen });
    expect(ruleOf(condition.script, 'r3').conditions).toEqual([dead, seen, time(60)]);
    expect(condition.pause).toBeNull();
    expect(canonicalScript(condition.script)).toStrictEqual(condition.script);
  });

  it('makes a rule repeat as it gets a condition that waits for a press, with no pause', () => {
    const pressed = { kind: 'buttonPressed', button: 'bt1', seat: 0 } as const;
    const once = ruleOf(rulesScript(), 'r4');
    expect(once.repeat).toBeUndefined();
    const added = addLine(rulesScript(), 'r4', { list: 'conditions', line: pressed });
    expect(ruleOf(added.script, 'r4')).toMatchObject({
      repeat: true,
      conditions: [...once.conditions, pressed],
    });
    expect(added.pause).toBeNull();
  });

  it('takes its own pause out as a repeating rule gets a press, and puts it back as the press goes', () => {
    const pressed = { kind: 'buttonPressed', button: 'bt1', seat: 0 } as const;
    const added = addLine(rulesScript(), 'r3', { list: 'conditions', line: pressed });
    expect(ruleOf(added.script, 'r3').conditions).toEqual([dead, pressed]);
    expect(added.pause).toBe('removed');
    const gone = deleteLine(added.script, 'r3', 'conditions', 1);
    expect(ruleOf(gone.script, 'r3').conditions).toEqual([dead, time(60)]);
    expect(gone.pause).toBe('added');
  });

  it('leaves a rule where one condition is enough firing once as it gets a press', () => {
    const pressed = { kind: 'buttonPressed', button: 'bt1', seat: 0 } as const;
    const any = setRequire(rulesScript(), 'r4', 'any').script;
    const added = addLine(any, 'r4', { list: 'conditions', line: pressed });
    expect(ruleOf(added.script, 'r4').repeat).toBeUndefined();
  });

  it('takes the pause out of a repeating rule that gets a time, which leads as its interval', () => {
    const edit = addLine(rulesScript(), 'r3', { list: 'conditions', line: time(300) });
    expect(edit.pause).toBe('removed');
    expect(edit.refused).toBeNull();
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([time(300), dead]);
    const random = addLine(rulesScript(), 'r3', { list: 'conditions', line: randomTime });
    expect(random.pause).toBe('removed');
    expect(ruleOf(random.script, 'r3').conditions).toEqual([dead, randomTime]);
  });

  it('refuses a second interval, leaving the script as it was', () => {
    const timed = addLine(rulesScript(), 'r3', { list: 'conditions', line: time(300) }).script;
    const second = addLine(timed, 'r3', { list: 'conditions', line: time(30) });
    expect(second.refused).toBe('oneInterval');
    expect(second.script).toBe(timed);
  });

  it('adds a time to a rule whose conditions need not all hold as a plain condition', () => {
    const any = withRule(rulesScript(), 'r5', (rule) => ({ ...rule, repeat: true }));
    const edit = addLine(any, 'r5', { list: 'conditions', line: time(30) });
    expect(edit.pause).toBeNull();
    expect(ruleOf(edit.script, 'r5').conditions.at(-1)).toEqual(time(30));
  });

  it('puts the pause back when a repeating rule loses its last time, but not when the pause goes', () => {
    const timed = addLine(rulesScript(), 'r3', { list: 'conditions', line: time(300) }).script;
    const lost = deleteLine(timed, 'r3', 'conditions', 0);
    expect(lost.pause).toBe('added');
    expect(ruleOf(lost.script, 'r3').conditions).toEqual([dead, time(60)]);
    const unpaced = deleteLine(rulesScript(), 'r3', 'conditions', 1);
    expect(unpaced.pause).toBe('unpaced');
    expect(ruleOf(unpaced.script, 'r3').conditions).toEqual([dead]);
    expect(deleteLine(rulesScript(), 'r5', 'conditions', 0).pause).toBeNull();
  });

  it('leaves unpaced a repeating rule whose lone pause goes, rather than writing it back', () => {
    const lone = withRule(rulesScript(), 'r3', (rule) => ({ ...rule, conditions: [time(60)] }));
    const edit = deleteLine(lone, 'r3', 'conditions', 0);
    expect(edit.pause).toBe('unpaced');
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([]);
  });

  it('leaves unpaced a repeating rule that loses its last time where not every condition must hold', () => {
    const any = setRequire(timedRepeating(), 'r3', 'any').script;
    const edit = deleteLine(any, 'r3', 'conditions', 0);
    expect(edit.pause).toBe('unpaced');
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([dead]);
  });

  it('deletes an action', () => {
    const edit = deleteLine(rulesScript(), 'r1', 'actions', 1);
    expect(ruleOf(edit.script, 'r1').actions.map((line) => line.kind)).toEqual(['showPage', 'switchOnRule']);
    expect(edit.step.key).toBe('rules.steps.deleteAction');
    expect(edit.pause).toBeNull();
  });

  it('changes the values of a line, refusing another opcode or a value its field does not hold', () => {
    const edit = setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: time(90) });
    expect(ruleOf(edit.script, 'r3').conditions[1]).toEqual(time(90));
    expect(edit.step.key).toBe('rules.steps.changeCondition');
    expect(() => setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: seen })).toThrow(
      'cannot become',
    );
    expect(() => setLine(rulesScript(), 'r3', 1, { list: 'conditions', line: time(-1) })).toThrow(RangeError);
    expect(() => setLine(rulesScript(), 'r3', 5, { list: 'conditions', line: time(90) })).toThrow(RangeError);
  });

  it('writes what a picker entry stands for: a blank line, or both lines of a shortcut on by default', () => {
    const condition = addEntry(timedRepeating(), 'r3', { table: 'goals', kind: 'timePassed' });
    expect(condition.refused).toBe('oneInterval');
    const action = addEntry(rulesScript(), 'r4', { table: 'results', kind: 'allowHouseType' });
    expect(ruleOf(action.script, 'r4').actions.slice(1)).toEqual([
      { ...blankResult('allowHouseType'), seat: 0, tribe: 'viking' },
    ]);
    const diplomacy = addEntry(rulesScript(), 'r4', { table: 'results', kind: 'setStance' });
    expect(ruleOf(diplomacy.script, 'r4').actions.slice(1)).toEqual([
      blankResult('setStance'),
      blankResult('setStance'),
    ]);
    const unlock = addEntry(rulesScript(), 'r4', { table: 'shortcuts', kind: 'unlockHouse' });
    expect(
      ruleOf(unlock.script, 'r4')
        .actions.slice(1)
        .map((line) => line.kind),
    ).toEqual(['allowHouseType', 'discoverHouseType']);
    expect(ruleOf(unlock.script, 'r4').actions[2]).toMatchObject({ seat: 0, tribe: 'viking' });
    expect(unlock.step.key).toBe('rules.steps.newAction');
  });

  it('opens a tribute with its first price in one step, and the prices follow the tribute picked', () => {
    const opened = addEntry(rulesScript(), 'r4', { table: 'results', kind: 'openTribute' });
    const [, opening, price] = ruleOf(opened.script, 'r4').actions;
    expect([opening?.kind, price?.kind]).toEqual(['openTribute', 'addTributeGoods']);
    expect(opened.step.key).toBe('rules.steps.newAction');
    if (opening?.kind !== 'openTribute') throw new Error('the entry writes an opening');
    const picked = setLine(opened.script, 'r4', 1, {
      list: 'actions',
      line: { ...opening, tribute: 'tr1' },
    });
    expect(ruleOf(picked.script, 'r4').actions[2]).toMatchObject({ kind: 'addTributeGoods', tribute: 'tr1' });
  });

  it('starts a new line on the one seat a person plays, counting one, but leaves the seat while several do', () => {
    const counted = addEntry(rulesScript(), 'r4', { table: 'goals', kind: 'inhabitantCount' });
    expect(ruleOf(counted.script, 'r4').conditions.at(-1)).toEqual({
      kind: 'inhabitantCount',
      seat: 0,
      count: 1,
    });
    // Animals keep the wild seat they start on.
    const animal = addEntry(rulesScript(), 'r4', { table: 'results', kind: 'spawnAnimal' });
    expect(ruleOf(animal.script, 'r4').actions.at(-1)).toMatchObject({ seat: 'wild' });
    // A signal goes to a computer player, never the person's seat.
    const signal = addEntry(rulesScript(), 'r4', { table: 'results', kind: 'setSignal' });
    expect(ruleOf(signal.script, 'r4').actions.at(-1)).toMatchObject({ seat: null });
    const two = rulesScript();
    const seats = two.seats.map((entry) =>
      entry.seat === 1 ? { ...entry, control: 'human' as const } : entry,
    );
    const shared = addEntry({ ...two, seats }, 'r4', { table: 'goals', kind: 'inhabitantCount' });
    expect(ruleOf(shared.script, 'r4').conditions.at(-1)).toEqual({
      kind: 'inhabitantCount',
      seat: null,
      count: 1,
    });
  });

  it('moves an action to another place in the order', () => {
    const edit = moveAction(rulesScript(), 'r1', 2, 0);
    expect(ruleOf(edit.script, 'r1').actions.map((line) => line.kind)).toEqual([
      'switchOnRule',
      'showPage',
      'revealArea',
    ]);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('writes a new rule, on at start, that holds one line for the author to finish, as one named step', () => {
    const script = rulesScript();
    const paid: ConditionLine = { kind: 'tributePaid', tribute: 'tr1' };
    const edit = addRuleWith(
      script,
      { folder: 'f2', at: 2 },
      'Po zapłacie',
      { list: 'conditions', line: paid },
      'paidRule',
    );
    if (edit.rule === null) throw new Error('no rule made');
    expect(ruleOf(edit.script, edit.rule)).toEqual({
      id: edit.rule,
      label: 'Po zapłacie',
      active: true,
      require: 'all',
      conditions: [paid],
      actions: [],
    });
    expect(edit.step.key).toBe('rules.steps.paidRule');
    expect(edit.script.folders[0]).toBe(script.folders[0]);
  });
});

describe('a condition turned round', () => {
  it('writes not only while it is on, and leaves the script as it was where nothing changes', () => {
    const script = rulesScript();
    const turned = setConditionNegated(script, 'r2', 0, true);
    expect(ruleOf(turned.script, 'r2').conditions[0]).toMatchObject({ not: true });
    expect(turned.step.key).toBe('rules.steps.negateCondition');
    expect(setConditionNegated(turned.script, 'r2', 0, true).script).toBe(turned.script);
    const back = setConditionNegated(turned.script, 'r2', 0, false).script;
    expect(ruleOf(back, 'r2').conditions[0]).toEqual(ruleOf(script, 'r2').conditions[0]);
    expect(canonicalScript(turned.script)).toStrictEqual(turned.script);
  });
});
