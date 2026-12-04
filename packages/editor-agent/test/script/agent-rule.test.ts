import { NO_OWN_GROUPS } from '@open-northland/editor/rules';
import type { ActionLine, ConditionLine, GroupId, Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { agentLineIndex, foldRule } from '../../src/script/agent-rule.js';

const time = (seconds: number | null): ConditionLine => ({ kind: 'timePassed', seconds });
const defeated: ConditionLine = { kind: 'seatDefeated', seat: 2 };
const held: ConditionLine = { kind: 'ruleLastHeld', rule: 'r1' };
const won: ActionLine = { kind: 'winMatch', seat: 0 };

const repeating = (conditions: ConditionLine[], require: Rule['require'] = 'all'): Rule => ({
  id: 'r7',
  require,
  conditions,
  actions: [won],
  repeat: true,
});

/** What the agent reads of `rule`'s pace. */
function pace(rule: Rule) {
  const { repeat, conditions } = foldRule(rule, 'f1', NO_OWN_GROUPS).rule;
  return { repeat, conditions };
}

describe('the agent rule', () => {
  it('writes every flag as a boolean and the optional fields only where stored', () => {
    const stored: Rule = {
      id: 'r4',
      label: 'Wygrana',
      active: true,
      visible: true,
      objective: 't1',
      require: 'any',
      conditions: [defeated],
      actions: [won],
    };
    expect(foldRule(stored, 'f2', NO_OWN_GROUPS).rule).toEqual({
      id: 'r4',
      label: 'Wygrana',
      folder: 'f2',
      active: true,
      visible: true,
      objective: 't1',
      skip: false,
      require: 'any',
      repeat: false,
      conditions: [defeated],
      actions: [won],
    });
    const bare = foldRule(
      { id: 'r5', require: 'all', conditions: [], actions: [], skip: true },
      'f1',
      NO_OWN_GROUPS,
    );
    expect(bare.rule).toEqual({
      id: 'r5',
      folder: 'f1',
      active: false,
      visible: false,
      skip: true,
      require: 'all',
      repeat: false,
      conditions: [],
      actions: [],
    });
  });

  it('folds the interval only as the first condition', () => {
    expect(pace(repeating([time(300), defeated]))).toEqual({
      repeat: { every: 300 },
      conditions: [defeated],
    });
    expect(pace(repeating([time(300)]))).toEqual({ repeat: { every: 300 }, conditions: [] });
    // The editor reads a single condition as one that must hold, whatever the rule requires.
    expect(pace(repeating([time(300)], 'any'))).toEqual({ repeat: { every: 300 }, conditions: [] });
  });

  it('keeps a middle interval as a plain condition', () => {
    const conditions = [defeated, time(300), held];
    expect(pace(repeating(conditions))).toEqual({ repeat: true, conditions });
  });

  it('folds the pause only as the last condition, a time before it staying a condition', () => {
    expect(pace(repeating([defeated, time(60)]))).toEqual({ repeat: { pause: 60 }, conditions: [defeated] });
    expect(pace(repeating([time(30), defeated, time(60)]))).toEqual({
      repeat: { pause: 60 },
      conditions: [time(30), defeated],
    });
  });

  it('keeps a second timePassed after the interval as a plain condition', () => {
    expect(pace(repeating([time(300), defeated, time(30), held]))).toEqual({
      repeat: { every: 300 },
      conditions: [defeated, time(30), held],
    });
  });

  it('folds no time that paces nothing', () => {
    const conditions = [time(60), defeated];
    expect(pace(repeating(conditions, 'any'))).toEqual({ repeat: true, conditions });
    expect(pace(repeating([defeated, time(60)], 'half'))).toEqual({
      repeat: true,
      conditions: [defeated, time(60)],
    });
    const { repeat: _, ...once } = repeating(conditions);
    expect(pace(once)).toEqual({ repeat: false, conditions });
    expect(pace(repeating([time(null), defeated]))).toEqual({
      repeat: true,
      conditions: [time(null), defeated],
    });
  });

  it('marks the action rows of more than one line', () => {
    const stance = (from: number, to: number): ActionLine => ({
      kind: 'setStance',
      from,
      to,
      stance: 'friend',
    });
    const pair = { ...repeating([]), actions: [won, stance(0, 2), stance(2, 0), won] };
    expect(foldRule(pair, 'f1', NO_OWN_GROUPS).rows).toEqual([{ index: 1, count: 2 }]);

    const people: ActionLine = {
      kind: 'spawnPeople',
      seat: 0,
      tribe: 'viking',
      job: 'carrier',
      point: 'p1',
      into: 'gp9',
      behavior: [],
      count: 4,
    };
    const equip = (good: string): ActionLine => ({ kind: 'equipPeople', people: 'gp9', good });
    const equipped = { ...repeating([]), actions: [won, people, equip('mail'), equip('mead'), won] };
    const own: ReadonlySet<GroupId> = new Set(['gp9']);
    expect(foldRule(equipped, 'f1', own).rows).toEqual([{ index: 1, count: 3 }]);
    // Equip lines of a group other lines also reach stay lines of their own.
    expect(foldRule(equipped, 'f1', NO_OWN_GROUPS).rows).toEqual([]);
  });

  it('indexes a stored line as the agent reads it, the folded time condition as none', () => {
    const interval = repeating([time(30), defeated, held]);
    expect(pace(interval).repeat).toEqual({ every: 30 });
    expect([0, 1, 2].map((index) => agentLineIndex(interval, 'conditions', index))).toEqual([null, 0, 1]);
    const pause = repeating([defeated, held, time(30)]);
    expect(pace(pause).repeat).toEqual({ pause: 30 });
    expect([0, 1, 2].map((index) => agentLineIndex(pause, 'conditions', index))).toEqual([0, 1, null]);
    expect(agentLineIndex(interval, 'actions', 0)).toBe(0);
  });
});
