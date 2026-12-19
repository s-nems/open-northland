import { type ActionLine, HEALTH_SHARE_MAX_PCT, RESULT_FIELDS, storedIn } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { lineFlips, wordedChoices } from '../../../src/rules/sentences/line-fields.js';
import { sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testNames } from '../../support/rule-vocabulary.js';

/** gp200 is a group of people, gv60 one of vehicles. */
const names = testNames();

describe('the fields of a line as its sentence reads them', () => {
  it('reads a flip off the line it makes, hit points moved into a whole pool in percent', () => {
    const line: ActionLine = { kind: 'setBuildingHitpoints', buildings: 'gb1', value: 500, unit: 'points' };
    const read = (each: ActionLine) =>
      [
        { kind: 'text', text: `${String(storedIn(each, 'value'))} ${String(storedIn(each, 'unit'))}` },
      ] as const;
    expect(lineFlips(line, 'actions', names, read).map((flip) => sentenceText(flip.sentence))).toEqual([
      `${HEALTH_SHARE_MAX_PCT} percent`,
    ]);
  });

  it('flips and chooses the ends of a march only where its line names a route', () => {
    const read = (each: ActionLine) =>
      [
        { kind: 'text', text: `${String(storedIn(each, 'fromEnd'))} ${String(storedIn(each, 'peaceful'))}` },
      ] as const;
    const flips = (line: ActionLine) =>
      lineFlips(line, 'actions', names, read).map((flip) => [flip.field, sentenceText(flip.sentence)]);
    const choices = (line: ActionLine) => wordedChoices(line, RESULT_FIELDS[line.kind]);
    const march: ActionLine = { kind: 'sendGroup', group: 'gp200', destination: 'rt1' };
    expect(flips(march)).toEqual([
      ['fromEnd', 'true false'],
      ['peaceful', 'false true'],
    ]);
    expect(choices(march)).toEqual(['atEnd']);
    for (const destination of ['p1', null] as const) {
      expect(flips({ ...march, destination })).toEqual([['peaceful', 'false true']]);
      expect(choices({ ...march, destination })).toEqual([]);
    }
  });

  it('flips a march peaceful for people wherever they go, and for vehicles only along a route', () => {
    const flipped = (line: ActionLine) =>
      lineFlips(line, 'actions', names, () => []).map((flip) => flip.field);
    const destinations = ['p1', 'rt1', null] as const;
    for (const group of ['gp200', 'untaggedPeople', null] as const)
      for (const destination of destinations)
        expect(flipped({ kind: 'sendGroup', group, destination })).toContain('peaceful');
    for (const group of ['gv60', 'untaggedVehicles'] as const)
      for (const destination of destinations)
        expect(flipped({ kind: 'sendGroup', group, destination }).includes('peaceful')).toBe(
          destination === 'rt1',
        );
  });
});
