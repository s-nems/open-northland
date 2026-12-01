import { z } from 'zod';

/** The most entries of a list or record whose schema states no length of its own. */
export const MAX_LIST_ENTRIES = 4096;
/** The most entries of the lists a large map fills: places, groups, units, families, bans, the
 *  rules of a folder and texts. */
export const MAX_LONG_LIST_ENTRIES = 65_536;
/** How many entries of one list or record may fail before the rest of it goes unchecked. */
export const MAX_REFUSED_ENTRIES = 8;

/** Why a bounded list refused its input before or without checking every entry. */
export type ListRefusal =
  | { readonly list: 'tooLong'; readonly length: number; readonly max: number }
  | { readonly list: 'uncheckedRest'; readonly checked: number; readonly length: number };

/** The refusal a schema issue carries when a bounded list raised it, or null for any other issue. */
export function listRefusalOf(issue: z.core.$ZodIssue): ListRefusal | null {
  if (issue.code !== 'custom') return null;
  const refusal: unknown = issue.params?.listRefusal;
  return isListRefusal(refusal) ? refusal : null;
}

const RECORD_CAPS = new WeakMap<z.ZodType, number>();

/** A record of at most `max` entries, once its document schema goes through {@link boundedLists}. A
 *  check chained onto the record itself makes a copy without the length, which {@link boundedLists}
 *  refuses: put checks after a transform, or on the object that holds the record. */
export function cappedRecord<Key extends z.core.$ZodRecordKey, Value extends z.ZodType>(
  key: Key,
  value: Value,
  max: number,
) {
  const record = z.record(key, value);
  RECORD_CAPS.set(record, max);
  return record;
}

/**
 * `schema` with every list and record in it bounded, so that one hostile document costs a bounded
 * amount of work. A list refuses more entries than its own `.max()` or `.length()` states, a record
 * more than its {@link cappedRecord} length, and a list that states none more than
 * {@link MAX_LIST_ENTRIES}, before any entry is read. Entries are then checked one at a time, and no
 * further once {@link MAX_REFUSED_ENTRIES} of them have failed. That bound holds per list and
 * compounds per level of nesting: a document can raise that many issues to the power of its depth,
 * about 16,000 for the deepest schema here, and whoever parses many documents caps the total. A
 * record keyed by an enum holds at most its enum's keys; any other key reaches the record's own
 * check unread. A document that passes parses exactly as `schema` parses it, and one that fails
 * raises the plain schema's issues in its words, as custom issues. Throws on a schema whose size it
 * cannot bound: a kind it does not know, a record without a stated length, a record keyed by
 * anything but text.
 */
export function boundedLists<Schema extends z.ZodType>(
  schema: Schema,
): z.ZodType<z.output<Schema>, z.input<Schema>> {
  // The rewrite keeps what every node reads and what it gives, while a list node becomes a pipe.
  return bounded(schema, new Map()) as z.ZodType<z.output<Schema>, z.input<Schema>>;
}

type Seen = Map<z.core.$ZodType, z.ZodType>;
type Def = z.core.$ZodTypeDef & Readonly<Record<string, unknown>>;

/** The schema kinds without parts of their own. */
const LEAVES: ReadonlySet<string> = new Set([
  'string',
  'number',
  'boolean',
  'bigint',
  'literal',
  'enum',
  'template_literal',
  'null',
  'undefined',
  'any',
  'unknown',
  'never',
  'custom',
  'transform',
]);
/** The schema kinds that wrap one inner schema. */
const WRAPPERS: ReadonlySet<string> = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly']);

function bounded(schema: z.core.$ZodType, seen: Seen): z.ZodType {
  const known = seen.get(schema);
  if (known !== undefined) return known;
  const result = rewritten(asClassic(schema), seen);
  seen.set(schema, result);
  return result;
}

function rewritten(schema: z.ZodType, seen: Seen): z.ZodType {
  const def: Def = schema.def as Def;
  const part = (inner: unknown) => bounded(inner as z.core.$ZodType, seen);
  const { type } = def;
  if (LEAVES.has(type)) return schema;
  if (WRAPPERS.has(type)) return withParts(schema, { innerType: part(def.innerType) });
  if (type === 'pipe') return withParts(schema, { in: part(def.in), out: part(def.out) });
  if (type === 'union') return withParts(schema, { options: (def.options as unknown[]).map(part) });
  if (type === 'tuple' && def.rest === null) {
    return withParts(schema, { items: (def.items as unknown[]).map(part) });
  }
  if (type === 'object') {
    const shape = Object.fromEntries(
      Object.entries(def.shape as object).map(([key, value]) => [key, part(value)]),
    );
    return withParts(schema, { shape });
  }
  if (type === 'array') {
    const element = part(def.element);
    const max = arrayCap(def);
    const entries = (list: readonly unknown[], context: Context) =>
      checkedEntries(list.length, max, context, (at) => [at, checked(element.safeParse(list[at]))]);
    return z
      .unknown()
      .transform((value, context) => (Array.isArray(value) ? entries(value, context) : value))
      .pipe(withParts(schema, { element: z.any() }));
  }
  if (type === 'record') {
    const key = asClassic(def.keyType as z.core.$ZodType);
    const value = part(def.valueType);
    const keyKind = key.def.type;
    if (!RECORD_KEYS.has(keyKind)) throw new Error(`a map document record cannot be keyed by a ${keyKind}`);
    const enumKeys = enumValues(key);
    const max = listCapOf(schema);
    if (max === undefined) {
      throw new Error('a map document record states no length: build it with cappedRecord, its checks after');
    }
    const entries = (record: Readonly<Record<string, unknown>>, context: Context) => {
      // A key outside the enum goes on unread, for the record's own check to name.
      const unread = enumKeys === undefined ? [] : Object.keys(record).filter((name) => !enumKeys.has(name));
      const keys =
        enumKeys === undefined
          ? Object.keys(record)
          : Object.keys(record).filter((name) => enumKeys.has(name));
      const values = checkedEntries(keys.length, max, context, (at) => {
        const name = keys[at] ?? '';
        return [name, key.safeParse(name).success ? checked(value.safeParse(record[name])) : INVALID_KEY];
      });
      if (values === z.NEVER) return z.NEVER;
      return Object.fromEntries([
        ...keys.map((name, at) => [name, values[at]]),
        ...unread.map((name) => [name, record[name]]),
      ]);
    };
    return z
      .unknown()
      .transform((input, context) => (isPlainObject(input) ? entries(input, context) : input))
      .pipe(withParts(schema, { valueType: z.any() }));
  }
  throw new Error(`a map document schema cannot hold a ${type}: its size has no bound`);
}

/** The most entries {@link boundedLists} lets the list or record `schema` hold: an array its own
 *  `.max()` or `.length()`, else {@link MAX_LIST_ENTRIES}; a record its {@link cappedRecord} length, or
 *  its enum's keys. Undefined for any other schema and for a record that states no length. */
export function listCapOf(schema: z.core.$ZodType): number | undefined {
  const def = asClassic(schema).def as Def;
  if (def.type === 'array') return arrayCap(def);
  if (def.type !== 'record') return undefined;
  return RECORD_CAPS.get(asClassic(schema)) ?? enumValues(asClassic(def.keyType as z.core.$ZodType))?.size;
}

type Context = z.core.$RefinementCtx;
interface EntryIssue {
  readonly message: string;
  readonly path: readonly PropertyKey[];
  readonly params?: Record<string, unknown> | undefined;
}
/** One entry as checked: its parsed value, or what is wrong with it. */
type Checked =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly issues: readonly EntryIssue[] };

/** A record key its key schema refuses, in the words the record's own schema has for it. */
const INVALID_KEY: Checked = { ok: false, issues: [{ message: 'Invalid key in record', path: [] }] };

function checked(result: z.ZodSafeParseResult<unknown>): Checked {
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      message: issue.message,
      path: issue.path,
      params: issue.code === 'custom' ? issue.params : undefined,
    })),
  };
}

/**
 * The parsed entries of a list of `length`, each checked by `check`, which also names the entry for
 * an issue's path. Refuses a list longer than `max` unread, and stops at the entry that makes
 * {@link MAX_REFUSED_ENTRIES} failures.
 */
function checkedEntries(
  length: number,
  max: number,
  context: Context,
  check: (at: number) => readonly [name: string | number, result: Checked],
): unknown[] {
  const refuse = (listRefusal: ListRefusal, message: string) =>
    context.addIssue({ code: 'custom', message, params: { listRefusal } });
  if (length > max) {
    refuse({ list: 'tooLong', length, max }, `holds ${length} entries, more than ${max}`);
    return z.NEVER;
  }
  const entries = new Array<unknown>(length);
  let failed = 0;
  for (let at = 0; at < length; at++) {
    const [name, result] = check(at);
    if (result.ok) {
      entries[at] = result.value;
      continue;
    }
    for (const { message, path, params } of result.issues) {
      context.addIssue({
        code: 'custom',
        message,
        path: [name, ...path],
        ...(params === undefined ? {} : { params }),
      });
    }
    failed++;
    if (failed === MAX_REFUSED_ENTRIES && at + 1 < length) {
      const checked = at + 1;
      refuse(
        { list: 'uncheckedRest', checked, length },
        `only the first ${checked} of ${length} entries were checked`,
      );
      break;
    }
  }
  return failed > 0 ? z.NEVER : entries;
}

/** The same schema with some parts of its definition replaced; its checks stay. A schema whose
 *  parts all stand as they were is returned as it is. */
function withParts(schema: z.ZodType, parts: Readonly<Record<string, unknown>>): z.ZodType {
  const def = schema.def as Def;
  if (Object.entries(parts).every(([name, part]) => samePart(def[name], part))) return schema;
  return schema.clone({ ...def, ...parts });
}

/** Whether a part, a list of parts or a shape of parts holds the same schemas as before. */
function samePart(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (before instanceof z.ZodType || !isContainer(before) || !isContainer(after)) return false;
  const [old, now] = [Object.entries(before), Object.entries(after)];
  return old.length === now.length && old.every(([name, part]) => part === Reflect.get(after, name));
}

function isContainer(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

const arrayCap = (def: Def): number => statedMax(def) ?? MAX_LIST_ENTRIES;

/** The length a list's own `.max()` or `.length()` states. */
function statedMax(def: Def): number | undefined {
  for (const check of def.checks ?? []) {
    const stated = check._zod.def as {
      readonly check?: string;
      readonly maximum?: unknown;
      readonly length?: unknown;
    };
    if (stated.check === 'max_length' && typeof stated.maximum === 'number') return stated.maximum;
    if (stated.check === 'length_equals' && typeof stated.length === 'number') return stated.length;
  }
  return undefined;
}

/** The kinds of schema whose values are a record's keys as JSON holds them. */
const RECORD_KEYS: ReadonlySet<string> = new Set(['string', 'enum', 'template_literal']);

/** The keys a record keyed by an enum can hold. */
function enumValues(key: z.ZodType): ReadonlySet<string> | undefined {
  const def = key.def as Def;
  return def.type === 'enum' ? new Set(Object.values(def.entries as object).map(String)) : undefined;
}

function asClassic(schema: z.core.$ZodType): z.ZodType {
  if (!(schema instanceof z.ZodType)) throw new Error('a map document schema is built from zod schemas');
  return schema;
}

function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isListRefusal(value: unknown): value is ListRefusal {
  return isPlainObject(value) && (value.list === 'tooLong' || value.list === 'uncheckedRest');
}
