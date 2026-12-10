import { z } from 'zod';
import { refusalLine, refused, type ToolReply } from '../call/index.js';

export type ArgsAnswer<Args> =
  | { readonly ok: true; readonly args: Args }
  | { readonly ok: false; readonly reply: ToolReply };

const Coordinate = z.number().int();
const NODE_TEXT = /^\s*-?\d+\s*,\s*-?\d+\s*$/;

/** Every form a node is written in, which a refusal of a node and the anchors concept list. */
export const NODE_FORMS = '"hx,hy", {"hx": n, "hy": n}, {"x": n, "y": n}, [hx, hy] or {"node": "hx,hy"}';
const NODE_ERROR = `a node is ${NODE_FORMS}`;
const NodeText = z.string().regex(NODE_TEXT, { error: NODE_ERROR });

/** A node written as an object or a pair, which {@link nodeOf} reads as the text form. */
export const NodeObjectArg = z.union([
  z.strictObject({ hx: Coordinate, hy: Coordinate }),
  z.strictObject({ x: Coordinate, y: Coordinate }),
  z.tuple([Coordinate, Coordinate]),
  z.strictObject({ node: NodeText }),
]);

/** A node of the lattice in any form an agent writes it (`"230,151"`, `{"hx": 230, "hy": 151}`, ...). */
export const NodeArg = z.union([NodeObjectArg, NodeText], { error: NODE_ERROR });

type JsonSchema = Record<string, unknown>;

/** How a client lists a node: the string form, which the union's object form also parses. */
const NODE_LISTED: JsonSchema = { type: 'string', description: '"hx,hy"' };
/** The integer bounds zod writes for an int left unbounded, which tell an agent nothing. */
const UNBOUNDED: ReadonlySet<unknown> = new Set([Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]);

/**
 * `args` as a client lists it: its JSON schema without the draft marker and the bounds of unbounded
 * ints, and each schema of `short` (and every node) listed by its short form instead of its union.
 * The handler still parses the whole schema.
 */
export function listedSchema(
  args: z.ZodObject,
  short: ReadonlyMap<z.ZodType, JsonSchema> = new Map(),
): Readonly<Record<string, unknown>> {
  const forms = new Map<unknown, JsonSchema>([[NodeArg, NODE_LISTED], ...short]);
  const { $schema: _draft, ...listed } = z.toJSONSchema(args, {
    io: 'input',
    override: ({ zodSchema, jsonSchema }) => {
      const target: JsonSchema = jsonSchema;
      const form = forms.get(zodSchema);
      if (form !== undefined) {
        for (const key of Object.keys(target)) if (key !== 'description') delete target[key];
        Object.assign(
          target,
          form,
          target.description === undefined ? {} : { description: target.description },
        );
      }
      if (UNBOUNDED.has(target.maximum)) delete target.maximum;
      if (UNBOUNDED.has(target.minimum)) delete target.minimum;
    },
  });
  return listed;
}

/** `value`, part of a JSON schema, without the draft marker and the bounds of unbounded ints. */
function trimmed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(trimmed);
  if (typeof value !== 'object' || value === null) return value;
  return trimmedSchema(Object.fromEntries(Object.entries(value)));
}

/** `schema`, a listed JSON schema, without what {@link listedSchema} leaves out, at any depth: for a
 *  schema built otherwise. */
export function trimmedSchema(schema: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const kept = Object.entries(schema).filter(
    ([key, value]) =>
      key !== '$schema' && !((key === 'maximum' || key === 'minimum') && UNBOUNDED.has(value)),
  );
  return Object.fromEntries(kept.map(([key, value]) => portable(key, trimmed(value))));
}

/** A schema entry as every client takes it: a list of types, which some clients and model providers
 *  refuse, written as an `anyOf` of one type each. */
function portable(key: string, value: unknown): [string, unknown] {
  if (key !== 'type' || !Array.isArray(value)) return [key, value];
  return ['anyOf', value.map((type) => ({ type }))];
}

export interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** The node `written` names in any of its forms; `NodeArg` already checked the form. */
export function nodeOf(written: z.infer<typeof NodeArg>): Node {
  if (Array.isArray(written)) return { hx: written[0], hy: written[1] };
  if (typeof written === 'object') {
    if ('node' in written) return nodeOf(written.node);
    return 'x' in written ? { hx: written.x, hy: written.y } : { hx: written.hx, hy: written.hy };
  }
  const [hx = 0, hy = 0] = written.split(',').map((part) => Number.parseInt(part, 10));
  return { hx, hy };
}

const pathText = (path: readonly PropertyKey[]): string =>
  path
    .map((key, at) => (typeof key === 'number' ? `[${key}]` : `${at > 0 ? '.' : ''}${String(key)}`))
    .join('');

/** The line a refusal of a tool's arguments ends with: the catalogue concepts that hold their fine print. */
export const conceptPointer = (concepts: readonly string[]): string =>
  `Read search_catalogue ${concepts.length === 1 ? 'concept' : 'concepts'} ${concepts.map((each) => JSON.stringify(each)).join(', ')} for what each argument takes.`;

/** `args` read by `schema`; every problem refused at once, an unknown key with the keys accepted, and
 *  the `concepts` that explain the arguments named once. */
export function parseArgs<Schema extends z.ZodObject>(
  schema: Schema,
  args: unknown,
  concepts: readonly string[] = [],
): ArgsAnswer<z.infer<Schema>> {
  const parsed = schema.safeParse(args ?? {});
  if (parsed.success) return { ok: true, args: parsed.data };
  const accepted = Object.keys(schema.shape).join(', ');
  const rows = parsed.error.issues.map((issue) => {
    const at = issue.path.length === 0 ? '' : `${pathText(issue.path)}: `;
    if (issue.code === 'unrecognized_keys') {
      const keys = issue.keys.map((key) => `"${key}"`).join(', ');
      const known = issue.path.length === 0 ? ` Accepted keys: ${accepted}.` : '';
      return refusalLine('unknownKey', `${at}unknown key ${keys}.${known}`);
    }
    return refusalLine('badArgument', `${at}${issue.message}.`);
  });
  const pointer = concepts.length === 0 ? [] : [conceptPointer(concepts)];
  return { ok: false, reply: refused(['Nothing was read.', ...rows, ...pointer].join('\n')) };
}

/** `list`, or undefined for an empty one: a filter that names nothing filters nothing. */
export const filled = <T>(list: readonly T[] | undefined): readonly T[] | undefined =>
  list === undefined || list.length === 0 ? undefined : list;
