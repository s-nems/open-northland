import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { replaceUnits, untaggedCounters } from '../../src/players/units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const scriptOf = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue')], units, ...fields });

describe('units of a seat', () => {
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
      seats: [seatRow(0, 'blue'), seatRow(1, 'red', { control: 'none' })],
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
      require: 'all',
      conditions,
      actions: [],
    });
    const houses = (player: number, buildings: string) => ({
      kind: 'buildingCount',
      seat: player,
      houseType: 'house',
      count: 3,
      buildings,
    });
    const script = scriptOf([], {
      folders: [
        {
          id: 'f1',
          rules: [
            rule('r1', [houses(0, 'none')]),
            rule('r2', [houses(1, 'none')]),
            rule('r3', [houses(0, 'g1')]),
            rule('r4', [{ kind: 'peopleInArea', people: 'untagged', area: 'a1' }]),
          ],
        },
      ],
    });
    expect(untaggedCounters(script, 0)).toEqual(['r1', 'r4']);
  });
});
