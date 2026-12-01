import { z } from 'zod';
import { LANGUAGES, type Language } from '../languages.js';
import { cappedRecord } from './bounded.js';

/** A record keyed by language. Read in any key order; parsed with its keys in `LANGUAGES` order. */
export function languageRecord<Value extends z.ZodType>(value: Value) {
  return z.partialRecord(z.enum(LANGUAGES), value).transform(inLanguageOrder);
}

/** Whether a record holds at least one entry. */
export function holdsEntries(record: object): boolean {
  return Object.keys(record).length > 0;
}

/** A record of at most `max` entries keyed by numbered ids (`t12`) or by decimal numbers. Read in any
 *  key order; parsed with its keys ascending by number. */
export function numberedRecord<Key extends z.ZodType<string>, Value extends z.ZodType>(
  key: Key,
  value: Value,
  max: number,
) {
  return cappedRecord(key, value, max).transform(inNumberOrder);
}

type SetKeys<Item extends z.ZodType> = readonly ((member: z.output<Item>) => number)[];

function sortedBy<Member>(keys: readonly ((member: Member) => number)[]) {
  return (members: readonly Member[]): Member[] =>
    [...members].sort((a, b) => {
      for (const key of keys) {
        const order = key(a) - key(b);
        if (order !== 0) return order;
      }
      return 0;
    });
}

/** A list that is a set: read in any order, parsed sorted by `keys`, the first deciding first. */
export function setOf<Item extends z.ZodType>(item: Item, ...keys: SetKeys<Item>) {
  return z.array(item).transform(sortedBy(keys));
}

/** A {@link setOf} that is left out when empty, so equal content keeps one form. */
export function someSetOf<Item extends z.ZodType>(item: Item, ...keys: SetKeys<Item>) {
  return z.array(item).min(1).transform(sortedBy(keys)).optional();
}

/**
 * A map document in canonical form: `JSON.stringify` without indentation of the document as `schema`
 * parses it, stored as UTF-8 without a byte order mark. Parsing writes object keys in the order the
 * schema declares them, leaves absent fields out, orders records as {@link languageRecord} and
 * {@link numberedRecord} do and sets as {@link setOf} does, so equal documents give equal text whatever
 * their key and set order. Lanes are written as they stand, so a terrain document is canonical only as
 * `encodeTerrain` returns it.
 */
export function writeMapDocument<Schema extends z.ZodType>(
  schema: Schema,
  document: z.output<Schema>,
): string {
  return JSON.stringify(schema.parse(document));
}

function inLanguageOrder<Value>(record: Partial<Record<Language, Value>>): Partial<Record<Language, Value>> {
  const ordered: Partial<Record<Language, Value>> = {};
  for (const language of LANGUAGES) {
    const value = record[language];
    if (value !== undefined) ordered[language] = value;
  }
  return ordered;
}

function inNumberOrder<Key extends string, Value>(record: Record<Key, Value>): Record<Key, Value> {
  const ordered = {} as Record<Key, Value>;
  for (const key of (Object.keys(record) as Key[]).sort(byNumber)) ordered[key] = record[key];
  return ordered;
}

/** The schemas admit numbers without leading zeros, so fewer digits is the smaller number and equal
 *  counts compare digit by digit. */
function byNumber(a: string, b: string): number {
  const x = a.replace(/^\D+/, '');
  const y = b.replace(/^\D+/, '');
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}
