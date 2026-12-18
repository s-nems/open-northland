import {
  MISSION_GOALS,
  MISSION_RESULTS,
  OWN_GOAL_NAMES,
  OWN_RESULT_NAMES,
  RESULTS_NOT_RUN,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { ACTION_KINDS, CONDITION_KINDS } from '../../src/script/line-kinds.js';
import {
  GOAL_FIELDS,
  GOAL_IMPORTS,
  GOAL_KINDS,
  GOAL_PICKS,
  type LinePick,
  RESULT_FIELDS,
  RESULT_IMPORTS,
  RESULT_KINDS,
  RESULT_PICKS,
} from '../../src/script/lines.js';

/** The verbs an action kind starts with. A new action takes one of these, or the list grows with it. */
const ACTION_VERBS = [
  'hide',
  'ask',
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
  'apply',
  'open',
  'withdraw',
  'allow',
  'discover',
  'set',
  'show',
  'clear',
  'highlight',
  'play',
  'reveal',
  'tint',
  'heal',
  'repair',
  'damage',
  'kill',
  'dress',
  'limit',
  'equip',
  'replace',
  'name',
  'stop',
  'select',
  'start',
  'move',
  'fix',
  'unfix',
  'switchOn',
  'switchOff',
  'run',
  'win',
  'lose',
  'end',
  'unlock',
  'lock',
  'unlock',
  'close',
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

/** The kinds several goals share, each one operation whose line picks the goal by its fields. */
const SHARED_CONDITIONS = [
  'animalCount',
  'casualtyCount',
  'goodsAmountInGroup',
  'groupGone',
  'groupHealthAtMost',
  'groupInArea',
  'groupNear',
  'groupRevealed',
];
/** The kinds several results share: one operation picked by the line's fields, or, for
 *  `groupPeopleInArea`, two results the game runs by one branch. */
const SHARED_ACTIONS = [
  'addGoodsToGroup',
  'damageBuildingsInArea',
  'dropChest',
  'groupPeopleInArea',
  'removeGroup',
  'removeObjectsInArea',
  'sendGroup',
  'setAreaMarkers',
  'setPeopleBehavior',
  'spawnPeople',
  'tintArea',
  'transferGroup',
];
/** The result of that kind a line is imported from and never lowered to. */
const IMPORTED_ONLY = ['ChangeMissionIdOfHumanInRange'];
/** The action kinds that run the result of another kind, by the result. */
const RUNS_ANOTHER_KIND = { placeChest: 'SetLandscape' };
/** The kinds whose name by the scheme is the original's, but for the case of its first letter. */
const NAMED_AS_THE_ORIGINAL = ['addTributeGoods', 'allowGood', 'playSound', 'setWeather', 'startEarthquake'];
/** The names of the fields that read several kinds of group: the first, and a second beside it. */
const GROUP_FIELD_NAMES = ['group', 'otherGroup'];
/** The names a boolean field never takes: it is named for the state it holds. */
const REFUSED_BOOLEAN_NAMES = ['on', 'flag', 'value'];

const conditions: readonly string[] = Object.values(CONDITION_KINDS);
const actions: readonly string[] = [...Object.values(ACTION_KINDS), ...Object.keys(RUNS_ANOTHER_KIND)];

describe('rule line kind names', () => {
  it("names every goal and result the game runs, the original's and ours, and stores no other kind", () => {
    const notRun: readonly string[] = RESULTS_NOT_RUN;
    const goals = [...MISSION_GOALS.map(([name]) => name), ...OWN_GOAL_NAMES];
    const results = [
      ...MISSION_RESULTS.map(([name]) => name).filter((name) => !notRun.includes(name)),
      ...OWN_RESULT_NAMES,
    ];
    expect(Object.keys(CONDITION_KINDS).sort()).toEqual([...goals].sort());
    expect(Object.keys(ACTION_KINDS).sort()).toEqual([...results].sort());
    expect(GOAL_KINDS).toEqual(CONDITION_KINDS);
    expect(RESULT_KINDS).toEqual(ACTION_KINDS);
    // A kind runs as the goals or results of its name, and a line of each is imported; a swap reads
    // one goal twice.
    const picked = (
      picks: Readonly<Record<string, readonly LinePick[]>>,
      kinds: Readonly<Record<string, string>>,
    ) => [
      ...new Set(
        Object.entries(picks).flatMap(([kind, list]) =>
          list.map((pick) => (kinds[pick.opcode] === kind ? pick.opcode : kind)),
        ),
      ),
    ];
    expect(picked(GOAL_PICKS, CONDITION_KINDS).sort()).toEqual([...goals].sort());
    expect(picked(RESULT_PICKS, ACTION_KINDS).sort()).toEqual(
      [...results.filter((name) => !IMPORTED_ONLY.includes(name)), ...Object.keys(RUNS_ANOTHER_KIND)].sort(),
    );
    for (const [kind, opcode] of Object.entries(RUNS_ANOTHER_KIND))
      expect(RESULT_PICKS[kind as keyof typeof RUNS_ANOTHER_KIND].map((pick) => pick.opcode)).toEqual([
        opcode,
      ]);
    expect(Object.keys(GOAL_IMPORTS).sort()).toEqual([...goals].sort());
    expect(Object.keys(RESULT_IMPORTS).sort()).toEqual([...results].sort());
  });

  it('writes every kind in camelCase, and no kind as a condition and an action', () => {
    const kinds = [...conditions, ...actions];
    expect(kinds.filter((kind) => !CAMEL_CASE.test(kind))).toEqual([]);
    expect(conditions.filter((kind) => actions.includes(kind))).toEqual([]);
  });

  it('gives several goals or results one kind only where they are one operation', () => {
    const shared = (kinds: readonly string[]) =>
      [...new Set(kinds.filter((kind, at) => kinds.indexOf(kind) !== at))].sort();
    expect(shared(conditions)).toEqual(SHARED_CONDITIONS);
    expect(shared(actions)).toEqual(SHARED_ACTIONS);
  });

  it('spells a kind as the original does only where the scheme gives that name, but for the case', () => {
    const names = { ...CONDITION_KINDS, ...ACTION_KINDS };
    // A goal or result of our own is named after its kind, not the other way round.
    const own: ReadonlySet<string> = new Set([...OWN_GOAL_NAMES, ...OWN_RESULT_NAMES]);
    const alike = Object.entries(names).filter(
      ([original, kind]) => !own.has(original) && original.toLowerCase() === kind.toLowerCase(),
    );
    expect(alike.filter(([original, kind]) => original === kind)).toEqual([]);
    expect(alike.map(([, kind]) => kind).sort()).toEqual([...NAMED_AS_THE_ORIGINAL].sort());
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

  it('ends a counting condition in Count or Amount by its field, then InArea where it takes an area', () => {
    const wrong = Object.entries(GOAL_FIELDS).filter(([kind, fields]) => {
      const has = (name: string) => fields.some((field) => field.name === name);
      const counts = /Count(InArea)?$/.test(kind);
      const weighs = /Amount(In[A-Z][A-Za-z]*)?$/.test(kind);
      if (counts !== has('count') || weighs !== has('amount')) return true;
      return (counts || weighs) && has('area') !== kind.endsWith('InArea');
    });
    expect(wrong.map(([kind]) => kind)).toEqual([]);
  });

  it('names a field of several kinds of group as a group, and a second one as the other group', () => {
    const named = [GOAL_FIELDS, RESULT_FIELDS].flatMap((table) =>
      Object.entries(table).flatMap(([kind, fields]) =>
        fields
          .filter((field) => field.groups !== undefined && !GROUP_FIELD_NAMES.includes(field.name))
          .map((field) => `${kind}.${field.name}`),
      ),
    );
    expect(named).toEqual([]);
  });

  it('names a boolean for the state it holds', () => {
    const named = [GOAL_FIELDS, RESULT_FIELDS].flatMap((table) =>
      Object.entries(table).flatMap(([kind, fields]) =>
        fields
          .filter((field) => field.value === 'flag' && REFUSED_BOOLEAN_NAMES.includes(field.name))
          .map((field) => `${kind}.${field.name}`),
      ),
    );
    expect(named).toEqual([]);
  });
});
