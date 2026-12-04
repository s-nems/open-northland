import {
  type ConditionRef,
  type ScriptDocument,
  ScriptDocument as ScriptSchema,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { planFlow, scriptIndex } from '../../../src/rules/index.js';
import { rulesScript } from '../../fixtures/rules.js';

/** The fixture's signal, and the one these tests add. */
const SIGNAL = 'sg1';
const OTHER_SIGNAL = 'sg2';
const COMBINED = 'c0';
const DELAYED = 'c3';
const TIMER = 'c4';
const LOOP = 'c5';
const PLAN_SEAT = 1;
const IDLE_SEAT = 2;

const defend = (condition: ConditionRef | 'always' | 'never', inactive?: true) => ({
  kind: 'defend',
  weight: 1,
  condition,
  area: 'a2',
  soldiers: { min: 1 },
  ...(inactive === undefined ? {} : { inactive }),
});
const attack = (condition: ConditionRef | 'always') => ({
  kind: 'attack',
  weight: 1,
  condition,
  area: 'a2',
  rally: 'p1',
  orders: 'attack',
  soldiers: { min: 1 },
});
const disband = (condition: ConditionRef | 'always' | 'never') => ({ kind: 'disband', condition });
const raise = (signal: string) => ({ kind: 'setSignal', seat: PLAN_SEAT, signal, raised: true });

/** The fixture with a second signal, rules r6 (skipped, lowers `sg2`) and r7 (raises `sg1`), and
 *  seat 1's plan holding `conditions` and `tasks`; seat 2's plan runs nothing. */
function scriptWith(conditions: readonly object[], tasks: readonly object[]): ScriptDocument {
  const base = rulesScript();
  const rules = [
    { id: 'r6', require: 'all', skip: true, conditions: [], actions: [{ ...raise('sg2'), raised: false }] },
    { id: 'r7', require: 'all', conditions: [], actions: [raise('sg1')] },
  ];
  return ScriptSchema.parse({
    ...base,
    signals: [...base.signals, { id: OTHER_SIGNAL }],
    folders: [...base.folders, { id: 'f3', rules }],
    computer: [
      { seat: PLAN_SEAT, conditions, tasks },
      { seat: IDLE_SEAT, conditions: [], tasks: [defend('always', true), disband('never')] },
    ],
  });
}

const planOf = (script: ScriptDocument) => planFlow(script, scriptIndex({ script }));

describe('the plan cards of a script', () => {
  it('counts and lists standing tasks apart from conditional ones and leaves out tasks and seats that never run', () => {
    const script = scriptWith(
      [{ kind: 'signalRaised', signal: 'sg1' }],
      [
        defend('always'),
        defend('always'),
        disband('always'),
        attack(SIGNAL),
        defend(SIGNAL, true),
        defend('never'),
        disband('never'),
      ],
    );
    // r2 raises sg1 in the fixture and r7 here, in run order.
    expect(planOf(script)).toEqual([
      {
        seat: PLAN_SEAT,
        standing: { defend: 2, disband: 1 },
        standingAt: [0, 1, 2],
        rows: [
          {
            ref: SIGNAL,
            condition: 0,
            tasks: { attack: 1 },
            taskAt: [3],
            raisedBy: [
              { rule: 'r2', skipped: false },
              { rule: 'r7', skipped: false },
            ],
          },
        ],
      },
    ]);
  });

  it('follows combined and delayed conditions to the signals they read, through a loop', () => {
    const script = scriptWith(
      [
        { kind: 'signalRaised', signal: 'sg1' },
        { kind: 'signalRaised', signal: 'sg2' },
        { kind: 'combined', id: COMBINED, require: 'all', conditions: [DELAYED, TIMER] },
        { kind: 'delayedChange', id: DELAYED, of: OTHER_SIGNAL, delaySeconds: 10 },
        { kind: 'timeSinceStart', id: TIMER, seconds: 60 },
        { kind: 'combined', id: LOOP, require: 'any', conditions: [LOOP, COMBINED] },
      ],
      [attack(COMBINED), defend(TIMER), attack(LOOP), defend(LOOP)],
    );
    const lowersSg2 = [{ rule: 'r6', skipped: true }];
    expect(planOf(script)[0]?.rows).toEqual([
      { ref: COMBINED, condition: 2, tasks: { attack: 1 }, taskAt: [0], raisedBy: lowersSg2 },
      { ref: TIMER, condition: 4, tasks: { defend: 1 }, taskAt: [1], raisedBy: [] },
      { ref: LOOP, condition: 5, tasks: { attack: 1, defend: 1 }, taskAt: [2, 3], raisedBy: lowersSg2 },
    ]);
  });

  it('lists under each seat only the rules that send the signal to that seat', () => {
    const base = scriptWith([{ kind: 'signalRaised', signal: 'sg1' }], [attack(SIGNAL)]);
    const toIdleSeat = { kind: 'setSignal', seat: IDLE_SEAT, signal: 'sg1', raised: true };
    const script = ScriptSchema.parse({
      ...base,
      folders: [
        ...base.folders,
        { id: 'f4', rules: [{ id: 'r8', require: 'all', conditions: [], actions: [toIdleSeat] }] },
      ],
      computer: [
        ...base.computer.filter((plan) => plan.seat !== IDLE_SEAT),
        {
          seat: IDLE_SEAT,
          conditions: [{ kind: 'signalRaised', signal: 'sg1' }],
          tasks: [defend(SIGNAL)],
        },
      ],
    });
    const raisers = planOf(script).map((card) => [card.seat, card.rows[0]?.raisedBy.map(({ rule }) => rule)]);
    expect(raisers).toEqual([
      [PLAN_SEAT, ['r2', 'r7']],
      [IDLE_SEAT, ['r8']],
    ]);
  });

  it('builds once per script object', () => {
    const script = scriptWith([], [defend('always')]);
    expect(planOf(script)).toBe(planOf(script));
  });
});
