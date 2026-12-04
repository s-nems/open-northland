import type { Seat } from '@open-northland/data';
import type { TextWords } from '@open-northland/editor/texts';
import type { MapContentNames, TextId } from '@open-northland/map-format';
import type { DisplayedContent } from '../../ports/index.js';
import type { Node } from '../../reads/args.js';
import type { Batch, BatchName } from '../batch.js';
import { nearestNames } from '../content-names.js';
import { isRecord, unknownKeys } from '../envelope.js';
import type { RefTarget } from '../handler.js';
import { nodeIn } from '../places.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { checkedWords } from '../texts.js';

/** What a recipe's parameters are read against: the batch's names and the scope, and the problems
 *  found so far. */
export interface ReadContext {
  readonly batch: Batch;
  readonly problems: Problem[];
  /** Each `$name` a parameter names, by the id the batch gives it while the recipe is read. */
  readonly named: Map<string, BatchName>;
}

/** A parameter's reader: what it takes, as a refusal says it, and its value read off the agent's JSON,
 *  undefined where it refused it. */
export interface Reader<T> {
  readonly takes: string;
  read(raw: unknown, path: JsonPath, context: ReadContext): T | undefined;
}

export const reader = <T>(takes: string, read: Reader<T>['read']): Reader<T> => ({ takes, read });

const refuse = (context: ReadContext, found: Problem): undefined => {
  context.problems.push(found);
  return undefined;
};

/** `got 5. amount takes a whole number 1 or more.` */
const invalid = <T>(raw: unknown, path: JsonPath, context: ReadContext, of: Reader<T>): undefined => {
  const key = path.at(-1);
  const what = typeof key === 'string' ? `${key} takes` : 'it takes';
  return refuse(context, problem(path, 'invalidValue', `got ${sent(raw)}. ${what} ${of.takes}.`));
};

/** The keys of one object of the parameters, each read once. */
export interface Fields {
  /** A key that must be given. */
  need<T>(key: string, read: Reader<T>): T | undefined;
  /** A key that may be left out or null, then reading as `fallback`. */
  maybe<T, D>(key: string, read: Reader<T>, fallback: D): T | D | undefined;
  readonly path: JsonPath;
  readonly context: ReadContext;
}

/** The object `raw` at `path`, its keys read by `build` and any other key refused; undefined where it
 *  is no object or a key was refused. */
export function objectOf<T>(
  raw: unknown,
  path: JsonPath,
  context: ReadContext,
  keys: readonly string[],
  build: (fields: Fields) => T | undefined,
): T | undefined {
  if (!isRecord(raw)) {
    const message = `got ${sent(raw)}. It takes an object of ${keys.map((key) => `"${key}"`).join(', ')}.`;
    return refuse(context, problem(path, 'invalidValue', message));
  }
  const before = context.problems.length;
  context.problems.push(...unknownKeys(raw, keys, path));
  const fields: Fields = {
    path,
    context,
    need(key, read) {
      const value = raw[key];
      const at = [...path, key];
      if (value === undefined)
        return refuse(context, problem(at, 'missingField', `${key} is needed: ${read.takes}.`));
      if (value === null)
        return refuse(context, problem(at, 'nullValue', `got null. ${key} takes ${read.takes}.`));
      return read.read(value, at, context);
    },
    maybe(key, read, fallback) {
      const value = raw[key];
      return value === undefined || value === null ? fallback : read.read(value, [...path, key], context);
    },
  };
  const built = build(fields);
  return context.problems.length > before ? undefined : built;
}

/** A union of objects told apart by their `kind`: each kind's keys beside `kind` and its reader. */
export type KindReaders<T> = Readonly<
  Record<string, { readonly keys: readonly string[]; readonly build: (fields: Fields) => T | undefined }>
>;

export function byKind<T>(takes: string, kinds: KindReaders<T>): Reader<T> {
  const names = Object.keys(kinds);
  return reader(takes, (raw, path, context) => {
    const kind = isRecord(raw) ? raw.kind : undefined;
    const chosen = typeof kind === 'string' ? kinds[kind] : undefined;
    if (chosen === undefined) {
      const at = isRecord(raw) ? [...path, 'kind'] : path;
      const message = `got ${sent(isRecord(raw) ? kind : raw)}. kind takes ${names.map((each) => `"${each}"`).join(', ')}: ${takes}.`;
      return refuse(
        context,
        problem(at, isRecord(raw) && kind === undefined ? 'missingField' : 'invalidValue', message),
      );
    }
    return objectOf(raw, path, context, ['kind', ...chosen.keys], chosen.build);
  });
}

/** A whole number from `min`, up to `max` where given. */
export function integer(min: number, max?: number): Reader<number> {
  const takes = max === undefined ? `a whole number ${min} or more` : `a whole number from ${min} to ${max}`;
  const of: Reader<number> = reader(takes, (raw, path, context) =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= min && (max === undefined || raw <= max)
      ? raw
      : invalid(raw, path, context, of),
  );
  return of;
}

export const boolean: Reader<boolean> = reader('true or false', (raw, path, context) =>
  typeof raw === 'boolean' ? raw : invalid(raw, path, context, boolean),
);

export function oneOf<const Word extends string>(words: readonly Word[]): Reader<Word> {
  const of: Reader<Word> = reader(words.map((word) => `"${word}"`).join(' | '), (raw, path, context) => {
    const word = words.find((each) => each === raw);
    return word ?? invalid(raw, path, context, of);
  });
  return of;
}

/** A seat the scope's script lists. */
export const seat: Reader<Seat> = reader('a seat number get_map_overview lists', (raw, path, context) => {
  const { seats } = context.batch.documents.script;
  if (typeof raw === 'number' && seats.some((entry) => entry.seat === raw)) return raw;
  if (typeof raw !== 'number') return invalid(raw, path, context, seat);
  const listed = seats.map((entry) => `${entry.seat} (${entry.tribe})`).join(', ');
  return refuse(
    context,
    problem(path, 'unknownSeat', `got ${raw}, a seat this map does not list. Its seats: ${listed}.`),
  );
});

/** The tribe seat `of` plays in the scope's script. */
export function seatTribe(context: ReadContext, of: Seat): string | undefined {
  return context.batch.documents.script.seats.find((entry) => entry.seat === of)?.tribe;
}

/** The content names a recipe parameter takes, and the kind the game names them under. */
const CONTENT = {
  tribe: { names: (names: MapContentNames) => names.tribes, shown: 'tribe' },
  job: { names: (names: MapContentNames) => names.jobs, shown: 'job' },
  good: { names: (names: MapContentNames) => names.goods, shown: 'good' },
  vehicleType: { names: (names: MapContentNames) => names.vehicles, shown: 'vehicleType' },
  houseType: { names: (names: MapContentNames) => names.buildings, shown: 'houseType' },
} as const satisfies Readonly<
  Record<
    string,
    { readonly names: (names: MapContentNames) => readonly string[]; readonly shown: DisplayedContent }
  >
>;

/** A content name of the data pack. */
export function content(kind: keyof typeof CONTENT): Reader<string> {
  const { names, shown } = CONTENT[kind];
  const of: Reader<string> = reader(`a ${kind} name search_catalogue lists`, (raw, path, context) => {
    if (typeof raw !== 'string') return invalid(raw, path, context, of);
    const port = context.batch.ports.content;
    const pool = names(port.names);
    if (pool.includes(raw)) return raw;
    return refuse(
      context,
      problem(path, 'contentNames.missing', `got "${raw}". ${nearestNames(port, shown, raw, pool)}`),
    );
  });
  return of;
}

/** The id of a thing of `target` the scope holds once the batch is applied, or of one the batch
 *  creates by its `$name`. */
export function ref(target: RefTarget, takes: string, kind?: string): Reader<string> {
  const of: Reader<string> = reader(takes, (raw, path, context) => {
    if (typeof raw !== 'string') return invalid(raw, path, context, of);
    const { batch } = context;
    const resolved = batch.resolve(raw, target, path);
    if (!resolved.ok) return refuse(context, resolved.problem);
    const gone = batch.missing(resolved.id, target, path, kind);
    if (gone !== null) return refuse(context, gone);
    const entry = raw.startsWith('$') ? batch.batchNames.get(raw) : undefined;
    if (entry !== undefined) context.named.set(resolved.id, entry);
    return resolved.id;
  });
  return of;
}

/** Words in the map's languages, the main one required. */
export const words: Reader<TextWords> = reader(
  'the words {"<language>": "..."}, the main language required',
  (raw, path, context) => {
    if (!isRecord(raw)) return invalid(raw, path, context, words);
    const checked = checkedWords(raw, path, context.batch);
    if (checked.ok) return checked.words;
    context.problems.push(...checked.problems);
    return undefined;
  },
);

/** A text: the id or `$name` of one, or new words. */
export const text: Reader<TextWords | { readonly held: TextId }> = reader(
  'a text id "t<n>", a $name of a text this batch creates, or the words {"<language>": "..."}',
  (raw, path, context) => {
    if (typeof raw === 'string') {
      const id = ref('text', text.takes).read(raw, path, context);
      // A text id carries the text prefix.
      return id === undefined ? undefined : { held: id as TextId };
    }
    return isRecord(raw) ? words.read(raw, path, context) : invalid(raw, path, context, text);
  },
);

/** A node of the scope's map. */
export const node: Reader<Node> = reader(
  'a node "hx,hy" of the map, from find_spots',
  (raw, path, context) => {
    const read = nodeIn(raw, path, context.batch);
    return 'code' in read ? refuse(context, read) : read;
  },
);

/** A list of `min` to `max` items. */
export function listOf<T>(item: Reader<T>, min: number, max: number): Reader<readonly T[]> {
  const of: Reader<readonly T[]> = reader(
    `a list of ${min} to ${max} of ${item.takes}`,
    (raw, path, context) => {
      if (!Array.isArray(raw) || raw.length < min || raw.length > max) return invalid(raw, path, context, of);
      const before = context.problems.length;
      const items = raw.map((each, at) => item.read(each, [...path, at], context));
      if (context.problems.length > before) return undefined;
      return items.filter((each): each is T => each !== undefined);
    },
  );
  return of;
}

/** `read`, or the word `word` standing for the whole map. */
export function orWord<T, const Word extends string>(read: Reader<T>, word: Word): Reader<T | Word> {
  return reader(`${read.takes}, or "${word}"`, (raw, path, context) =>
    raw === word ? word : read.read(raw, path, context),
  );
}
