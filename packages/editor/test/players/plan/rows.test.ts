import { MAP_AI_CONDITION_SLOTS, MAX_SCHEDULE_SECONDS } from '@open-northland/data';
import { ComputerSeat, type ConditionRef, conditionRef, MAX_LABEL_CHARS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type PlanPeople, planPick, planValue, type RowDefaults } from '../../../src/players/plan/fields.js';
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
import { PEOPLE } from '../../fixtures/people.js';
import { playersScript } from '../../fixtures/players.js';

const DEFAULTS: RowDefaults = {
  seat: 1,
  other: 0,
  figure: { profession: 'soldier' },
  good: 'wood',
  house: 'hall',
  signal: null,
  counter: null,
};
/** Seat 1 is a viking's. */
const OF: PlanPeople = { people: PEOPLE, seatTribe: 'viking' };
const refsOf = (seat: ComputerSeat) => seat.conditions.map(conditionRef);

/** Seat 1's plan: a condition waiting for signal `sg3`, a timer `c5` a delay `c8` counts from, a
 *  combination `c9` of the two, and tasks waiting for `sg3`, `c5` and `c9`. */
function plan(fields: Partial<ComputerSeat> = {}): ComputerSeat {
  return ComputerSeat.parse({
    seat: 1,
    conditions: [
      { kind: 'signalRaised', signal: 'sg3' },
      { id: 'c5', kind: 'timerCycle', delaySeconds: 0, onSeconds: 1, offSeconds: 1 },
      { id: 'c8', kind: 'delayedChange', of: 'c5', delaySeconds: 5 },
      { id: 'c9', kind: 'combined', require: 'all', conditions: ['sg3', 'c5'] },
    ],
    tasks: [
      { kind: 'defend', weight: 10, condition: 'sg3', area: 'a1', soldiers: { min: 1, max: 5 } },
      { kind: 'defend', weight: 30, condition: 'c5', area: 'a1', soldiers: { min: 1, max: 5 } },
      { kind: 'disband', condition: 'c9' },
    ],
    ...fields,
  });
}

/** `seat` with its delay counting from `of`. */
const setDelayOf = (seat: ComputerSeat, of: ConditionRef): ComputerSeat => ({
  ...seat,
  conditions: seat.conditions.map((row) => (row.kind === 'delayedChange' ? { ...row, of } : row)),
});

const changed = (change: ReturnType<typeof addCondition>): ComputerSeat => {
  if (!('plan' in change)) throw new Error(`refused: ${change.refused}`);
  return change.plan;
};

describe('a computer plan', () => {
  it('renames a condition whose id holds the slot of the signal picked to the lowest free one, and every reference with each', () => {
    // The timer holds slot 5: it becomes c0, the lowest free, and the signal's condition is named sg5.
    const moved = changed(setSignal(plan(), 0, 'sg5'));
    expect(refsOf(moved)).toEqual(['sg5', 'c0', 'c8', 'c9']);
    expect(moved.tasks.map((task) => task.condition)).toEqual(['sg5', 'c0', 'c9']);
    expect(moved.conditions[2]).toMatchObject({ of: 'c0' });
    expect(moved.conditions[3]).toMatchObject({ conditions: ['sg5', 'c0'] });
    // To a free slot only the condition's name and its references change.
    const free = changed(setSignal(plan(), 0, 'sg40'));
    expect(refsOf(free)).toEqual(['sg40', 'c5', 'c8', 'c9']);
    expect(free.tasks[0]?.condition).toBe('sg40');
    expect(free.conditions[3]).toMatchObject({ conditions: ['sg40', 'c5'] });
  });

  it('takes the lowest free slot for a new condition, a signal condition the one its signal names, and refuses one past the last slot', () => {
    expect(changed(addCondition(plan(), 'always', DEFAULTS)).conditions.at(-1)).toEqual({
      id: 'c0',
      kind: 'always',
    });
    const waiting = changed(addCondition(plan(), 'signalRaised', { ...DEFAULTS, signal: 'sg40' }));
    expect(waiting.conditions.at(-1)).toEqual({ kind: 'signalRaised', signal: 'sg40' });
    const full = plan({
      conditions: Array.from({ length: MAP_AI_CONDITION_SLOTS }, (_, slot) => ({
        id: `c${slot}` as const,
        kind: 'always' as const,
      })),
    });
    expect(addCondition(full, 'always', DEFAULTS)).toEqual({ refused: 'slotsFull' });
    // A delay counts from the first condition, or from one the author picks later.
    expect(
      changed(addCondition(plan({ conditions: [] }), 'delayedChange', DEFAULTS)).conditions,
    ).toMatchObject([{ id: 'c0', kind: 'delayedChange', of: null }]);
  });

  it("picks a new signal condition's signal: the first whose slot the plan leaves free, else a new one", () => {
    const held = [{ id: 'sg3' as const }, { id: 'sg5' as const }];
    const free = playersScript({ signals: [...held, { id: 'sg40' }] });
    expect(signalForCondition(free, plan())?.signal).toBe('sg40');
    const made = signalForCondition(playersScript({ signals: held }), plan());
    // Slot 0 is free of both the plan and the signals, and the new signal takes it.
    expect(made?.signal).toBe('sg0');
    expect(made?.script.signals.at(-1)).toEqual({ id: 'sg0' });
  });

  it('empties every reference to a removed condition, a delay counting from it among them', () => {
    const gone = removeCondition(plan(), 0);
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions.find((row) => row.kind === 'combined')).toMatchObject({
      conditions: [null, 'c5'],
    });
    const timer = removeCondition(plan(), 1);
    expect(timer.conditions[1]).toMatchObject({ kind: 'delayedChange', of: null });
    expect(timer.tasks.map((task) => task.condition)).toEqual(['sg3', null, 'c9']);
  });

  it('takes away the conditions that wait for a signal that goes, emptying what named them', () => {
    expect(signalWaitUsers(plan(), 'sg3')).toEqual({ conditions: [3], tasks: [0] });
    const gone = withoutSignalWaits(plan(), 'sg3');
    expect(gone.conditions.map((row) => row.kind)).toEqual(['timerCycle', 'delayedChange', 'combined']);
    expect(gone.tasks[0]?.condition).toBeNull();
    expect(gone.conditions[2]).toMatchObject({ conditions: [null, 'c5'] });
    expect(withoutSignalWaits(plan(), 'sg40')).toEqual(plan());
    // A delay counted from a waiting condition is emptied with the rest.
    const counted = setDelayOf(plan(), 'sg3');
    expect(signalWaitUsers(counted, 'sg3').conditions).toEqual([2, 3]);
    expect(withoutSignalWaits(counted, 'sg3').conditions[1]).toMatchObject({ of: null });
  });

  it("stores a task's cap of none, a full tower crew and a running task as the absent fields", () => {
    const capped = setTaskField(plan(), 0, 'max', 0, OF);
    expect(capped.tasks[0]).toMatchObject({ soldiers: { min: 1 } });
    expect(capped.tasks[0]).not.toHaveProperty('soldiers.max');
    expect(setTaskField(capped, 0, 'max', 7, OF).tasks[0]).toMatchObject({ soldiers: { min: 1, max: 7 } });
    const towers = changed(addTask(plan(), 'manTowers', DEFAULTS));
    const crew = towers.tasks.length - 1;
    const five = setTaskField(towers, crew, 'archers', 5, OF);
    expect(five.tasks[crew]).toMatchObject({ kind: 'manTowers', archers: 5 });
    expect(setTaskField(five, crew, 'archers', 0, OF).tasks[crew]).not.toHaveProperty('archers');
    const off = setTaskField(plan(), 0, 'inactive', true, OF);
    expect(off.tasks[0]).toMatchObject({ inactive: true, weight: 10 });
    expect(setTaskField(off, 0, 'inactive', false, OF).tasks[0]).not.toHaveProperty('inactive');
    expect(() => setTaskField(plan(), 0, 'weight', 0, OF)).toThrow();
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
      conditions: ['sg3'],
    });
    const single = setCombinedRequire(plan(), 3, 'not');
    expect(setCombinedRequire(single, 3, 'either').conditions[3]).toMatchObject({
      conditions: ['sg3', null],
    });
    expect(changed(addCombined(plan(), 3)).conditions[3]).toMatchObject({ conditions: ['sg3', 'c5', null] });
    const one = changed(removeCombined(plan(), 3, 0));
    expect(removeCombined(one, 3, 0)).toEqual({ refused: 'combinedLast' });
  });

  it('bounds the fewest seconds of a random time by its most, and its most by its fewest', () => {
    const random = changed(addCondition(plan(), 'randomTimeSinceStart', DEFAULTS));
    const at = random.conditions.length - 1;
    const row = random.conditions[at];
    if (row === undefined) throw new Error('fixture: no new condition');
    expect(row).toMatchObject({ kind: 'randomTimeSinceStart', minSeconds: 300, maxSeconds: 600 });
    expect(planPick(row, 'minSeconds')).toEqual({ kind: 'time', bounds: { min: 0, max: 600 } });
    expect(planPick(row, 'maxSeconds')).toEqual({
      kind: 'time',
      bounds: { min: 300, max: MAX_SCHEDULE_SECONDS },
    });
    expect(setConditionField(random, at, 'minSeconds', 600).conditions[at]).toMatchObject({
      minSeconds: 600,
    });
    expect(() => setConditionField(random, at, 'minSeconds', 601)).toThrow();
  });

  it('starts a patrol on no route, its route slot picking among the routes', () => {
    const patrol = changed(addTask(plan(), 'patrol', DEFAULTS));
    const row = patrol.tasks[3];
    expect(row).toMatchObject({ kind: 'patrol', route: null });
    if (row === undefined) throw new Error('fixture: no new task');
    expect(planPick(row, 'route')).toEqual({ kind: 'place', place: 'route' });
    expect(setTaskField(patrol, 3, 'route', 'rt1', OF).tasks[3]).toMatchObject({ route: 'rt1' });
  });

  it('adds a task at the end and takes one away', () => {
    expect(changed(addTask(plan(), 'defend', DEFAULTS)).tasks).toHaveLength(4);
    expect(removeTask(plan(), 0).tasks.map((task) => task.condition)).toEqual(['c5', 'c9']);
  });

  it('names a task, two alike if the author wishes, and takes the name off for an empty one', () => {
    const named = changed(setTaskLabel(plan(), 0, ' Brama '));
    expect(named.tasks[0]?.label).toBe('Brama');
    expect(changed(setTaskLabel(named, 2, 'Brama')).tasks[2]).toEqual({
      kind: 'disband',
      label: 'Brama',
      condition: 'c9',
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

  it('refuses a value the format cannot hold and takes a cap off', () => {
    expect(() => setTaskField(plan(), 0, 'min', -1, OF)).toThrow();
    const grouped = plan({
      tasks: [
        {
          kind: 'spawnPeople',
          condition: 'always',
          figure: { profession: 'soldier' },
          point: 'p1',
          into: 'gp1',
          count: 1,
          once: true,
        },
      ],
    });
    expect(setTaskField(grouped, 0, 'into', 'none', OF).tasks[0]).toHaveProperty('into', 'none');
    expect(setTaskField(grouped, 0, 'once', false, OF).tasks[0]).not.toHaveProperty('once');
  });

  it('writes a created person’s figure whole, leaving out the people of the plan’s seat but a hero’s', () => {
    const creating = changed(addTask(plan({ tasks: [] }), 'spawnPeople', DEFAULTS));
    const [task] = creating.tasks;
    if (task === undefined) throw new Error('the task was added');
    expect(planValue(task, 'figure')).toEqual({ profession: 'soldier' });
    const archer = { profession: 'soldier', weapon: 'bow_long' };
    expect(setTaskField(creating, 0, 'figure', { ...archer, tribe: 'viking' }, OF).tasks[0]).toMatchObject({
      figure: archer,
    });
    const frank = setTaskField(creating, 0, 'figure', { ...archer, tribe: 'frank' }, OF);
    expect(frank.tasks[0]).toMatchObject({ figure: { ...archer, tribe: 'frank' } });
    const hero = { tribe: 'viking', profession: 'hero', hero: 'bjarni' };
    expect(setTaskField(creating, 0, 'figure', hero, OF).tasks[0]).toMatchObject({ figure: hero });
    expect(setTaskField(creating, 0, 'figure', { species: 'weresnake' }, OF).tasks[0]).toMatchObject({
      figure: { species: 'weresnake' },
    });
  });
});
