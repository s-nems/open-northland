import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { replaceUnits, withoutUnits } from '../../src/players/units.js';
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
    expect(replaceUnits(scriptOf([]), 0, new Set(), wanted, tiny)).toEqual({ refused: 'noRoom' });
  });
});
