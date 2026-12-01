import { describe, expect, it } from 'vitest';
import { ACTION_KINDS, CONDITION_KINDS } from '../../src/map-format/line-kinds.js';
import { GOAL_OPCODES, RESULT_OPCODES } from '../../src/map-format/lines.js';
import {
  MISSION_GOALS,
  MISSION_RESULTS,
  OWN_GOAL_NAMES,
  OWN_RESULT_NAMES,
} from '../../src/missions/opcodes.js';

/** The verbs an action kind starts with. A new action takes one of these, or the list grows with it. */
const ACTION_VERBS = [
  'spawn',
  'place',
  'drop',
  'remove',
  'transfer',
  'group',
  'regroup',
  'send',
  'teleport',
  'dock',
  'embark',
  'disembark',
  'add',
  'open',
  'withdraw',
  'allow',
  'discover',
  'set',
  'show',
  'clear',
  'play',
  'reveal',
  'tint',
  'heal',
  'damage',
  'equip',
  'name',
  'stop',
  'select',
  'start',
  'move',
  'switchOn',
  'switchOff',
  'win',
  'lose',
  'end',
  'unlock',
  'lock',
  'travel',
  'return',
] as const;
/** The one action that is no order. */
const VERBLESS_ACTION = 'nothing';
/** The original's prefixes, which a condition named as a statement does not start with. */
const REFUSED_CONDITION_PREFIXES = ['is', 'check', 'find', 'numberOf'] as const;
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;

/** Whether `kind` starts with the whole word `word`: the word, then the end or a capital. */
const startsWithWord = (kind: string, word: string): boolean =>
  kind.startsWith(word) && /^([A-Z0-9]|$)/.test(kind.slice(word.length));

const conditions = Object.values(CONDITION_KINDS);
const actions = Object.values(ACTION_KINDS);

describe('rule line kind names', () => {
  it("names every goal and result the game runs, the original's and ours, and stores no other kind", () => {
    const goals = [...MISSION_GOALS.map(([name]) => name), ...OWN_GOAL_NAMES];
    const results = [...MISSION_RESULTS.map(([name]) => name), ...OWN_RESULT_NAMES];
    expect(Object.keys(CONDITION_KINDS).sort()).toEqual([...goals].sort());
    expect(Object.keys(ACTION_KINDS).sort()).toEqual([...results].sort());
    expect(GOAL_OPCODES).toEqual(Object.fromEntries(goals.map((goal) => [CONDITION_KINDS[goal], goal])));
    expect(RESULT_OPCODES).toEqual(
      Object.fromEntries(results.map((result) => [ACTION_KINDS[result], result])),
    );
  });

  it('writes every kind in camelCase, once across conditions and actions', () => {
    const kinds = [...conditions, ...actions];
    expect(kinds.filter((kind) => !CAMEL_CASE.test(kind))).toEqual([]);
    expect(kinds.filter((kind, at) => kinds.indexOf(kind) !== at)).toEqual([]);
  });

  it('never stores a kind under the name the original spells it by', () => {
    const originals = new Set<string>([...Object.keys(CONDITION_KINDS), ...Object.keys(ACTION_KINDS)]);
    expect([...conditions, ...actions].filter((kind) => originals.has(kind))).toEqual([]);
  });

  it('starts every action with a verb of the list', () => {
    const verbless = actions.filter((kind) => !ACTION_VERBS.some((verb) => startsWithWord(kind, verb)));
    expect(verbless).toEqual([VERBLESS_ACTION]);
  });

  it('names a condition as a statement, without a prefix of the original', () => {
    const prefixed = conditions.filter((kind) =>
      REFUSED_CONDITION_PREFIXES.some((prefix) => startsWithWord(kind, prefix)),
    );
    expect(prefixed).toEqual([]);
  });
});
