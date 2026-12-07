import { MAX_SCHEDULE_SECONDS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { ComputerSeat } from '../../src/script/computer.js';
import { computerSeat } from '../computer-seat.js';

const seat = computerSeat(3);
const accepts = (fields: object) => ComputerSeat.safeParse({ ...seat, ...fields }).success;

describe('computer seats', () => {
  it('combines one condition for not, two for either and one to ten otherwise', () => {
    const combining = (require: string, conditions: unknown[]) =>
      accepts({ conditions: [{ id: 'c1', kind: 'combined', sticky: true, require, conditions }] });
    expect(combining('not', ['c2'])).toBe(true);
    expect(combining('not', ['c2', 'sg3'])).toBe(false);
    expect(combining('either', ['c2'])).toBe(false);
    expect(combining('all', [])).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, at) => `c${at}`);
    expect(combining('any', eleven.slice(1))).toBe(true);
    expect(combining('any', eleven)).toBe(false);
  });

  it('names a condition c0..c99, and a reference by a condition id or a waited signal', () => {
    const named = (id: unknown, conditions: unknown[] = ['always']) =>
      accepts({ conditions: [{ id, kind: 'combined', require: 'any', conditions }] });
    expect([named('c0'), named('c99'), named('c100'), named('c07'), named(7)]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect([named('c1', ['sg99']), named('c1', ['sg100']), named('c1', [4])]).toEqual([true, false, false]);
    const delay = (of: unknown) =>
      accepts({ conditions: [{ id: 'c1', kind: 'delayedChange', of, delaySeconds: 1 }] });
    expect([delay('c2'), delay('sg2'), delay(null), delay('always')]).toEqual([true, true, true, false]);
  });

  it('keeps an unfilled condition, combined condition or place as null', () => {
    const unfilled = { weight: 1, condition: null, area: null, soldiers: { min: 0 } };
    const people = {
      kind: 'spawnPeople',
      weight: 1,
      condition: 'c5',
      figure: { profession: 'soldier' },
      into: 'none',
    };
    expect(
      accepts({
        conditions: [{ id: 'c1', kind: 'combined', require: 'not', conditions: [null] }],
        tasks: [
          { kind: 'defend', ...unfilled },
          { kind: 'attack', ...unfilled, rally: null, orders: 'attack' },
          { ...people, point: null, count: 4, once: true },
        ],
        idleArea: null,
      }),
    ).toBe(true);
    expect(accepts({ tasks: [{ ...people, count: 4, once: true }] })).toBe(false);
  });

  it('spawns people only into a people group, and takes any building without a house type', () => {
    const spawned = (people: string) =>
      accepts({
        tasks: [
          {
            kind: 'spawnPeople',
            weight: 1,
            condition: 'c5',
            figure: { tribe: 'frank', profession: 'soldier' },
            point: 'p1',
            into: people,
            count: 1,
          },
        ],
      });
    expect([spawned('gp4'), spawned('none'), spawned('gv4'), spawned('gb4')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const building = (fields: object) =>
      accepts({ conditions: [{ id: 'c1', kind: 'buildingInArea', area: 'a1', seat: 'others', ...fields }] });
    expect([building({}), building({ houseType: 'farm' })]).toEqual([true, true]);
  });

  it('counts the soldiers of a seat, at least one', () => {
    const counted = (seat: unknown, count: number) =>
      accepts({ conditions: [{ id: 'c1', kind: 'soldierCount', seat, count }] });
    expect([counted(2, 1), counted(2, 0), counted('any', 1), counted('wild', 1)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('lists its switched-off parts in their table order and leaves an empty list out', () => {
    expect(ComputerSeat.parse(seat).switchedOff).toEqual(['guideBuild', 'roadBuild']);
    expect(accepts({ switchedOff: ['houseUpgrade'] })).toBe(false);
    expect(accepts({ switchedOff: [] })).toBe(false);
  });

  it('holds the limits of its civilians, neither empty nor with a cap of none', () => {
    expect(accepts({ civilians: { cap: 1 } })).toBe(true);
    expect(accepts({ civilians: { cap: 0 } })).toBe(false);
    expect(accepts({ civilians: {} })).toBe(false);
    // The default target is read written out too.
    expect(accepts({ civilians: { target: 0 } })).toBe(true);
    expect(accepts({ civilians: { target: 80 } })).toBe(true);
  });

  it('writes a flag only as true', () => {
    expect(accepts({ disabled: true, planOnly: true })).toBe(true);
    expect(accepts({ disabled: false })).toBe(false);
    expect(accepts({ planOnly: false })).toBe(false);
    const sticky = (value: boolean) =>
      accepts({ conditions: [{ id: 'c1', kind: 'seatMet', sticky: value, seer: 0, seen: 1 }] });
    expect([sticky(true), sticky(false)]).toEqual([true, false]);
  });

  it('weighs a task from 1, marks an inactive one, and sets no cap by leaving the cap out', () => {
    const task = (fields: object, soldiers: object = { min: 0 }) =>
      accepts({ tasks: [{ kind: 'defend', condition: 'always', area: 'a1', soldiers, ...fields }] });
    expect(task({ weight: 1, label: 'gate' }, { min: 0, max: 1 })).toBe(true);
    expect(task({ weight: 0 })).toBe(false);
    expect(task({ weight: 1 }, { min: 0, max: 0 })).toBe(false);
    expect(task({ inactive: true, weight: 1 })).toBe(true);
    expect(task({ inactive: false, weight: 1 })).toBe(false);
  });

  it('counts times in whole seconds up to a hundred hours, and names a signal by its id', () => {
    const timer = (seconds: number) =>
      accepts({ conditions: [{ id: 'c1', kind: 'timeSinceStart', seconds }] });
    expect(timer(MAX_SCHEDULE_SECONDS)).toBe(true);
    expect(timer(MAX_SCHEDULE_SECONDS + 1)).toBe(false);
    expect(timer(1.5)).toBe(false);
    const signal = (fields: object) => accepts({ conditions: [{ kind: 'signalRaised', ...fields }] });
    expect(signal({ signal: 'sg3' })).toBe(true);
    expect(signal({ signal: 'sg3', id: 'c3' })).toBe(false);
    expect(signal({ signal: null })).toBe(false);
  });
});
