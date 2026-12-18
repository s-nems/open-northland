import type { ConditionLine, Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addPause,
  repeatTimes,
  setRepeat,
  setRequire,
  takesNoSecondTime,
} from '../../../src/rules/script/repeat.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const time = (seconds: number): ConditionLine => ({ kind: 'timePassed', seconds });
const dead: ConditionLine = { kind: 'seatDefeated', seat: 2 };
const done: ConditionLine = { kind: 'ruleLastHeld', rule: 'r3' };
const random: ConditionLine = { kind: 'randomTimePassed', seconds: 120 };
const PAUSE = time(60);

function rule(conditions: ConditionLine[], repeat?: true): Rule {
  return {
    id: 'r1',
    active: true,
    require: 'all',
    conditions,
    actions: [],
    ...(repeat === undefined ? {} : { repeat }),
  };
}

/** The fixture with rule `r1` holding `conditions` under `require`. */
const scriptWith = (conditions: ConditionLine[], require: Rule['require'] = 'all'): ScriptDocument =>
  withRule(rulesScript(), 'r1', (one) => ({ ...one, require, conditions }));

describe('repeating rules', () => {
  it('reads a last timePassed of a repeating rule as its pause, else its first timePassed as its interval', () => {
    expect(repeatTimes(rule([dead, PAUSE], true))).toEqual({ pause: 1, interval: undefined });
    expect(repeatTimes(rule([dead, time(600), dead], true))).toEqual({ pause: undefined, interval: 1 });
    expect(repeatTimes(rule([time(600)], true))).toEqual({ pause: undefined, interval: 0 });
    expect(repeatTimes(rule([dead, PAUSE]))).toEqual({ pause: undefined, interval: undefined });
  });

  it('takes no second time in a rule that repeats on its interval where every condition must hold', () => {
    expect(takesNoSecondTime(rule([time(600), dead], true))).toBe(true);
    expect(takesNoSecondTime(rule([dead, PAUSE], true))).toBe(false);
    expect(takesNoSecondTime(rule([time(600), dead]))).toBe(false);
    expect(takesNoSecondTime({ ...rule([time(600), dead], true), require: 'any' })).toBe(false);
  });

  it('gives a rule that starts to repeat without a time the default pause where every condition must hold', () => {
    const edit = setRepeat(scriptWith([dead]), 'r1', true);
    expect(edit.pause).toBe('added');
    expect(ruleOf(edit.script, 'r1')).toMatchObject({ repeat: true, conditions: [dead, PAUSE] });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it.each(['any', 'half', 'none'] as const)(
    'leaves a rule under %s that starts to repeat without a time unpaced, as a pause would fire it',
    (require) => {
      const edit = setRepeat(scriptWith([done], require), 'r1', true);
      expect(edit.pause).toBe('unpaced');
      expect(ruleOf(edit.script, 'r1')).toMatchObject({ repeat: true, conditions: [done] });
    },
  );

  it('gives a rule that waits for a press no pause, as each press fires it once', () => {
    const pressed: ConditionLine = { kind: 'buttonPressed', button: 'bt1', seat: 0 };
    const edit = setRepeat(scriptWith([pressed, dead]), 'r1', true);
    expect(edit.pause).toBeNull();
    expect(ruleOf(edit.script, 'r1')).toMatchObject({ repeat: true, conditions: [pressed, dead] });
    expect(addPause(edit.script, 'r1').script).toBe(edit.script);
  });

  it('keeps the time of a rule that starts to repeat as its interval, in front of the other conditions', () => {
    const timed = setRepeat(scriptWith([dead, time(600)]), 'r1', true);
    expect(timed.pause).toBeNull();
    const repeating = ruleOf(timed.script, 'r1');
    expect(repeating.conditions).toEqual([time(600), dead]);
    expect(repeatTimes(repeating)).toEqual({ pause: undefined, interval: 0 });
    const paced = setRepeat(scriptWith([dead, random]), 'r1', true);
    expect(ruleOf(paced.script, 'r1').conditions).toEqual([dead, random]);
  });

  it('takes the pause it wrote out of a rule switched back to once, so the rule is as it was', () => {
    expect(ruleOf(setRepeat(rulesScript(), 'r3', false).script, 'r3').conditions).toEqual([dead]);
    for (const conditions of [[dead], []]) {
      const once = scriptWith(conditions);
      const back = setRepeat(setRepeat(once, 'r1', true).script, 'r1', false);
      expect(back.pause).toBe('removed');
      expect(JSON.stringify(back.script)).toBe(JSON.stringify(once));
    }
  });

  it('keeps every other time of a rule switched back to once', () => {
    const any = withRule(repeating([dead, PAUSE]), 'r1', (one) => ({ ...one, require: 'any' }));
    const anyOnce = setRepeat(any, 'r1', false);
    expect(anyOnce.pause).toBeNull();
    expect(ruleOf(anyOnce.script, 'r1').conditions).toEqual([dead, PAUSE]);
    const own = setRepeat(repeating([dead, time(90)]), 'r1', false);
    expect(own.pause).toBeNull();
    expect(ruleOf(own.script, 'r1')).toEqual(ruleOf(scriptWith([dead, time(90)]), 'r1'));
    const script = scriptWith([dead]);
    expect(setRepeat(script, 'r1', false).script).toBe(script);
  });

  it.each(['any', 'half', 'none'] as const)(
    'takes the default pause out of a repeating rule whose conditions no longer must all hold: %s',
    (require) => {
      const edit = setRequire(rulesScript(), 'r3', require);
      expect(edit.pause).toBe('unpaced');
      expect(ruleOf(edit.script, 'r3')).toMatchObject({ require, conditions: [dead] });
      const own = setRequire(repeating([dead, time(90)]), 'r1', require);
      expect(own.pause).toBeNull();
      expect(ruleOf(own.script, 'r1').conditions).toEqual([dead, time(90)]);
    },
  );

  it('puts the default pause back last in a repeating rule no time paces, and leaves any other rule', () => {
    const unpaced = repeating([dead, done]);
    const edit = addPause(unpaced, 'r1');
    expect(edit.pause).toBe('added');
    expect(ruleOf(edit.script, 'r1').conditions).toEqual([dead, done, PAUSE]);
    expect(edit.step.key).toBe('rules.steps.pause');
    for (const kept of [
      repeating([dead, time(90)]),
      scriptWith([dead]),
      setRequire(unpaced, 'r1', 'any').script,
    ]) {
      const none = addPause(kept, 'r1');
      expect(none.script).toBe(kept);
      expect(none.pause).toBeNull();
    }
  });

  it('names the step of a switch by the way it went', () => {
    expect(setRepeat(scriptWith([dead]), 'r1', true).step.key).toBe('rules.steps.repeat');
    expect(setRepeat(rulesScript(), 'r3', false).step.key).toBe('rules.steps.once');
  });

  it('gives a repeating rule whose conditions now must all hold the default pause when it has no time', () => {
    const unpaced = withRule(rulesScript(), 'r3', (one) => ({ ...one, require: 'any', conditions: [dead] }));
    const edit = setRequire(unpaced, 'r3', 'all');
    expect(edit.pause).toBe('added');
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([dead, PAUSE]);
    expect(edit.step.key).toBe('rules.steps.require');
    const once = setRequire(rulesScript(), 'r1', 'none');
    expect(once.pause).toBeNull();
    expect(ruleOf(once.script, 'r1').require).toBe('none');
  });
});

/** The fixture with rule `r1` repeating on `conditions`. */
function repeating(conditions: ConditionLine[]): ScriptDocument {
  return withRule(rulesScript(), 'r1', (one) => ({ ...one, conditions, repeat: true }));
}
