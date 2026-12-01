import { MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import { ComputerSeat, conditionSlot } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { RowDefaults } from '../../../src/players/plan/fields.js';
import {
  addCombined,
  addCondition,
  addTask,
  removeCombined,
  removeCondition,
  removeTask,
  setCombinedMode,
  setConditionLabel,
  setSignal,
  setTaskField,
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
    allDisabled: false,
    computerDisabled: false,
    disabledModules: [],
    conditions: [
      { kind: 'onExternal', signal: 'sg1', raised: false },
      { slot: 5, kind: 'onTimer', delaySeconds: 0, activeSeconds: 1, inactiveSeconds: 1 },
      {
        slot: 8,
        kind: 'onConditionChangeDelayed',
        sticky: false,
        source: 5,
        onActivation: true,
        delaySeconds: 5,
      },
      { slot: 9, kind: 'onConditions', sticky: false, mode: 'all', slots: [3, 5] },
    ],
    tasks: [
      { kind: 'defend', weight: 10, condition: 3, area: 'a1', min: 1, max: 5 },
      { kind: 'defend', weight: 30, condition: 5, area: 'a1', min: 1, max: 5 },
      { kind: 'selfDestroyPlayer', condition: 9 },
    ],
    unparsed: [],
    ...fields,
  });
}

/** `seat` with its delay counting from slot `source`. */
const setDelaySource = (seat: ComputerSeat, source: number): ComputerSeat => ({
  ...seat,
  conditions: seat.conditions.map((row) =>
    row.kind === 'onConditionChangeDelayed' ? { ...row, source } : row,
  ),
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
    expect(moved.conditions[2]).toMatchObject({ source: 0 });
    expect(moved.conditions[3]).toMatchObject({ slots: [5, 0] });
    // To a free slot only the condition and its references move.
    const free = changed(setSignal(plan(), 0, 'sg3', SIGNALS));
    expect(free.tasks[0]?.condition).toBe(40);
    expect(free.conditions[3]).toMatchObject({ slots: [40, 5] });
  });

  it("takes the lowest free slot for a new condition, its signal's for a signal condition, and refuses one past the last slot", () => {
    expect(changed(addCondition(plan(), 'true', DEFAULTS, SIGNALS)).conditions.at(-1)).toEqual({
      slot: 0,
      kind: 'true',
    });
    const waiting = changed(addCondition(plan(), 'onExternal', { ...DEFAULTS, signal: 'sg3' }, SIGNALS));
    expect(waiting.conditions.at(-1)).toEqual({ kind: 'onExternal', signal: 'sg3', raised: false });
    const full = plan({
      conditions: Array.from({ length: MAP_AI_CONDITION_SLOTS }, (_, slot) => ({
        slot,
        kind: 'true' as const,
      })),
    });
    expect(addCondition(full, 'true', DEFAULTS, SIGNALS)).toEqual({ refused: 'slotsFull' });
    expect(addCondition(plan({ conditions: [] }), 'onConditionChangeDelayed', DEFAULTS, SIGNALS)).toEqual({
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
    expect(gone.conditions.find((row) => row.kind === 'onConditions')).toMatchObject({ slots: [null, 5] });
    expect(removeCondition(plan(), 1, SIGNALS)).toEqual({ refused: 'countedFrom', by: [2] });
  });

  it('takes away the conditions that wait for a signal that goes, emptying what waited for them', () => {
    expect(signalWaitUsers(plan(), 'sg1', SIGNALS)).toEqual({ delays: [], joined: [3], tasks: [0] });
    const gone = withoutSignalWaits(plan(), 'sg1', SIGNALS);
    expect(gone.conditions.map((row) => row.kind)).toEqual([
      'onTimer',
      'onConditionChangeDelayed',
      'onConditions',
    ]);
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions[2]).toMatchObject({ slots: [null, 5] });
    expect(withoutSignalWaits(plan(), 'sg3', SIGNALS)).toEqual(plan());
    // A delay counted from a waiting condition keeps the signal, as it keeps the condition.
    const counted = setDelaySource(plan(), 3);
    expect(signalWaitUsers(counted, 'sg1', SIGNALS).delays).toEqual([2]);
    expect(() => withoutSignalWaits(counted, 'sg1', SIGNALS)).toThrow(RangeError);
  });

  it("stores a task's cap of none and a running task as the absent fields", () => {
    const capped = setTaskField(plan(), 0, 'max', 0);
    expect(capped.tasks[0]).not.toHaveProperty('max');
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
    expect(setCombinedMode(plan(), 3, 'not').conditions[3]).toMatchObject({ mode: 'not', slots: [3] });
    const single = setCombinedMode(plan(), 3, 'not');
    expect(setCombinedMode(single, 3, 'either').conditions[3]).toMatchObject({ slots: [3, null] });
    expect(changed(addCombined(plan(), 3)).conditions[3]).toMatchObject({ slots: [3, 5, null] });
    const one = changed(removeCombined(plan(), 3, 0));
    expect(removeCombined(one, 3, 0)).toEqual({ refused: 'combinedLast' });
  });

  it('keeps a kept line after as many tasks as stood before it', () => {
    const kept = plan({ unparsed: [{ key: 'AI_MainTask_BuildHouse', values: ['1'], at: 2 }] });
    expect(removeTask(kept, 0).unparsed[0]?.at).toBe(1);
    expect(removeTask(kept, 2).unparsed[0]?.at).toBe(2);
    expect(changed(addTask(kept, 'defend', DEFAULTS)).unparsed[0]?.at).toBe(2);
  });

  it('refuses a value the format cannot hold and takes an optional field off', () => {
    expect(() => setTaskField(plan(), 0, 'min', -1)).toThrow();
    const grouped = plan({
      tasks: [
        {
          kind: 'createCreatures',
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
