import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  boundedLists,
  cappedRecord,
  listRefusalOf,
  MAX_LIST_ENTRIES,
  MAX_REFUSED_ENTRIES,
} from '../../src/map-format/bounded.js';

const Row = z.strictObject({ id: z.string(), tags: z.array(z.string()).min(1).optional() });
const plain = z.strictObject({
  rows: z
    .array(Row)
    .max(3)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'repeats an id'),
  names: z.array(z.string()),
  texts: cappedRecord(z.string().regex(/^t\d+$/), z.string(), 2),
  title: z.partialRecord(z.enum(['pol', 'eng']), z.string().min(1)),
  sorted: z.array(z.number()).transform((values) => [...values].sort((a, b) => a - b)),
});
const bounded = boundedLists(plain);
const valid = {
  rows: [{ id: 'a', tags: ['x'] }, { id: 'b' }],
  names: ['n'],
  texts: { t1: 'one' },
  title: { pol: 'Dolina' },
  sorted: [3, 1, 2],
};

/** The issues `schema` raises on `input`, each as its path joined by dots and what it says: for an
 *  issue a bounded list raised, its refusal. */
function issues(input: unknown, schema: z.ZodType = bounded): string[] {
  const result = schema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const refusal = listRefusalOf(issue);
    const said = refusal === null ? issue.message : JSON.stringify(refusal);
    return `${issue.path.join('.')}: ${said}`;
  });
}

describe('bounded lists', () => {
  it('parses a valid document to what the plain schema parses it to', () => {
    expect(bounded.parse(valid)).toEqual(plain.parse(valid));
    expect(bounded.parse(valid).sorted).toEqual([1, 2, 3]);
  });

  it('refuses what the plain schema refuses, in the same words at the same path', () => {
    const { names: _names, ...withoutNames } = valid;
    const wrong = [
      { ...valid, rows: [{ id: 'a', tags: [] }] },
      { ...valid, rows: [{ id: 'a' }, { id: 'a' }] },
      { ...valid, rows: 'none' },
      withoutNames,
      { ...valid, texts: { x1: 'one' } },
      { ...valid, title: { pol: '' } },
      { ...valid, title: { pol: 'Dolina', xx: 'Valo' } },
      { ...valid, sorted: [1, 'two'] },
    ];
    for (const input of wrong) {
      expect(issues(input)).toEqual(issues(input, plain));
      expect(issues(input)).not.toEqual([]);
    }
    expect(issues(wrong[1])).toEqual(['rows: repeats an id']);
  });

  it('refuses a list longer than its stated length, or than the general one, without reading it', () => {
    const rows = new Array(4).fill(7);
    expect(issues({ ...valid, rows })).toEqual(['rows: {"list":"tooLong","length":4,"max":3}']);
    const names = new Array(MAX_LIST_ENTRIES + 1).fill(7);
    expect(issues({ ...valid, names })).toEqual([
      `names: {"list":"tooLong","length":${MAX_LIST_ENTRIES + 1},"max":${MAX_LIST_ENTRIES}}`,
    ]);
  });

  it('caps a record by its stated length, and a list by its exact length', () => {
    expect(issues({ ...valid, texts: { t1: 'a', t2: 'b', t3: 'c' } })).toEqual([
      'texts: {"list":"tooLong","length":3,"max":2}',
    ]);
    const pair = boundedLists(z.strictObject({ ends: z.array(z.number()).length(2) }));
    expect(issues({ ends: [1, 2, 3] }, pair)).toEqual(['ends: {"list":"tooLong","length":3,"max":2}']);
  });

  it('refuses the key __proto__ in a record of texts, which the plain schema drops', () => {
    const texts: unknown = JSON.parse('{ "t1": "one", "__proto__": "two" }');
    expect(issues({ ...valid, texts })).toEqual(['texts.__proto__: Invalid key in record']);
    expect(issues({ ...valid, texts }, plain)).toEqual([]);
  });

  it('stops checking a list once enough of its entries have failed', () => {
    const names = new Array(1000).fill(7);
    const found = issues({ ...valid, names });
    expect(found).toHaveLength(MAX_REFUSED_ENTRIES + 1);
    expect(found.at(-1)).toBe(
      `names: {"list":"uncheckedRest","checked":${MAX_REFUSED_ENTRIES},"length":1000}`,
    );
  });

  it('refuses to bound a schema whose size it cannot bound', () => {
    expect(() => boundedLists(z.set(z.string()))).toThrow(/set/);
    expect(() => boundedLists(z.record(z.string(), z.string()))).toThrow(/states no length/);
    const checkedRecord = cappedRecord(z.string(), z.string(), 2).refine(() => true);
    expect(() => boundedLists(checkedRecord)).toThrow(/states no length/);
    expect(() => boundedLists(cappedRecord(z.number(), z.string(), 2))).toThrow(/keyed by a number/);
  });
});
