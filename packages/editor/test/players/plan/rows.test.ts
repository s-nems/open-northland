import { MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import { type ComputerSeat, ScriptDocument } from '@open-northland/data/map-format';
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
  setSignalSlot,
  setTaskField,
} from '../../../src/players/plan/rows.js';

const DEFAULTS: RowDefaults = { seat: 1, other: 0, tribe: 'viking', job: 'soldier', ticksPerSecond: 12 };

/** Seat 1's plan: a signal's condition at slot 3, a timer at slot 5 counted from by a delay at 8, a
 *  combination at 9 of 3 and 5, and tasks waiting for 3, 5 and 9. */
function plan(fields: Partial<ComputerSeat> = {}): ComputerSeat {
  const parsed = ScriptDocument.shape.computer.parse([
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [
        { slot: 3, kind: 'onExternal', raised: false },
        { slot: 5, kind: 'onTimer', delayTicks: 0, activeTicks: 12, inactiveTicks: 12 },
        {
          slot: 8,
          kind: 'onConditionChangeDelayed',
          sticky: false,
          source: 5,
          onActivation: true,
          delayTicks: 60,
        },
        { slot: 9, kind: 'onConditions', sticky: false, mode: 'all', slots: [3, 5] },
      ],
      tasks: [
        { kind: 'defend', priority: 10, condition: 3, area: 'a1', min: 1, max: 5 },
        { kind: 'defend', priority: 30, condition: 5, area: 'a1', min: 1, max: 5 },
        { kind: 'selfDestroyPlayer', condition: 9 },
      ],
      unparsed: [],
      ...fields,
    },
  ]);
  const [seat] = parsed;
  if (seat === undefined) throw new Error('no plan');
  return seat;
}

const changed = (change: ReturnType<typeof addCondition>): ComputerSeat => {
  if (!('plan' in change)) throw new Error(`refused: ${change.refused}`);
  return change.plan;
};

describe('a computer plan', () => {
  it('moves a condition to the slot of the signal picked, the one there to the lowest free slot, and every reference with them', () => {
    // The timer holds slot 5: it moves to slot 0, the lowest free, and the signal's condition to 5.
    const moved = changed(setSignalSlot(plan(), 0, 5));
    expect(moved.conditions.map((row) => row.slot)).toEqual([5, 0, 8, 9]);
    expect(moved.tasks.map((task) => task.condition)).toEqual([5, 0, 9]);
    expect(moved.conditions[2]).toMatchObject({ source: 0 });
    expect(moved.conditions[3]).toMatchObject({ slots: [5, 0] });
    // To a free slot only the condition and its references move.
    const free = changed(setSignalSlot(plan(), 0, 40));
    expect(free.tasks[0]?.condition).toBe(40);
    expect(free.conditions[3]).toMatchObject({ slots: [40, 5] });
  });

  it('takes the lowest free slot for a new condition and refuses one past the last slot', () => {
    expect(changed(addCondition(plan(), 'true', DEFAULTS)).conditions.at(-1)).toEqual({
      slot: 0,
      kind: 'true',
    });
    const full = plan({
      conditions: Array.from({ length: MAP_AI_CONDITION_SLOTS }, (_, slot) => ({
        slot,
        kind: 'true' as const,
      })),
    });
    expect(addCondition(full, 'true', DEFAULTS)).toEqual({ refused: 'slotsFull' });
    expect(addCondition(plan({ conditions: [] }), 'onConditionChangeDelayed', DEFAULTS)).toEqual({
      refused: 'noSource',
    });
  });

  it('empties what waited for a removed condition, and refuses one a delay counts from', () => {
    const gone = changed(removeCondition(plan(), 0));
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions.find((row) => row.slot === 9)).toMatchObject({ slots: [null, 5] });
    expect(removeCondition(plan(), 1)).toEqual({ refused: 'countedFrom', by: [2] });
  });

  it('keeps a name once among its conditions', () => {
    const named = changed(setConditionLabel(plan(), 0, ' Brama '));
    expect(named.conditions[0]?.label).toBe('Brama');
    expect(setConditionLabel(named, 1, 'Brama')).toEqual({ refused: 'nameTaken' });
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
          priority: 100,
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
