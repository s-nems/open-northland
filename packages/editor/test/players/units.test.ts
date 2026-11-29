import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  removalEffects,
  replaceUnits,
  startsLost,
  untaggedCounters,
  withoutUnits,
} from '../../src/players/units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const scriptOf = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue')], units, ...fields });

describe('units of a seat', () => {
  it('a unit leaves with the family links, homes, workplaces and crews that name it', () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 5, hy: 5, seat: 0, house: 'home', level: 0 },
      { id: 'u2', kind: 'vehicle', hx: 9, hy: 9, seat: 0, tribe: 'viking', vehicle: 'ship_small' },
      { id: 'u3', kind: 'person', hx: 6, hy: 6, seat: 0, tribe: 'viking', job: 'woman', attachedTo: ['u1'] },
      {
        id: 'u4',
        kind: 'person',
        hx: 7,
        hy: 7,
        seat: 0,
        tribe: 'viking',
        job: 'civilist',
        crews: { vehicle: 'u2', inside: true },
      },
    ];
    const script = scriptOf(units, { families: [{ kind: 'marry', woman: 'u3', man: 'u4' }] });
    const left = withoutUnits(script, new Set(['u1', 'u2', 'u3']));
    expect(left.units).toEqual([
      { id: 'u4', kind: 'person', hx: 7, hy: 7, seat: 0, tribe: 'viking', job: 'civilist' },
    ]);
    expect(left.families).toEqual([]);
  });

  it('a unit that finds no node refuses the whole edit', () => {
    const tiny = testGround(2, 1);
    const wanted = Array.from({ length: 3 }, () => ({
      unit: { kind: 'person' as const, seat: 0, tribe: 'viking', job: 'woman' },
      at: { hx: 0, hy: 0 },
    }));
    expect(replaceUnits(scriptOf([]), new Set(), wanted, tiny)).toEqual({ refused: 'noRoom' });
  });

  it("every unit of the map that stays takes its ground, another seat's too, which the drawn world may not show", () => {
    // Seat 1 is closed, so the world holds none of its units: only the documents do.
    const theirs: Unit = { id: 'u7', kind: 'building', hx: 10, hy: 10, seat: 1, house: 'hq', level: 0 };
    const script = playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red', { type: 'none' })],
      units: [theirs],
    });
    const ground = testGround(40, 40);
    const woman = { kind: 'person' as const, seat: 0, tribe: 'viking', job: 'woman' };
    const change = replaceUnits(script, new Set(), [{ unit: woman, at: { hx: 10, hy: 10 } }], ground);
    if ('refused' in change) throw new Error('the woman finds a node');
    expect(change.placed.map(({ hx, hy }) => [hx, hy])).not.toContainEqual([10, 10]);
    const hq = { kind: 'building' as const, seat: 0, house: 'hq', level: 0 };
    expect(
      replaceUnits(script, new Set(), [{ unit: hq, at: { hx: 11, hy: 10 } }], ground, { exactFirst: true }),
    ).toEqual({
      refused: 'taken',
      by: theirs,
    });
  });

  it('says which groups a removal leaves empty and how many lines name what goes', () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 5, hy: 5, seat: 0, house: 'hq', level: 0, group: 'g1' },
      { id: 'u2', kind: 'building', hx: 9, hy: 5, seat: 0, house: 'hq', level: 0, group: 'g2' },
      { id: 'u3', kind: 'building', hx: 9, hy: 9, seat: 0, house: 'hq', level: 0, group: 'g2' },
      {
        id: 'u4',
        kind: 'person',
        hx: 6,
        hy: 6,
        seat: 0,
        tribe: 'viking',
        job: 'woman',
        attachedTo: ['u1', 'u2'],
      },
    ];
    const groups = [
      { id: 'g1', kind: 'buildings', number: 1 },
      { id: 'g2', kind: 'buildings', number: 2 },
    ];
    const script = scriptOf(units, { groups });
    expect(removalEffects(script, new Set(['u1', 'u2']))).toEqual({ emptied: [groups[0]], links: 2 });
  });

  it('a removal loses the start of a seat whose every headquarters goes, with the goods they hold', () => {
    const hq = (id: `u${number}`, seat: number, count: number): Unit => ({
      id,
      kind: 'building',
      hx: 5,
      hy: 5,
      seat,
      house: 'hq',
      level: 0,
      stock: [{ good: 'wood', count }],
    });
    const script = playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red')],
      units: [hq('u1', 1, 4), hq('u2', 0, 2), hq('u3', 0, 3)],
    });
    const isHeadquarters = (house: string) => house === 'hq';
    // Seat 0 keeps its other headquarters; seat 1 loses its only one.
    expect(startsLost(script, new Set(['u1', 'u2']), isHeadquarters)).toEqual([{ seat: 1, goods: 4 }]);
    expect(startsLost(script, new Set(['u1', 'u2', 'u3']), isHeadquarters)).toEqual([
      { seat: 0, goods: 5 },
      { seat: 1, goods: 4 },
    ]);
  });

  it("a building moves a unit of the edited start off its walls, and refuses over any other, the seat's own included", () => {
    const ground = testGround(40, 40);
    const hq = { kind: 'building' as const, seat: 0, house: 'hq', level: 0 };
    const mine: Unit = { id: 'u2', kind: 'person', hx: 11, hy: 10, seat: 0, tribe: 'viking', job: 'woman' };
    const wanted = [{ unit: hq, at: { hx: 10, hy: 10 } }];
    const change = replaceUnits(scriptOf([mine]), new Set(), wanted, ground, {
      exactFirst: true,
      start: new Set(['u2']),
    });
    if ('refused' in change) throw new Error('the headquarters stands');
    const moved = change.script.units.find((unit) => unit.id === 'u2');
    expect(moved === undefined ? null : [moved.hx, moved.hy]).not.toEqual([11, 10]);
    expect(change.placed.map((unit) => unit.id)).toContain('u2');
    // The seat's own unit outside the start stays, and so does another seat's.
    expect(replaceUnits(scriptOf([mine]), new Set(), wanted, ground, { exactFirst: true })).toEqual({
      refused: 'taken',
      by: mine,
    });
    const theirs: Unit = { ...mine, seat: 1 };
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: [theirs] });
    expect(replaceUnits(script, new Set(), wanted, ground, { exactFirst: true })).toEqual({
      refused: 'taken',
      by: theirs,
    });
  });

  it("finds the rules that count or find a seat's units without a group", () => {
    const rule = (id: string, conditions: readonly unknown[]) => ({
      id,
      active: true,
      visible: false,
      require: 'all',
      conditions,
      actions: [],
    });
    const houses = (player: number, buildings: string) => ({
      op: 'BuildHouses',
      player,
      houseType: 'house',
      amount: 3,
      buildings,
    });
    const script = scriptOf([], {
      folders: [
        {
          id: 'f1',
          rules: [
            rule('r1', [houses(0, 'untagged')]),
            rule('r2', [houses(1, 'untagged')]),
            rule('r3', [houses(0, 'g1')]),
            rule('r4', [{ op: 'FindPosByHumans', people: 'untagged', area: 'a1' }]),
          ],
        },
      ],
    });
    expect(untaggedCounters(script, 0)).toEqual(['r1', 'r4']);
  });
});
