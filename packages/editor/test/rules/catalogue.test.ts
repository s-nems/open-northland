import { GOAL_FIELDS, RESULT_FIELDS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { entryFacts, GOAL_ROWS, notRunCount, RESULT_ROWS } from '../../src/rules/catalogue.js';

describe('rule catalogue', () => {
  it('counts every plural form by a number field or a count figure of its line', () => {
    const tables = [
      [GOAL_ROWS, GOAL_FIELDS],
      [RESULT_ROWS, RESULT_FIELDS],
    ] as const;
    const wrong = tables.flatMap(([rows, fields]) =>
      Object.entries(rows).flatMap(
        ([kind, row]: [string, { readonly counted?: string; readonly figures?: object }]) => {
          if (row.counted === undefined) return [];
          const field = (fields as Readonly<Record<string, readonly { name: string; value: string }[]>>)[
            kind
          ]?.find((candidate) => candidate.name === row.counted);
          const numeric = field !== undefined && ['count', 'atLeastOne', 'range'].includes(field.value);
          return numeric || (row.figures !== undefined && row.counted in row.figures) ? [] : [kind];
        },
      ),
    );
    expect(wrong).toEqual([]);
  });

  it('names the category and the original names of an entry, a shortcut by both of its lines', () => {
    expect(entryFacts({ table: 'shortcuts', kind: 'unlockHouse' })).toMatchObject({
      category: 'goods',
      kinds: ['allowHouseType', 'discoverHouseType'],
      originals: ['AllowHouse', 'EnableHouse'],
    });
    expect(entryFacts({ table: 'goals', kind: 'timePassed' })).toMatchObject({
      category: 'flow',
      kinds: ['timePassed'],
      originals: ['TimeGone'],
    });
  });

  it('counts the lines the game does not run', () => {
    expect([notRunCount('goals'), notRunCount('results')]).toEqual([1, 1]);
  });
});
