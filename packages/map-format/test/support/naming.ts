import type { z } from 'zod';

type Def = { readonly type: string } & Readonly<Record<string, unknown>>;
const defOf = (schema: unknown): Def => (schema as z.ZodType).def as unknown as Def;

/** A key of an object of a document, and the kinds of value it holds. */
interface Key {
  readonly path: string;
  readonly key: string;
  readonly holds: ReadonlySet<string>;
}
interface Walked {
  readonly keys: Key[];
  /** Every text value an enum or a literal takes, with the path it stands at. */
  readonly values: [path: string, value: string][];
  /** The key each union with a discriminator tells its members apart by, with the union's path. */
  readonly discriminators: [path: string, key: string][];
}

/** The kinds of value `schema` holds: `number`, `boolean`, `string`, `array`, `object`, `record`, ... */
function holds(schema: unknown): string[] {
  const def = defOf(schema);
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
    case 'prefault':
      return holds(def.innerType);
    case 'pipe':
      return holds(def.in);
    case 'union':
      return (def.options as unknown[]).flatMap(holds);
    case 'literal':
      // A literal `true` is a flag, written only when set.
      return (def.values as unknown[]).map((value) => (value === true ? 'flag' : typeof value));
    case 'enum':
    case 'template_literal':
      return ['string'];
    default:
      return [def.type];
  }
}

function walk(schema: unknown, path: string, found: Walked): void {
  const def = defOf(schema);
  switch (def.type) {
    case 'enum':
      for (const value of Object.values(def.entries as object)) found.values.push([path, String(value)]);
      return;
    case 'literal':
      for (const value of def.values as unknown[])
        if (typeof value === 'string') found.values.push([path, value]);
      return;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
    case 'prefault':
      walk(def.innerType, path, found);
      return;
    case 'pipe':
      walk(def.in, path, found);
      return;
    case 'array':
      walk(def.element, path, found);
      return;
    case 'record':
      walk(def.valueType, `${path}.*`, found);
      return;
    case 'tuple':
      for (const item of def.items as unknown[]) walk(item, path, found);
      return;
    case 'union':
      if (typeof def.discriminator === 'string') found.discriminators.push([path, def.discriminator]);
      for (const option of def.options as unknown[]) walk(option, path, found);
      return;
    case 'object':
      for (const [key, value] of Object.entries(def.shape as object)) {
        const at = `${path}.${key}`;
        found.keys.push({ path: at, key, holds: new Set(holds(value)) });
        walk(value, at, found);
      }
      return;
    default:
  }
}

/** A name's words, lower case: `relationFlags` is `relation`, `flags`. */
const words = (name: string): string[] =>
  name.split(/(?=[A-Z])|[^A-Za-z0-9]+/).map((word) => word.toLowerCase());
/** Whether `name` holds the words of `stem` in a row, a plural `s` on the last allowed. */
function holdsStem(name: string, stem: string): boolean {
  const [have, want] = [words(name), words(stem)];
  return have.some((_, at) =>
    want.every((word, offset) => {
      const word2 = have[at + offset];
      return word2 === word || (offset === want.length - 1 && word2 === `${word}s`);
    }),
  );
}
const unique = (list: readonly string[]): string[] => [...new Set(list)].sort();

/** Where a document's names break a rule on purpose: names and keys as `<path> <name>`, a union as
 *  `<path> <discriminator>`, numbers by key, booleans and lists by path. */
export interface NamingExceptions {
  readonly camelCase?: ReadonlySet<string>;
  readonly stems?: ReadonlySet<string>;
  readonly discriminators?: ReadonlySet<string>;
  readonly unitFree?: ReadonlySet<string>;
  /** The fields written both `true` and `false`. */
  readonly booleans?: RegExp;
  readonly lists?: ReadonlySet<string>;
}

/** Words of the original's scripts and of the old glossary, and British spellings, no name holds. */
const BANNED_STEMS = [
  'player',
  'human',
  'mission',
  'objectId',
  'flag',
  'pos',
  'landscape',
  'cutscene',
  'string',
];
const SPELLINGS = ['colour', 'behaviour', 'diplomacy', 'unparsed'];
/** The ends of a number's name that say its unit. */
const UNIT = /(Seconds|Pct|Nodes|People|Points)$/;
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;

/** Numbers whose unit the glossary fixes: a seat, a slot or row of a game table, an id or a version,
 *  a node (`hx`, `hy`), a hex (`range`), cells, bytes, lines and heads. */
export const GLOSSARY_NUMBERS: ReadonlySet<string> = new Set([
  ...['seat', 'a', 'b', 'from', 'to', 'attacker', 'victim', 'seer', 'seen', 'partner', 'raider', 'owner'],
  ...['slot', 'condition', 'of', 'marker', 'infoLine', 'overlay', 'tint', 'sound', 'film', 'music', 'step'],
  ...['number', 'campaign', 'mission', 'revision', 'format', 'cell', 'level', 'stage', 'size'],
  ...['hx', 'hy', 'range', 'width', 'height', 'bytes', 'lines', 'ships', 'hitpoints', 'seconds'],
  ...['count', 'amount', 'min', 'max', 'cap', 'target', 'limit', 'weight', 'secondNumber', 'peoplePerShip'],
  ...['archers', 'objectiveSeat', 'countedSeat'],
]);

/** The names of `documents`, each walked under its own name, that break a naming rule and no exception
 *  of `allowed` covers, by rule; and every path the walk reached. */
export function namingViolations(documents: Readonly<Record<string, unknown>>, allowed: NamingExceptions) {
  const found: Walked = { keys: [], values: [], discriminators: [] };
  for (const [name, schema] of Object.entries(documents)) walk(schema, name, found);
  const names = [...found.keys.map(({ path, key }) => [path, key] as const), ...found.values];
  const named = (list: readonly (readonly [string, string])[]) =>
    list.map(([path, name]) => `${path} ${name}`);
  const beyond = (list: readonly string[], exceptions: ReadonlySet<string> = new Set()) =>
    unique(list).filter((name) => !exceptions.has(name));
  return {
    paths: new Set(found.keys.map(({ path }) => path)),
    camelCase: beyond(named(names.filter(([, name]) => !CAMEL_CASE.test(name))), allowed.camelCase),
    stems: beyond(
      named(
        names.filter(([, name]) => [...BANNED_STEMS, ...SPELLINGS].some((stem) => holdsStem(name, stem))),
      ),
      allowed.stems,
    ),
    discriminators: beyond(
      named(found.discriminators.filter(([, key]) => key !== 'kind')),
      allowed.discriminators,
    ),
    units: beyond(
      found.keys
        .filter(({ key, holds: kinds }) => kinds.has('number') && !UNIT.test(key))
        .map(({ key }) => key),
      new Set([...GLOSSARY_NUMBERS, ...(allowed.unitFree ?? [])]),
    ),
    booleans: beyond(
      found.keys
        .filter(({ path, holds: kinds }) => kinds.has('boolean') && allowed.booleans?.test(path) !== true)
        .map(({ path }) => path),
    ),
    lists: beyond(
      found.keys
        .filter(({ key, holds: kinds }) => kinds.has('array') && !key.endsWith('s'))
        .map(({ path }) => path),
      allowed.lists,
    ),
  };
}
