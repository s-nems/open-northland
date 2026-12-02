import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { removalEffects, startsLost, withoutUnits } from '../../src/players/unit-removal.js';
import { playersScript, seatRow } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

const scriptOf = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue')], units, ...fields });

describe('units taken off the map', () => {
  it('a unit leaves with the family links, homes, workplaces and crews that name it', () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 5, hy: 5, seat: 0, house: 'home', level: 0 },
      { id: 'u2', kind: 'vehicle', hx: 9, hy: 9, seat: 0, tribe: 'viking', vehicleType: 'ship_small' },
      { id: 'u3', kind: 'person', hx: 6, hy: 6, seat: 0, tribe: 'viking', job: 'woman', home: 'u1' },
      {
        id: 'u4',
        kind: 'person',
        hx: 7,
        hy: 7,
        seat: 0,
        tribe: 'viking',
        job: 'civilian',
        crews: { vehicle: 'u2', inside: true },
      },
    ];
    const script = scriptOf(units, { families: [{ kind: 'couple', woman: 'u3', man: 'u4' }] });
    const left = withoutUnits(script, new Set(['u1', 'u2', 'u3']));
    expect(left.units).toEqual([
      { id: 'u4', kind: 'person', hx: 7, hy: 7, seat: 0, tribe: 'viking', job: 'civilian' },
    ]);
    expect(left.families).toEqual([]);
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
        home: 'u1',
        work: 'u2',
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
    const hq = (id: `u${number}`, seat: number, amount: number): Unit => ({
      id,
      kind: 'building',
      hx: 5,
      hy: 5,
      seat,
      house: 'hq',
      level: 0,
      stock: [{ good: 'wood', amount }],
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
});
