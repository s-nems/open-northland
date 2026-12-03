import { isLanguage, LANGUAGES, type Language } from '@open-northland/data';
import { z } from 'zod';
import { cappedRecord } from './bounded.js';

/** A language code a record is keyed by: three lower-case letters. */
const LANGUAGE_CODE = /^[a-z]{3}$/;
/** A language by its code: one of `LANGUAGES`, or another a later release added, which every reader of
 *  this one treats as a language it does not know. */
export const LanguageCode = z.string().regex(LANGUAGE_CODE);
/** The most languages one record holds, those of `LANGUAGES` and others together. */
export const MAX_RECORD_LANGUAGES = 16;

/** A record keyed by language: the languages of `LANGUAGES` it holds, and any other code a later
 *  release added, which every reader of this one passes over and the editor keeps as it is. */
export type LanguageRecord<Value> = Partial<Record<Language, Value>> & {
  [code: string]: Value | undefined;
};

/** A record keyed by language code, at most {@link MAX_RECORD_LANGUAGES} of them. Read in any key
 *  order; parsed with the codes of `LANGUAGES` first, in its order, then the others by code. */
export function languageRecord<Value extends z.ZodType>(value: Value) {
  return cappedRecord(LanguageCode, value, MAX_RECORD_LANGUAGES).transform(
    (record): LanguageRecord<z.output<Value>> => inLanguageOrder(record),
  );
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

/** A {@link setOf} of `min` to `max` members. */
export function boundedSetOf<Item extends z.ZodType>(
  item: Item,
  min: number,
  max: number,
  ...keys: SetKeys<Item>
) {
  return z.array(item).min(min).max(max).transform(sortedBy(keys));
}

/** A {@link setOf} that is left out when empty, so equal content keeps one form. */
export function someSetOf<Item extends z.ZodType>(item: Item, ...keys: SetKeys<Item>) {
  return z.array(item).min(1).transform(sortedBy(keys)).optional();
}

/** The lists and records whose entries a written document sets one to a line, wherever they stand. */
const ENTRY_LINES: ReadonlySet<string> = new Set([
  'units',
  'places',
  'groups',
  'rules',
  'pages',
  'texts',
  'assets',
]);
const LINE = '\n';

/**
 * A map document in canonical form: the document as `schema` parses it, written as `JSON.stringify`
 * writes it without indentation, except that a line break stands before each top-level key, before the
 * closing brace of the document and before each entry of a list or record named in
 * {@link ENTRY_LINES}; stored as UTF-8 without a byte order mark. Parsing writes object keys in the
 * order the schema declares them, leaves absent fields out, orders records as {@link languageRecord}
 * and {@link numberedRecord} do and sets as {@link setOf} does, so equal documents give equal text
 * whatever their key and set order. Lanes are written as they stand, so a terrain document is canonical
 * only as `encodeTerrain` returns it.
 */
export function writeMapDocument<Schema extends z.ZodType>(
  schema: Schema,
  document: z.output<Schema>,
): string {
  const parsed: unknown = schema.parse(document);
  if (!isPlainObject(parsed)) return written(parsed, '');
  const members = present(parsed).map(
    ([key, value]) => `${LINE}${JSON.stringify(key)}:${written(value, key)}`,
  );
  return `{${members.join(',')}${LINE}}`;
}

/** `value` as `JSON.stringify` writes it, each entry on a line of its own where `key` is one of
 *  {@link ENTRY_LINES}. */
function written(value: unknown, key: string): string {
  const lead = ENTRY_LINES.has(key) ? LINE : '';
  if (Array.isArray(value)) return `[${value.map((item) => `${lead}${written(item, '')}`).join(',')}]`;
  if (!isPlainObject(value)) return JSON.stringify(value) ?? 'null';
  const members = present(value).map(
    ([name, entry]) => `${lead}${JSON.stringify(name)}:${written(entry, name)}`,
  );
  return `{${members.join(',')}}`;
}

const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The members `JSON.stringify` writes of an object: those not undefined. */
const present = (record: Readonly<Record<string, unknown>>): [string, unknown][] =>
  Object.entries(record).filter(([, value]) => value !== undefined);

function inLanguageOrder<Value>(record: Readonly<Record<string, Value>>): LanguageRecord<Value> {
  const ordered: Record<string, Value> = {};
  for (const language of LANGUAGES) {
    const value = record[language];
    if (value !== undefined) ordered[language] = value;
  }
  const others = Object.keys(record).filter((code) => !isLanguage(code));
  for (const code of others.sort()) {
    const value = record[code];
    if (value !== undefined) ordered[code] = value;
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
