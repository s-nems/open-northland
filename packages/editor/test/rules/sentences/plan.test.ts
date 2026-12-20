import type { ComputerSeat } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  conditionNames,
  type PlanNames,
  planConditionSentence,
  planTaskDeed,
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
  it('name a condition by its name or a number its slot keeps, and one the plan lacks as missing', () => {
    expect(plan.conditions.map(condition)).toEqual([
      'house others=another player area=120, 88 (range 3 hexes (few)) type=any building +enemies +sticky',
      'any of: condition 8, always, …, no such condition',
    ]);
  });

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

  it('read what a task does without when it runs', () => {
    const deed = (row: ComputerSeat['tasks'][number]) =>
      sentenceText(planTaskDeed(row, plan.seat, context, names));
    expect(deed({ kind: 'disband', condition: 'c7' })).toBe('let go');
    expect(deed({ kind: 'disband', condition: null })).toBe('let go');
    const defend = {
      kind: 'defend',
      weight: 5,
      condition: 'always',
      area: null,
      soldiers: { min: 1 },
    } as const;
    expect(deed({ ...defend, inactive: true })).toBe('defend area=… min=1 max=any weight=5 +off');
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

  it('name the signal a condition waits for, or none for one the map lacks', () => {
    expect(condition({ kind: 'signalRaised', signal: 'sg1', raisedAtStart: true })).toBe(
      'signal="Horn" +raised',
    );
    expect(condition({ kind: 'signalRaised', signal: 'sg2' })).toBe('signal=no signal');
  });

  it('read a task without a cap of soldiers, and one that never runs', () => {
    const defend = {
      kind: 'defend',
      weight: 5,
      condition: 'always',
      area: null,
      soldiers: { min: 1 },
    } as const;
    expect(task(defend)).toBe('all match: defend area=… min=1 max=any weight=5');
    expect(task({ ...defend, inactive: true })).toBe('all match: defend area=… min=1 max=any weight=5 +off');
  });

  it('read the kinds of the format’s own: a tally, a comparison, the parts listed, each time it turns true', () => {
    expect(
      [
        { id: 'c1', kind: 'casualtyCount', seat: 0, tally: 'peopleKilled', count: 3 },
        { id: 'c2', kind: 'counterIs', counter: 'ct1', comparison: 'atMost', value: -2 },
        { id: 'c3', kind: 'goodsAmount', seat: 1, good: 'wood', amount: 0 },
      ].map((row) => condition(row as ComputerSeat['conditions'][number])),
    ).toEqual([
      'casualties player=0 people killed count=3',
      'counter="Waves" <= value=-2',
      'goods player=1 amount=0 good=good:wood',
    ]);
    expect(task({ kind: 'setParts', condition: 'c4', parts: ['houseBuild', 'military'], on: false })).toBe(
      'each time "Gate": parts off building, army',
    );
    expect(task({ kind: 'switchOnRule', condition: 'always', rule: 'r1' })).toBe(
      'at once: rule=#41 "Wave 2"',
    );
  });

  it("read a patrol's route by its ends, its pause and a landing's ship only while set, a build's count of none as one and a towers' crew of none as every post", () => {
    const patrol: ComputerSeat['tasks'][number] = {
      kind: 'patrol',
      weight: 2,
      condition: 'always',
      soldiers: { min: 1 },
      route: 'rt1',
      orders: 'attack',
    };
    expect(task(patrol)).toBe(
      'all match: patrol route=4, 6 to 30, 22 min=1 max=any weight=2 stance=game attack',
    );
    expect(task({ ...patrol, route: null })).toContain('patrol route=… ');
    expect(task({ ...patrol, pauseSeconds: 90 })).toMatch(/ pause=\S/);
    expect(task({ kind: 'build', condition: 'c4', houseType: 'hall', area: null })).toBe(
      'while "Gate": build count=1 type=houseType:hall area=…',
    );
    const landing: ComputerSeat['tasks'][number] = {
      kind: 'landing',
      weight: 1,
      condition: 'always',
      area: null,
      soldiers: { min: 1 },
      rally: 'p1',
      landAt: null,
      orders: 'attack',
    };
    expect(task(landing)).toBe(
      'all match: land area=… min=1 max=any weight=1 rally="Beach" shore=… stance=game attack',
    );
    expect(task({ ...landing, vehicleType: 'skiff' })).toContain(' ship=vehicleType:skiff ');
    expect(task({ kind: 'manTowers', condition: 'always' })).toBe('all match: man towers archers=every post');
    expect(task({ kind: 'manTowers', condition: 'c4', archers: 5 })).toBe(
      'while "Gate": man towers archers=5',
    );
  });

  it("name a signal condition by its signal and number it by the signal's slot", () => {
    const waiting: ComputerSeat = {
      ...plan,
      conditions: [{ kind: 'signalRaised', signal: 'sg1' }],
    };
    expect(conditionNames(waiting, context)('sg1')).toBe('condition 2');
  });
});
