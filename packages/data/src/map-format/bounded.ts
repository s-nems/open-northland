import { z } from 'zod';

/** The most entries of a list or record whose schema states no length of its own. */
export const MAX_LIST_ENTRIES = 4096;
/** The most entries of the lists a large map fills: places, groups, units, families, permissions,
 *  the rules of a folder, texts and intended marks. */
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

/** A record of at most `max` entries, once its document schema goes through {@link boundedLists}. */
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
 * `schema` with every list and record in it bounded, so a hostile document costs a bounded amount of
 * work and yields a bounded number of issues. A list refuses more entries than its own `.max()`, a
 * record more than its {@link cappedRecord} cap or its key enum holds, and either more than
 * {@link MAX_LIST_ENTRIES} where it states neither, before any entry is read. Entries are then checked
 * one at a time, and no further once {@link MAX_REFUSED_ENTRIES} of them have failed. A document that
 * passes parses exactly as `schema` parses it. Throws on a schema kind it cannot bound.
 */
export function boundedLists<Schema extends z.ZodType>(schema: Schema): Schema {
  // The rewrite keeps every node's kind and output, so the result parses to the same type.
  return bounded(schema, new Map()) as Schema;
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
    const max = statedMax(def) ?? MAX_LIST_ENTRIES;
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
    const max = RECORD_CAPS.get(schema) ?? enumSize(key) ?? MAX_LIST_ENTRIES;
    const entries = (record: Readonly<Record<string, unknown>>, context: Context) => {
      const keys = Object.keys(record);
      const values = checkedEntries(keys.length, max, context, (at) => {
        const name = keys[at] ?? '';
        return [name, key.safeParse(name).success ? checked(value.safeParse(record[name])) : INVALID_KEY];
      });
      return values === z.NEVER ? z.NEVER : Object.fromEntries(keys.map((name, at) => [name, values[at]]));
    };
    return z
      .unknown()
      .transform((input, context) => (isPlainObject(input) ? entries(input, context) : input))
      .pipe(withParts(schema, { valueType: z.any() }));
  }
  throw new Error(`a map document schema cannot hold a ${type}: its size has no bound`);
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

/** The length a list's own `.max()` states. */
function statedMax(def: Def): number | undefined {
  for (const check of def.checks ?? []) {
    const stated = check._zod.def as { readonly check?: string; readonly maximum?: unknown };
    if (stated.check === 'max_length' && typeof stated.maximum === 'number') return stated.maximum;
  }
  return undefined;
}

/** How many keys a record keyed by an enum can hold. */
function enumSize(key: z.ZodType): number | undefined {
  const def = key.def as Def;
  return def.type === 'enum' ? Object.keys(def.entries as object).length : undefined;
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
