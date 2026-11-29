import type { GoalLine, ResultLine, Rule } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { NO_OWN_GROUPS } from '../../../src/rules/script/people.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { actionRowSentence, ruleSentence, timeReadings } from '../../../src/rules/sentences/rule.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();
const time = (seconds: number): GoalLine => ({ op: 'TimeGone', seconds });
const dead: GoalLine = { op: 'PlayerDied', player: 3 };
const seen: GoalLine = { op: 'PlayerSeen', player: 2, otherPlayer: 3 };
const win: ResultLine = { op: 'MissionWon', player: 2 };
const stop: ResultLine = { op: 'DisableAll' };

function rule(overrides: Partial<Rule>): Rule {
  return {
    id: 'r5',
    active: true,
    visible: false,
    require: 'all',
    conditions: [],
    actions: [win],
    ...overrides,
  };
}

const read = (shape: Partial<Rule>, switchedOnAgain = false) =>
  sentenceText(ruleSentence(rule(shape), { switchedOnAgain }, context));

describe('rule sentences', () => {
  it('opens a rule without conditions at the start, or when a rule switches it on again', () => {
    expect(read({})).toBe('At start: MissionWon player=2 (red). Once.');
    expect(read({}, true)).toBe('On switch: MissionWon player=2 (red). Once.');
    expect(read({ active: false })).toBe('On switch: MissionWon player=2 (red). Once.');
    expect(read({ repeat: true })).toBe('On switch: MissionWon player=2 (red). Repeat every 3 s.');
  });

  it('counts a time from the start only in a rule on at start that nothing switches on again', () => {
    expect(read({ conditions: [time(600)] })).toBe('After 10 min: MissionWon player=2 (red). Once.');
    expect(read({ conditions: [time(600), dead] })).toBe(
      'After 10 min, when PlayerDied player=3 (yellow): MissionWon player=2 (red). Once.',
    );
    expect(read({ conditions: [time(600)] }, true)).toBe(
      'When TimeGone seconds=10 min: MissionWon player=2 (red). Once.',
    );
  });

  it('opens a repeating rule on its interval, or ends its conditions with the pause', () => {
    expect(read({ repeat: true, conditions: [time(300)] })).toBe(
      'Every 5 min: MissionWon player=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [time(300), dead] })).toBe(
      'Every 5 min, when PlayerDied player=3 (yellow): MissionWon player=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [dead, time(60)] })).toBe(
      'When PlayerDied player=3 (yellow), at most every 1 min: MissionWon player=2 (red). Repeat.',
    );
    expect(read({ repeat: true, conditions: [{ op: 'True' }, time(60)] })).toBe(
      'Every 1 min: MissionWon player=2 (red). Repeat.',
    );
  });

  it('says a repeating rule without a time fires at every check', () => {
    expect(read({ repeat: true, conditions: [dead] })).toBe(
      'When PlayerDied player=3 (yellow): MissionWon player=2 (red). Repeat every 3 s.',
    );
  });

  it('reads a shortcut row as the shortcut, or as its first line where the switch shows beside it', () => {
    const actions: ResultLine[] = [
      { op: 'SetDiplomacy', player: 2, otherPlayer: 3, stance: 'friend' },
      { op: 'SetDiplomacy', player: 3, otherPlayer: 2, stance: 'friend' },
    ];
    const [row] = actionRows(actions, NO_OWN_GROUPS);
    if (row === undefined) throw new Error('one row');
    expect(sentenceText(actionRowSentence(actions, row, context))).toMatch(/^bothWays /);
    expect(sentenceText(actionRowSentence(actions, row, context, true))).toMatch(/^SetDiplomacy /);
  });

  it('joins conditions by how many must hold and actions in their order', () => {
    const conditions = [dead, seen];
    const actions = [win, stop];
    expect(read({ conditions, actions })).toBe(
      'When PlayerDied player=3 (yellow) and PlayerSeen player=2 (red) otherPlayer=3 (yellow): MissionWon player=2 (red), then DisableAll. Once.',
    );
    expect(read({ require: 'any', conditions })).toContain('player=3 (yellow) or PlayerSeen');
    expect(read({ require: 'half', conditions })).toBe(
      'When half of: PlayerDied player=3 (yellow); PlayerSeen player=2 (red) otherPlayer=3 (yellow); then MissionWon player=2 (red). Once.',
    );
    expect(read({ require: 'none', conditions })).toMatch(/^When none of: PlayerDied/);
  });

  it('leaves out a condition that always holds, which makes any of them hold and none of them fail', () => {
    expect(read({ conditions: [{ op: 'True' }, dead] })).toBe(
      'When PlayerDied player=3 (yellow): MissionWon player=2 (red). Once.',
    );
    expect(read({ require: 'any', conditions: [{ op: 'True' }, dead] })).toBe(
      'At start: MissionWon player=2 (red). Once.',
    );
    expect(read({ require: 'none', conditions: [{ op: 'True' }, dead] })).toBe(
      'Never: MissionWon player=2 (red).',
    );
  });

  it('says that a rule waiting for any of no conditions never fires', () => {
    expect(read({ require: 'any' })).toBe('Never: MissionWon player=2 (red).');
  });

  it('lets a time pace the repeats only where every condition must hold', () => {
    expect(read({ repeat: true, require: 'any', conditions: [time(300), dead] })).toMatch(
      /Repeat every 3 s\.$/,
    );
  });

  it('reads a rule without actions as doing nothing yet', () => {
    expect(read({ conditions: [dead], actions: [] })).toBe('Nothing yet.');
  });

  it('keeps each line of the rule addressable', () => {
    const sentence = ruleSentence(
      rule({ conditions: [dead, seen], actions: [win, stop] }),
      { switchedOnAgain: false },
      context,
    );
    const lines = sentence.flatMap((part) => (part.kind === 'line' ? [`${part.list} ${part.index}`] : []));
    expect(lines).toEqual(['conditions 0', 'conditions 1', 'actions 0', 'actions 1']);
  });

  it('reads the two lines of a shortcut as one action, addressed by the first', () => {
    const toward = (player: number, otherPlayer: number): ResultLine => ({
      op: 'SetDiplomacy',
      player,
      otherPlayer,
      stance: 'friend',
    });
    const shape = { conditions: [dead], actions: [toward(2, 3), toward(3, 2), win] };
    expect(read(shape)).toBe(
      'When PlayerDied player=3 (yellow): bothWays player=2 (red) otherPlayer=3 (yellow) stance=friend, then MissionWon player=2 (red). Once.',
    );
    const sentence = ruleSentence(rule(shape), { switchedOnAgain: false }, context);
    const lines = sentence.flatMap((part) => (part.kind === 'line' ? [`${part.list} ${part.index}`] : []));
    expect(lines).toEqual(['conditions 0', 'actions 0', 'actions 2']);
  });
});

describe('time readings', () => {
  it('marks the pause, the interval and the time from the start by position', () => {
    const situation = { switchedOnAgain: false };
    expect(timeReadings(rule({ repeat: true, conditions: [dead, time(60)] }), situation)).toEqual([
      undefined,
      'pause',
    ]);
    expect(timeReadings(rule({ repeat: true, conditions: [time(60), dead, time(5)] }), situation)).toEqual([
      undefined,
      undefined,
      'pause',
    ]);
    expect(timeReadings(rule({ repeat: true, conditions: [dead, time(60), seen] }), situation)).toEqual([
      undefined,
      'every',
      undefined,
    ]);
    expect(timeReadings(rule({ conditions: [time(60), time(5)] }), situation)).toEqual([
      'afterStart',
      'afterStart',
    ]);
  });

  it('gives no pause or interval where not every condition must hold', () => {
    const situation = { switchedOnAgain: false };
    expect(
      timeReadings(rule({ repeat: true, require: 'any', conditions: [dead, time(60)] }), situation),
    ).toEqual([undefined, undefined]);
    expect(timeReadings(rule({ repeat: true, require: 'any', conditions: [time(60)] }), situation)).toEqual([
      'every',
    ]);
  });
});
