import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { replaceUnits, untaggedCounters } from '../../src/players/units.js';
import { oneSeatScript, playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

describe('units of a seat', () => {
  it('a unit that finds no node refuses the whole edit', () => {
    const tiny = testGround(2, 1);
    const wanted = Array.from({ length: 3 }, () => ({
      unit: { kind: 'person', seat: 0, profession: 'civilian', sex: 'female' } as const,
      at: { hx: 0, hy: 0 },
    }));
    expect(replaceUnits(oneSeatScript([]), new Set(), wanted, tiny)).toEqual({ refused: 'noRoom' });
  });

  it("every unit of the map that stays takes its ground, another seat's too, which the drawn world may not show", () => {
    // Seat 1 is closed, so the world holds none of its units: only the documents do.
    const theirs: Unit = {
      id: 'u7',
      kind: 'building',
      hx: 10,
      hy: 10,
      seat: 1,
      houseType: 'hq',
      set: 'viking',
    };
    const script = playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red', { control: 'none' })],
      units: [theirs],
    });
    const ground = testGround(40, 40);
    const woman = { kind: 'person', seat: 0, profession: 'civilian', sex: 'female' } as const;
    const change = replaceUnits(script, new Set(), [{ unit: woman, at: { hx: 10, hy: 10 } }], ground);
    if ('refused' in change) throw new Error('the woman finds a node');
    expect(change.placed.map(({ hx, hy }) => [hx, hy])).not.toContainEqual([10, 10]);
    const hq = { kind: 'building' as const, seat: 0, houseType: 'hq', set: 'viking' };
    expect(
      replaceUnits(script, new Set(), [{ unit: hq, at: { hx: 11, hy: 10 } }], ground, { exactFirst: true }),
    ).toEqual({
      refused: 'taken',
      by: theirs,
    });
  });

  it('people placed with a monster each take a node of their own, the monster as a unit of its kind', () => {
    const ground = testGround(40, 40);
    const at = { hx: 10, hy: 10 };
    const wanted = [
      { unit: { kind: 'monster', seat: 0, species: 'werewolf' } as const, at },
      { unit: { kind: 'person', seat: 0, profession: 'carrier' } as const, at },
    ];
    const change = replaceUnits(oneSeatScript([]), new Set(), wanted, ground);
    if ('refused' in change) throw new Error('both find a node');
    expect(change.placed.map((unit) => unit.kind)).toEqual(['monster', 'person']);
    expect(change.placed[0]).toMatchObject({ species: 'werewolf', ...at });
    expect(change.placed[1]).not.toMatchObject(at);
  });

  it("a building moves a unit of the edited start off its walls, and refuses over any other, the seat's own included", () => {
    const ground = testGround(40, 40);
    const hq = { kind: 'building' as const, seat: 0, houseType: 'hq', set: 'viking' };
    const mine: Unit = {
      id: 'u2',
      kind: 'person',
      hx: 11,
      hy: 10,
      seat: 0,
      profession: 'civilian',
      sex: 'female',
    };
    const wanted = [{ unit: hq, at: { hx: 10, hy: 10 } }];
    const change = replaceUnits(oneSeatScript([mine]), new Set(), wanted, ground, {
      exactFirst: true,
      start: new Set(['u2']),
    });
    if ('refused' in change) throw new Error('the headquarters stands');
    const moved = change.script.units.find((unit) => unit.id === 'u2');
    expect(moved === undefined ? null : [moved.hx, moved.hy]).not.toEqual([11, 10]);
    expect(change.placed.map((unit) => unit.id)).toContain('u2');
    // The seat's own unit outside the start stays, and so does another seat's.
    expect(replaceUnits(oneSeatScript([mine]), new Set(), wanted, ground, { exactFirst: true })).toEqual({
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
      into: buildings,
    });
    const script = oneSeatScript([], {
      folders: [
        {
          id: 'f1',
          rules: [
            rule('r1', [houses(0, 'none')]),
            rule('r2', [houses(1, 'none')]),
            rule('r3', [houses(0, 'gb1')]),
            rule('r4', [{ kind: 'groupInArea', group: 'untaggedPeople', area: 'a1' }]),
          ],
        },
      ],
    });
    expect(untaggedCounters(script, 0)).toEqual(['r1', 'r4']);
  });
});
