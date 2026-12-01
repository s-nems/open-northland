import type { ComputerSeat } from '@open-northland/data/map-format';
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

/** Seat 2's plan: an unnamed condition at slot 7, then one named „Gate” at slot 4. */
const plan: ComputerSeat = {
  seat: 2,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: [],
  conditions: [
    {
      slot: 7,
      kind: 'onHouseInRange',
      sticky: true,
      area: 'a1',
      player: 'any',
      enemiesOnly: true,
      houseType: 'any',
      finishedOnly: false,
    },
    {
      slot: 4,
      kind: 'onConditions',
      label: 'Gate',
      sticky: false,
      mode: 'any',
      slots: [7, 'always', null, 30],
    },
  ],
  tasks: [],
  unparsed: [],
};

const names: PlanNames = {
  condition: conditionNames(plan, context, new Map()),
  signal: (id) => (id === 'sg1' ? { label: 'Horn', number: 12 } : undefined),
  stance: (stance) => `game ${stance}`,
};
const condition = (row: ComputerSeat['conditions'][number]) =>
  sentenceText(planConditionSentence(row, plan.seat, context, names));
const task = (row: ComputerSeat['tasks'][number]) =>
  sentenceText(planTaskSentence(row, plan.seat, context, names));

describe('plan sentences', () => {
  it('name a condition by its name or a number its slot keeps, and a slot no condition holds as missing', () => {
    expect(plan.conditions.map(condition)).toEqual([
      'house any=another player area=120, 88 (range 3 hexes (few)) type=any building +enemies +sticky',
      'any of: condition 8, always, …, no such condition',
    ]);
  });

  it('open a task by when it runs: while or once its condition holds, through the match, or never', () => {
    const defend = { kind: 'defend', weight: 5, condition: 4, area: null, min: 1, max: 3 } as const;
    expect(task(defend)).toBe('while "Gate": defend area=… min=1 max=3 weight=5');
    expect(task({ ...defend, condition: 'always' })).toBe('all match: defend area=… min=1 max=3 weight=5');
    expect(task({ kind: 'selfDestroyPlayer', condition: 7 })).toBe('when condition 8: let go');
    expect(task({ kind: 'selfDestroyPlayer', condition: 'always' })).toBe('at once: let go');
    expect(task({ kind: 'selfDestroyPlayer', condition: null })).toBe('…: let go');
  });

  it("read times in minutes and seconds, a seat the roster lacks and the soldiers stance in the game's words", () => {
    expect(
      condition({ slot: 1, kind: 'onTimer', delaySeconds: 0, activeSeconds: 60, inactiveSeconds: 533 }),
    ).toBe('timer delay=0 s on=1 min off=8 min 53 s');
    expect(condition({ slot: 1, kind: 'onPlayerDead', player: 6 })).toBe('dead player=6');
    expect(
      task({
        kind: 'attack',
        weight: 1,
        condition: 'never',
        area: 'a1',
        min: 0,
        max: 9,
        rally: 'p1',
        stance: 'attack',
      }),
    ).toBe(
      'never: attack area=120, 88 (range 3 hexes (few)) min=0 max=9 weight=1 rally="Beach" stance=game attack',
    );
  });

  it("leave a created person's tribe out while it is the seat's own, and show its group once it has one", () => {
    const create = {
      kind: 'createCreatures',
      weight: 100,
      condition: 'always',
      tribe: 'viking',
      job: 'soldier',
      point: 'p1',
      count: 3,
      once: true,
    } as const;
    const parts = (row: ComputerSeat['tasks'][number]) =>
      planTaskSentence(row, plan.seat, context, names).flatMap((part) =>
        part.kind === 'optional' ? [[part.field, part.shown]] : [],
      );
    expect(parts(create)).toEqual([
      ['tribe', false],
      ['group', false],
    ]);
    expect(parts({ ...create, tribe: 'frank', group: 'g1' })).toEqual([
      ['tribe', true],
      ['group', true],
    ]);
    expect(task({ ...create, group: 'g1' })).toBe(
      'at once: create count=3 job=job:soldier point="Beach" group="Wave" +once',
    );
  });

  it('name the signal a condition waits for, or none for one the map lacks', () => {
    expect(condition({ kind: 'onExternal', signal: 'sg1', raised: true })).toBe('signal="Horn" +raised');
    expect(condition({ kind: 'onExternal', signal: 'sg2', raised: false })).toBe('signal=no signal');
  });

  it('read a task without a cap of soldiers, and one that never runs', () => {
    const defend = { kind: 'defend', weight: 5, condition: 'always', area: null, min: 1 } as const;
    expect(task(defend)).toBe('all match: defend area=… min=1 max=any weight=5');
    expect(task({ ...defend, inactive: true })).toBe('all match: defend area=… min=1 max=any weight=5 +off');
  });

  it("number a signal condition by its signal's slot", () => {
    const waiting: ComputerSeat = {
      ...plan,
      conditions: [{ kind: 'onExternal', signal: 'sg1', raised: false }],
    };
    expect(conditionNames(waiting, context, new Map([['sg1', 12]]))(12)).toBe('condition 13');
  });
});
