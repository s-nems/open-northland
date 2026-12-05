import { type ActionLine, HEALTH_SHARE_MAX_PCT, storedIn } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { lineFlips } from '../../../src/rules/sentences/line-fields.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';

describe('the fields of a line as its sentence reads them', () => {
  it('reads a flip off the line it makes, hit points moved into a whole pool in percent', () => {
    const line: ActionLine = { kind: 'setBuildingHitpoints', buildings: 'go1', value: 500, unit: 'points' };
    const read = (each: ActionLine) =>
      [
        { kind: 'text', text: `${String(storedIn(each, 'value'))} ${String(storedIn(each, 'unit'))}` },
      ] as const;
    expect(lineFlips(line, 'actions', read).map((flip) => sentenceText(flip.sentence))).toEqual([
      `${HEALTH_SHARE_MAX_PCT} percent`,
    ]);
  });
});
