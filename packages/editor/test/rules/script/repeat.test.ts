import type { GoalLine, Rule, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { repeatTimes, setRepeat } from '../../../src/rules/script/repeat.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const time = (seconds: number): GoalLine => ({ op: 'TimeGone', seconds });
const dead: GoalLine = { op: 'PlayerDied', player: 2 };
const random: GoalLine = { op: 'RandomTimeGone', seconds: 120 };

function rule(conditions: GoalLine[], repeat?: true): Rule {
  return {
    id: 'r1',
    active: true,
    visible: false,
    require: 'all',
    conditions,
    actions: [],
    ...(repeat === undefined ? {} : { repeat }),
  };
}

/** The fixture with rule `r1` holding `conditions`. */
const scriptWith = (conditions: GoalLine[]): ScriptDocument =>
  withRule(rulesScript(), 'r1', (one) => ({ ...one, conditions }));

describe('repeating rules', () => {
  it('reads a last TimeGone of a repeating rule as its pause, else its first TimeGone as its interval', () => {
    expect(repeatTimes(rule([dead, time(60)], true))).toEqual({ pause: 1, interval: undefined });
    expect(repeatTimes(rule([dead, time(600), dead], true))).toEqual({ pause: undefined, interval: 1 });
    expect(repeatTimes(rule([time(600)], true))).toEqual({ pause: undefined, interval: 0 });
    expect(repeatTimes(rule([dead, time(60)]))).toEqual({ pause: undefined, interval: undefined });
  });

  it('gives a rule that starts to repeat without a time the default pause as its last condition', () => {
    const edit = setRepeat(scriptWith([dead]), 'r1', true);
    expect(edit.pause).toBe('added');
    expect(ruleOf(edit.script, 'r1')).toMatchObject({ repeat: true, conditions: [dead, time(60)] });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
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

  it('keeps the conditions of a rule that stops repeating', () => {
    const edit = setRepeat(rulesScript(), 'r3', false);
    const once = ruleOf(edit.script, 'r3');
    expect('repeat' in once).toBe(false);
    expect(once.conditions).toEqual(ruleOf(rulesScript(), 'r3').conditions);
    expect(edit.step.key).toBe('rules.steps.repeat');
  });
});
