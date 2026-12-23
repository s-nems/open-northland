import type { ComputerSeat } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  conditionNames,
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
} from '../../../src/rules/sentences/plan.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();

/** Seat 2's plan: an unnamed condition `c7`, then one named „Gate”, `c4`. */
const plan: ComputerSeat = {
  seat: 2,
  conditions: [
    {
      id: 'c7',
      kind: 'buildingInArea',
      sticky: true,
      area: 'a1',
      seat: 'others',
      enemiesOnly: true,
    },
    {
      id: 'c4',
      kind: 'combined',
      label: 'Gate',
      require: 'any',
      conditions: ['c7', 'always', null, 'c30'],
    },
  ],
  tasks: [],
};

const names: PlanNames = {
  condition: conditionNames(plan, context),
  signal: (id) => (id === 'sg1' ? { label: 'Horn', number: 12 } : undefined),
  orders: (orders) => `game ${orders}`,
};
const condition = (row: ComputerSeat['conditions'][number]) =>
  sentenceText(planConditionSentence(row, plan.seat, context, names));
const task = (row: ComputerSeat['tasks'][number]) =>
  sentenceText(planTaskSentence(row, plan.seat, context, names));

describe('plan sentences', () => {
  it('open a task by when it runs: while or once its condition holds, through the match, or never', () => {
    const defend = {
      kind: 'defend',
      weight: 5,
      condition: 'c4',
      area: null,
      soldiers: { min: 1, max: 3 },
    } as const;
    expect(task(defend)).toBe('while "Gate": defend area=… min=1 max=3 weight=5');
    expect(task({ ...defend, condition: 'always' })).toBe('all match: defend area=… min=1 max=3 weight=5');
    expect(task({ kind: 'disband', condition: 'c7' })).toBe('when condition 8: let go');
    expect(task({ kind: 'disband', condition: 'always' })).toBe('at once: let go');
    expect(task({ kind: 'disband', condition: null })).toBe('…: let go');
  });

  it("read times in minutes and seconds, a seat the roster lacks and the soldiers stance in the game's words", () => {
    expect(condition({ id: 'c1', kind: 'timerCycle', delaySeconds: 0, onSeconds: 60, offSeconds: 533 })).toBe(
      'timer delay=0 s on=1 min off=8 min 53 s',
    );
    expect(condition({ id: 'c1', kind: 'randomTimeSinceStart', minSeconds: 300, maxSeconds: 600 })).toBe(
      'random time from=5 min to=10 min',
    );
    expect(condition({ id: 'c1', kind: 'seatDiedOut', seat: 6 })).toBe('dead player=6');
    expect(
      task({
        kind: 'attack',
        weight: 1,
        condition: 'never',
        area: 'a1',
        soldiers: { min: 0, max: 9 },
        rally: 'p1',
        orders: 'attack',
      }),
    ).toBe(
      'never: attack area=120, 88 (range 3 hexes (few)) min=0 max=9 weight=1 rally="Beach" stance=game attack',
    );
  });

  it("name a created person's people beside him only where it is not the seat's own, and show his group once he has one", () => {
    const create = {
      kind: 'spawnPeople',
      condition: 'always',
      figure: { profession: 'soldier' },
      point: 'p1',
      into: 'none',
      count: 3,
      once: true,
    } as const;
    const parts = (row: ComputerSeat['tasks'][number]) =>
      planTaskSentence(row, plan.seat, context, names).flatMap((part) =>
        part.kind === 'optional' ? [[part.field, part.shown]] : [],
      );
    expect(parts(create)).toEqual([['into', false]]);
    expect(parts({ ...create, into: 'gp200' })).toEqual([['into', true]]);
    expect(task({ ...create, into: 'gp200' })).toBe(
      'at once: create count=3 figure=job:soldier_unarmed point="Beach" group="Wave" +once',
    );
    expect(task({ ...create, figure: { tribe: 'frank', profession: 'soldier' } })).toContain(
      'figure=job:soldier_unarmed of tribe:frank',
    );
  });
});
