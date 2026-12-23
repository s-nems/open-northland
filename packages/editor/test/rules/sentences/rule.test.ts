import type { ActionLine, ConditionLine, Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { ruleSentence } from '../../../src/rules/sentences/rule.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();
const time = (seconds: number): ConditionLine => ({ kind: 'timePassed', seconds });
const dead: ConditionLine = { kind: 'seatDefeated', seat: 3 };
const seen: ConditionLine = { kind: 'seatMet', seer: 2, seen: 3 };
const win: ActionLine = { kind: 'winMatch', seat: 2 };
const stop: ActionLine = { kind: 'switchOffAllRules' };

/** A rule on at the start, or off there for `off`. */
function rule(overrides: Partial<Rule>, off = false): Rule {
  return {
    id: 'r5',
    ...(off ? {} : { active: true as const }),
    require: 'all',
    conditions: [],
    actions: [win],
    ...overrides,
  };
}

const read = (shape: Partial<Rule>, switchedOnAgain = false, off = false) =>
  sentenceText(ruleSentence(rule(shape, off), { switchedOnAgain, named: false }, context));

describe('rule sentences', () => {
  it('opens a rule without conditions at the start, or when a rule switches it on again', () => {
    expect(read({})).toBe('At start: winMatch seat=2 (red). Once.');
    expect(read({}, true)).toBe('On switch: winMatch seat=2 (red). Once.');
    expect(read({}, false, true)).toBe('On switch: winMatch seat=2 (red). Once.');
    expect(read({ repeat: true })).toBe('On switch: winMatch seat=2 (red). Repeat every 3 s.');
  });

  it('counts a time from the start only in a rule on at start that nothing switches on again', () => {
    expect(read({ conditions: [time(600)] })).toBe('After 10 min: winMatch seat=2 (red). Once.');
    expect(read({ conditions: [time(600), dead] })).toBe(
      'After 10 min, when seatDefeated seat=3 (yellow): winMatch seat=2 (red). Once.',
    );
    expect(read({ conditions: [time(600)] }, true)).toBe(
      'When timePassed seconds=10 min: winMatch seat=2 (red). Once.',
    );
  });

  it('opens a repeating rule on its interval, or ends its conditions with the pause', () => {
    expect(read({ repeat: true, conditions: [time(300)] })).toBe(
      'Every 5 min: winMatch seat=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [time(300), dead] })).toBe(
      'Every 5 min, when seatDefeated seat=3 (yellow): winMatch seat=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [dead, time(60)] })).toBe(
      'When seatDefeated seat=3 (yellow), at most every 1 min: winMatch seat=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [{ kind: 'always' }, time(60)] })).toBe(
      'Every 1 min: winMatch seat=2 (red). Repeat.',
    );
  });

  it('says a repeating rule without a time fires at every check', () => {
    expect(read({ repeat: true, conditions: [dead] })).toBe(
      'When seatDefeated seat=3 (yellow): winMatch seat=2 (red). Repeat every 3 s.',
    );
  });

  it('joins conditions by how many must hold and actions in their order', () => {
    const conditions = [dead, seen];
    const actions = [win, stop];
    expect(read({ conditions, actions })).toBe(
      'When seatDefeated seat=3 (yellow) and seatMet seer=2 (red) seen=3 (yellow): winMatch seat=2 (red), then switchOffAllRules. Once.',
    );
    expect(read({ require: 'any', conditions })).toContain('seat=3 (yellow) or seatMet');
    expect(read({ require: 'half', conditions })).toBe(
      'When half of: seatDefeated seat=3 (yellow); seatMet seer=2 (red) seen=3 (yellow); then winMatch seat=2 (red). Once.',
    );
    expect(read({ require: 'none', conditions })).toMatch(/^When none of: seatDefeated/);
  });

  it('denies a goods condition asking for none, which fails while nothing can hold the good', () => {
    const stock = (amount: number): ConditionLine => ({ kind: 'goodsAmount', seat: 2, good: 'wood', amount });
    expect(read({ require: 'none', conditions: [stock(5)] })).toMatch(/^When not goodsAmount /);
    expect(read({ require: 'none', conditions: [stock(0)] })).toMatch(/^When not so: goodsAmount /);
  });

  it('says that a rule waiting for every condition, one never met among them, never fires', () => {
    expect(read({ conditions: [dead, { kind: 'never' }] })).toBe('Never: winMatch seat=2 (red).');
    expect(read({ require: 'half', conditions: [dead, { kind: 'never' }] })).not.toMatch(/^Never/);
  });

  it('lets a time pace the repeats only where every condition must hold', () => {
    expect(read({ repeat: true, require: 'any', conditions: [time(300), dead] })).toMatch(
      /Repeat every 3 s\.$/,
    );
  });
});
