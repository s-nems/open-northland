import { MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { setUnitLabel } from '../../src/objects/unit-label.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { canonicalScript } from '../support/canonical-script.js';

const script = () =>
  playersScript({
    seats: [seatRow(0, 'blue')],
    units: [
      { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier' },
      { id: 'u2', kind: 'signpost', hx: 4, hy: 2, seat: 0 },
    ],
  });

describe('a unit label', () => {
  it('names a unit of any kind, two alike if the author wishes, and stays canonical', () => {
    const named = setUnitLabel(setUnitLabel(script(), 'u1', ' Bjarni '), 'u2', 'Bjarni');
    expect(named.units.map((unit) => unit.label)).toEqual(['Bjarni', 'Bjarni']);
    expect(named.units[0]).toMatchObject({ id: 'u1', kind: 'person', job: 'carrier' });
    expect(canonicalScript(named)).toEqual(named);
  });

  it('takes the label off for an empty one and changes nothing where it reads so already', () => {
    const base = script();
    const named = setUnitLabel(base, 'u1', 'Bjarni');
    expect(setUnitLabel(named, 'u1', '  ')).toEqual(base);
    expect(setUnitLabel(named, 'u1', 'Bjarni')).toBe(named);
    expect(setUnitLabel(base, 'u1', '')).toBe(base);
    expect(setUnitLabel(base, 'u9', 'Nobody')).toBe(base);
  });

  it('refuses a label longer than a label holds', () => {
    expect(() => setUnitLabel(script(), 'u1', 'x'.repeat(MAX_LABEL_CHARS + 1))).toThrow(RangeError);
  });
});
