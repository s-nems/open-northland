import { type ActionLine, HEALTH_SHARE_MAX_PCT, storedIn } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { changedWords, lineFlips } from '../../../src/rules/sentences/line-fields.js';

describe('the fields of a line as its sentence reads them', () => {
  it('finds the words a flip changes between two readings of a line', () => {
    expect(
      changedWords('ustaw pogodę: deszcz, natężenie 20 %', 'ustaw pogodę: śnieg, natężenie 20 %'),
    ).toEqual({
      from: 'deszcz',
      to: 'śnieg',
    });
    expect(changedWords('pokaż odprawę „Wstęp”', 'pokaż odprawę „Wstęp” (księga się otworzy)')).toEqual({
      from: '',
      to: 'księga się otworzy',
    });
    // A bracket the changed words open inside stays closed.
    expect(changedWords('tint the ground in area A', 'tint only the land (no water) in area A')).toEqual({
      from: 'the ground',
      to: 'only the land (no water)',
    });
  });

  it('reads a flip off the line it makes, hit points moved into a whole pool in percent', () => {
    const line: ActionLine = { kind: 'setBuildingHitpoints', buildings: 'go1', value: 500, unit: 'points' };
    const read = (each: ActionLine) =>
      [
        { kind: 'text', text: `${String(storedIn(each, 'value'))} ${String(storedIn(each, 'unit'))}` },
      ] as const;
    expect(lineFlips(line, 'actions', read).map((flip) => flip.to)).toEqual([
      `${HEALTH_SHARE_MAX_PCT} percent`,
    ]);
  });
});
