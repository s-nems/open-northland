import { MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import { ComputerSeat, conditionSlot, MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { RowDefaults } from '../../../src/players/plan/fields.js';
import {
  addCombined,
  addCondition,
  addTask,
  removeCombined,
  removeCondition,
  removeTask,
  setCombinedRequire,
  setConditionField,
  setConditionLabel,
  setSignal,
  setTaskField,
  setTaskLabel,
  signalForCondition,
  signalWaitUsers,
  withoutSignalWaits,
} from '../../../src/players/plan/rows.js';
import { playersScript } from '../../fixtures/players.js';

const DEFAULTS: RowDefaults = { seat: 1, other: 0, tribe: 'viking', job: 'soldier', signal: null };
/** The map's signals: `sg1` at slot 3, `sg2` at 5 and `sg3` at 40. */
const SIGNALS = new Map([
  ['sg1', 3],
  ['sg2', 5],
  ['sg3', 40],
]);
const slotsOf = (seat: ComputerSeat) => seat.conditions.map((row) => conditionSlot(row, SIGNALS));

/** Seat 1's plan: a condition waiting for signal `sg1` at slot 3, a timer at slot 5 counted from by
 *  a delay at 8, a combination at 9 of 3 and 5, and tasks waiting for 3, 5 and 9. */
function plan(fields: Partial<ComputerSeat> = {}): ComputerSeat {
  return ComputerSeat.parse({
    seat: 1,
    conditions: [
      { kind: 'signalRaised', signal: 'sg1' },
      { slot: 5, kind: 'timerCycle', delaySeconds: 0, activeSeconds: 1, inactiveSeconds: 1 },
      {
        slot: 8,
        kind: 'delayedChange',
        of: 5,
        delaySeconds: 5,
      },
      { slot: 9, kind: 'combined', require: 'all', conditions: [3, 5] },
    ],
    tasks: [
      { kind: 'defend', weight: 10, condition: 3, area: 'a1', soldiers: { min: 1, max: 5 } },
      { kind: 'defend', weight: 30, condition: 5, area: 'a1', soldiers: { min: 1, max: 5 } },
      { kind: 'disband', condition: 9 },
    ],
    ...fields,
  });
}

/** `seat` with its delay counting from slot `of`. */
const setDelayOf = (seat: ComputerSeat, of: number): ComputerSeat => ({
  ...seat,
  conditions: seat.conditions.map((row) => (row.kind === 'delayedChange' ? { ...row, of } : row)),
});

const changed = (change: ReturnType<typeof addCondition>): ComputerSeat => {
  if (!('plan' in change)) throw new Error(`refused: ${change.refused}`);
  return change.plan;
};

describe('a computer plan', () => {
  it('moves a condition to the slot of the signal picked, the one there to the lowest free slot, and every reference with them', () => {
    // The timer holds slot 5: it moves to slot 0, the lowest free, and the signal's condition to 5.
    const moved = changed(setSignal(plan(), 0, 'sg2', SIGNALS));
    expect(moved.conditions[0]).toMatchObject({ signal: 'sg2' });
    expect(slotsOf(moved)).toEqual([5, 0, 8, 9]);
    expect(moved.tasks.map((task) => task.condition)).toEqual([5, 0, 9]);
    expect(moved.conditions[2]).toMatchObject({ of: 0 });
    expect(moved.conditions[3]).toMatchObject({ conditions: [5, 0] });
    // To a free slot only the condition and its references move.
    const free = changed(setSignal(plan(), 0, 'sg3', SIGNALS));
    expect(free.tasks[0]?.condition).toBe(40);
    expect(free.conditions[3]).toMatchObject({ conditions: [40, 5] });
  });

  it("takes the lowest free slot for a new condition, its signal's for a signal condition, and refuses one past the last slot", () => {
    expect(changed(addCondition(plan(), 'always', DEFAULTS, SIGNALS)).conditions.at(-1)).toEqual({
      slot: 0,
      kind: 'always',
    });
    const waiting = changed(addCondition(plan(), 'signalRaised', { ...DEFAULTS, signal: 'sg3' }, SIGNALS));
    expect(waiting.conditions.at(-1)).toEqual({ kind: 'signalRaised', signal: 'sg3' });
    const full = plan({
      conditions: Array.from({ length: MAP_AI_CONDITION_SLOTS }, (_, slot) => ({
        slot,
        kind: 'always' as const,
      })),
    });
    expect(addCondition(full, 'always', DEFAULTS, SIGNALS)).toEqual({ refused: 'slotsFull' });
    expect(addCondition(plan({ conditions: [] }), 'delayedChange', DEFAULTS, SIGNALS)).toEqual({
      refused: 'noSource',
    });
  });

  it("picks a new signal condition's signal: the first whose slot the plan leaves free, else a new one", () => {
    const held = [
      { id: 'sg1' as const, slot: 3 },
      { id: 'sg2' as const, slot: 5 },
    ];
    const free = playersScript({ signals: [...held, { id: 'sg7', slot: 40 }] });
    expect(signalForCondition(free, plan())?.signal).toBe('sg7');
    const made = signalForCondition(playersScript({ signals: held }), plan());
    // Slot 0 is free of both the plan and the signals, and the new signal takes it.
    expect(made?.signal).toBe('sg3');
    expect(made?.script.signals.at(-1)).toEqual({ id: 'sg3', slot: 0 });
  });

  it('empties what waited for a removed condition, and refuses one a delay counts from', () => {
    const gone = changed(removeCondition(plan(), 0, SIGNALS));
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions.find((row) => row.kind === 'combined')).toMatchObject({ conditions: [null, 5] });
    expect(removeCondition(plan(), 1, SIGNALS)).toEqual({ refused: 'countedFrom', by: [2] });
  });

  it('takes away the conditions that wait for a signal that goes, emptying what waited for them', () => {
    expect(signalWaitUsers(plan(), 'sg1', SIGNALS)).toEqual({ delays: [], joined: [3], tasks: [0] });
    const gone = withoutSignalWaits(plan(), 'sg1', SIGNALS);
    expect(gone.conditions.map((row) => row.kind)).toEqual(['timerCycle', 'delayedChange', 'combined']);
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions[2]).toMatchObject({ conditions: [null, 5] });
    expect(withoutSignalWaits(plan(), 'sg3', SIGNALS)).toEqual(plan());
    // A delay counted from a waiting condition keeps the signal, as it keeps the condition.
    const counted = setDelayOf(plan(), 3);
    expect(signalWaitUsers(counted, 'sg1', SIGNALS).delays).toEqual([2]);
    expect(() => withoutSignalWaits(counted, 'sg1', SIGNALS)).toThrow(RangeError);
  });

  it("stores a task's cap of none and a running task as the absent fields", () => {
    const capped = setTaskField(plan(), 0, 'max', 0);
    expect(capped.tasks[0]).toMatchObject({ soldiers: { min: 1 } });
    expect(capped.tasks[0]).not.toHaveProperty('soldiers.max');
    expect(setTaskField(capped, 0, 'max', 7).tasks[0]).toMatchObject({ soldiers: { min: 1, max: 7 } });
    const off = setTaskField(plan(), 0, 'inactive', true);
    expect(off.tasks[0]).toMatchObject({ inactive: true, weight: 10 });
    expect(setTaskField(off, 0, 'inactive', false).tasks[0]).not.toHaveProperty('inactive');
    expect(() => setTaskField(plan(), 0, 'weight', 0)).toThrow();
  });

  it('keeps a name once among its conditions', () => {
    const named = changed(setConditionLabel(plan(), 0, ' Brama '));
    expect(named.conditions[0]?.label).toBe('Brama');
    expect(setConditionLabel(named, 1, 'Brama')).toEqual({ refused: 'nameTaken', name: 'Brama' });
    expect(changed(setConditionLabel(named, 0, '')).conditions[0]).not.toHaveProperty('label');
  });

  it('joins one condition for `not`, two for `either`, and from one to ten for the others', () => {
    expect(setCombinedRequire(plan(), 3, 'not').conditions[3]).toMatchObject({
      require: 'not',
      conditions: [3],
    });
    const single = setCombinedRequire(plan(), 3, 'not');
    expect(setCombinedRequire(single, 3, 'either').conditions[3]).toMatchObject({ conditions: [3, null] });
    expect(changed(addCombined(plan(), 3)).conditions[3]).toMatchObject({ conditions: [3, 5, null] });
    const one = changed(removeCombined(plan(), 3, 0));
    expect(removeCombined(one, 3, 0)).toEqual({ refused: 'combinedLast' });
  });

  it('adds a task at the end and takes one away', () => {
    expect(changed(addTask(plan(), 'defend', DEFAULTS)).tasks).toHaveLength(4);
    expect(removeTask(plan(), 0).tasks.map((task) => task.condition)).toEqual([5, 9]);
  });

  it('names a task, two alike if the author wishes, and takes the name off for an empty one', () => {
    const named = changed(setTaskLabel(plan(), 0, ' Brama '));
    expect(named.tasks[0]?.label).toBe('Brama');
    expect(changed(setTaskLabel(named, 2, 'Brama')).tasks[2]).toEqual({
      kind: 'disband',
      label: 'Brama',
      condition: 9,
    });
    expect(changed(setTaskLabel(named, 0, '  ')).tasks[0]).not.toHaveProperty('label');
    expect(setTaskLabel(named, 0, 'x'.repeat(MAX_LABEL_CHARS + 1))).toEqual({ refused: 'nameLong' });
  });

  it('writes a flag only while it is on, a delay counted from a condition turning off among them', () => {
    const sticky = setConditionField(plan(), 3, 'sticky', true);
    expect(sticky.conditions[3]).toMatchObject({ sticky: true });
    expect(setConditionField(sticky, 3, 'sticky', false).conditions[3]).not.toHaveProperty('sticky');
    const off = setConditionField(plan(), 2, 'onDeactivation', true);
    expect(off.conditions[2]).toMatchObject({ onDeactivation: true });
    expect(setConditionField(off, 2, 'onDeactivation', false)).toEqual(plan());
  });

  it('refuses a value the format cannot hold and takes an optional field off', () => {
    expect(() => setTaskField(plan(), 0, 'min', -1)).toThrow();
    const grouped = plan({
      tasks: [
        {
          kind: 'spawnPeople',
          weight: 100,
          condition: 'always',
          tribe: 'viking',
          job: 'soldier',
          point: 'p1',
          group: 'g1',
          count: 1,
          once: true,
        },
      ],
    });
    expect(setTaskField(grouped, 0, 'group', undefined).tasks[0]).not.toHaveProperty('group');
  });
});
