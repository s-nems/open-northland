import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { z } from 'zod';
import { nearestWords } from '../words/index.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';

/** The most characters of a note, which names the undo step. An agent design value: a step's name fits
 *  the editor's tooltip. */
export const MAX_NOTE_CHARS = 120;
/** The most characters of a request id. An agent design value. */
export const MAX_REQUEST_ID_CHARS = 128;
/** The most ops one call takes, a recipe op counted with the ops it expands into. An agent design
 *  value: one task's batch holds tens to hundreds of ops, and a call answers within a second. */
export const MAX_BATCH_OPS = 1000;
/** The most recipe ops one call takes. An agent design value: a recipe writes a whole mechanic, and
 *  each reads the ops expanded before it. */
export const MAX_RECIPE_OPS = 100;
/** The most characters of an op's word, type, id, `as`, etag or folder and rule reference. An agent
 *  design value: ids and names are short, and a longer one names nothing. */
export const MAX_KEY_CHARS = 128;

const Key = z.string().max(MAX_KEY_CHARS);
const record = z.record(z.string(), z.unknown());
const lines = z.array(z.unknown()).max(MAX_LIST_ENTRIES);
/** The lists of a rule a line op addresses. */
export const LINE_LISTS = ['conditions', 'actions'] as const;
const lineAt = { id: Key, list: z.enum(LINE_LISTS), index: z.number().int().min(0), expect: record };
/** A row of a seat's plan an op addresses: the seat, the row's index in its list, and what it holds. */
const rowAt = { id: Key, index: z.number().int().min(0), expect: record };

/** What a delete takes with it: the rule lines naming the entity, or (a unit) consent to leave its group
 *  without members or its seat without headquarters. */
export const DELETE_USES = ['remove_lines', 'leave_empty'] as const;

/** The keys of each op beside `op` and `type`. */
const OP_SCHEMAS = {
  create: z.object({ as: Key.optional(), value: record.optional() }),
  // A replace without if_match is refused by the engine, which knows the etag to print.
  replace: z.object({ id: Key, if_match: Key.optional(), value: record }),
  patch: z.object({ id: Key, if_match: Key.optional(), value: record, uses: z.enum(DELETE_USES).optional() }),
  delete: z.object({
    id: Key,
    if_match: Key.optional(),
    uses: z.enum(DELETE_USES).optional(),
  }),
  move: z.object({
    id: Key,
    if_match: Key.optional(),
    folder: Key.optional(),
    before: Key.nullable().optional(),
    after: Key.optional(),
  }),
  add_lines: z.object({
    id: Key,
    conditions: lines.optional(),
    actions: lines.optional(),
    at: z.number().int().min(0).optional(),
  }),
  set_fields: z.object({ ...lineAt, set: record }),
  remove_line: z.object(lineAt),
  add_condition: z.object({ id: Key, as: Key.optional(), value: record }),
  add_task: z.object({ id: Key, value: record }),
  set_condition: z.object({ ...rowAt, set: record }),
  set_task: z.object({ ...rowAt, set: record }),
  remove_condition: z.object(rowAt),
  remove_task: z.object(rowAt),
} as const;

export type OpName = keyof typeof OP_SCHEMAS;
export const OP_NAMES = Object.keys(OP_SCHEMAS) as OpName[];
/** Every key an op of {@link OP_NAMES} takes beside `op` and `type`, each once. */
export const OP_KEYS: readonly string[] = [
  ...new Set(Object.values(OP_SCHEMAS).flatMap((schema) => Object.keys(schema.shape))),
];

/** The ops that write lines of one rule. */
export type LineOpName = 'add_lines' | 'set_fields' | 'remove_line';
const LINE_OPS: ReadonlySet<string> = new Set<LineOpName>(['add_lines', 'set_fields', 'remove_line']);
export const isLineOp = (op: string): op is LineOpName => LINE_OPS.has(op);
/** What a batch name is written as: `$` and a letter or `_`, then letters, digits or `_`. */
export const BATCH_NAME = /^\$[A-Za-z_][A-Za-z0-9_]*$/;

/** The ops that write rows of one seat's plan. */
export type RowOpName =
  | 'add_condition'
  | 'add_task'
  | 'set_condition'
  | 'set_task'
  | 'remove_condition'
  | 'remove_task';
const ROW_OPS: ReadonlySet<string> = new Set<RowOpName>([
  'add_condition',
  'add_task',
  'set_condition',
  'set_task',
  'remove_condition',
  'remove_task',
]);
export const isRowOp = (op: string): op is RowOpName => ROW_OPS.has(op);
const PLAN_TYPE = 'plan';
/** The types of which a map holds one entity, whose id may be left out, and that id. */
const SINGLE_IDS: Readonly<Record<string, string>> = { ending: 'ending', mode: 'mode' };
export const SINGLE_ID_TYPES: readonly string[] = Object.keys(SINGLE_IDS);
/** The ops only a rule takes, whose `type` may be left out, and the type they write then. */
const RULE_ONLY_OPS: ReadonlySet<string> = new Set<OpName>([
  'add_lines',
  'set_fields',
  'remove_line',
  'move',
]);
const RULE_TYPE = 'rule';

const PATCH_OR_REPLACE =
  'Use patch to write the fields given, replace to write a whole entity with if_match, or set_fields to change fields of one rule line.';
const DELETE_OR_REMOVE_LINE =
  'Use delete to take an entity away, or remove_line to take one line or action row out of a rule.';
const CREATE_OR_ADD_LINES = 'Use create to make a new entity, or add_lines to add lines to a stored rule.';
/** What an op word other tools use stands for here, and how the ops differ. */
const OP_SYNONYMS: Readonly<Record<string, string>> = {
  update: PATCH_OR_REPLACE,
  edit: PATCH_OR_REPLACE,
  modify: PATCH_OR_REPLACE,
  set: PATCH_OR_REPLACE,
  change: PATCH_OR_REPLACE,
  rename: 'Use patch to write a new label.',
  remove: DELETE_OR_REMOVE_LINE,
  del: DELETE_OR_REMOVE_LINE,
  add: CREATE_OR_ADD_LINES,
  insert: CREATE_OR_ADD_LINES,
  append: CREATE_OR_ADD_LINES,
  new: CREATE_OR_ADD_LINES,
};

/** What each key of an op takes, for a refusal. */
const KEY_TEXTS: Readonly<Record<string, string>> = {
  as: 'a batch name "$name" other ops of the batch use in place of the new id',
  id: 'the id of the entity, or the $name of one this batch creates where the op allows it',
  if_match: 'the etag the entity was read with',
  value: 'an object',
  uses: '"remove_lines": the rule lines naming the deleted entity go with it; "leave_empty" (a unit): delete it, or patch its seat, though it leaves a named group without members or its seat without headquarters',
  folder: 'a folder id "f<n>", or the $name of a folder this batch creates',
  before: 'a rule id "r<n>", a $name of a rule this batch creates, or null for the end of the folder',
  after: 'a rule id "r<n>" or a $name of a rule this batch creates: the moved rule goes right after it',
  conditions: `a list of at most ${MAX_LIST_ENTRIES} lines {"kind": ..., fields}`,
  actions: `a list of at most ${MAX_LIST_ENTRIES} lines {"kind": ..., fields}`,
  at: 'the index of the line the new lines go in front of; left out, they go where the editor appends',
  list: '"conditions" or "actions"',
  index:
    'the index of the rule line as read_script detail "full" prints it, or of the plan row as read_players with seat prints it, 0 or more',
  expect: 'the line or plan row expected at index: {"kind": ..., and any fields to check}',
  set: 'the fields to change and their new values',
};

/** One op of a batch, its envelope checked: the op word, the type as written, its place in the batch
 *  (`index`) and its keys; a line op's own `index` key, the line it addresses, comes as `line`. */
export type ParsedOp = {
  [Op in OpName]: { readonly op: Op; readonly type: string; readonly index: number } & Readonly<
    Omit<z.infer<(typeof OP_SCHEMAS)[Op]>, 'index'>
  > &
    ('index' extends keyof z.infer<(typeof OP_SCHEMAS)[Op]> ? { readonly line: number } : unknown);
}[OpName];

/** The arguments of a call. */
export interface CallArgs {
  readonly scope?: string;
  readonly ops: readonly unknown[];
  readonly note: string;
  readonly requestId?: string;
  /** Validate and answer what the batch would write, committing nothing. */
  readonly dryRun: boolean;
}

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A key `object` holds that `takes` lacks, each refused with the keys it takes. */
export function unknownKeys(
  object: Readonly<Record<string, unknown>>,
  takes: readonly string[],
  path: JsonPath,
  hint: (key: string) => string = () => '',
): Problem[] {
  return Object.keys(object)
    .filter((key) => !takes.includes(key))
    .map((key) =>
      problem([...path, key], 'unknownKey', `got key ${sent(key)}. ${hint(key)}Keys: ${takes.join(', ')}.`),
    );
}

/** A zod issue of `object`'s key at `path` as a refusal: absent, of the wrong type, or too long. */
function keyProblem(object: Readonly<Record<string, unknown>>, key: string, path: JsonPath, takes: string) {
  const value = object[key];
  if (value === undefined) return problem([...path, key], 'missingField', `${key} is needed: ${takes}.`);
  if (value === null) return problem([...path, key], 'nullValue', `got null. ${key} takes ${takes}.`);
  if (typeof value === 'string' && value.length > MAX_KEY_CHARS)
    return problem(
      [...path, key],
      'tooLong',
      `got ${value.length} characters. ${key} takes ${takes}, of at most ${MAX_KEY_CHARS} characters.`,
    );
  return problem([...path, key], 'invalidValue', `got ${sent(value)}. ${key} takes ${takes}.`);
}

const CALL_KEYS = ['scope', 'ops', 'note', 'request_id', 'dry_run'] as const;
const CALL_TEXTS: Readonly<Record<(typeof CALL_KEYS)[number], string>> = {
  scope: '"main" or a sub-map id',
  ops: `a list of 1 to ${MAX_BATCH_OPS} op objects`,
  note: `one line of 1..${MAX_NOTE_CHARS} characters naming the edit; the undo step takes it`,
  request_id: `a string of 1..${MAX_REQUEST_ID_CHARS} characters`,
  dry_run: 'true to check the batch and see what it would write, applying nothing',
};

const CallSchema = z.object({
  scope: z.string().optional(),
  ops: z.array(z.unknown()).min(1),
  note: z
    .string()
    .trim()
    .min(1)
    .regex(/^[^\r\n]*$/),
  request_id: z.string().min(1).max(MAX_REQUEST_ID_CHARS).optional(),
  dry_run: z.boolean().optional(),
});

/** Why a batch of `count` ops, its recipes expanded, is more than one call takes. */
export function tooManyOps(count: number, expanded = false): Problem {
  const what = expanded ? `the batch expands to ${count} ops with its recipes` : `got ${count} ops`;
  const message = `${what}. A call takes at most ${MAX_BATCH_OPS}: split the batch into calls of at most ${MAX_BATCH_OPS} ops, each its own undo step.`;
  return problem(['ops'], 'tooManyOps', message);
}

/** Why a batch of `count` recipe ops is more than one call takes. */
export function tooManyRecipes(count: number): Problem {
  const message = `got ${count} recipe ops. A call takes at most ${MAX_RECIPE_OPS}: send the rest in another call.`;
  return problem(['ops'], 'tooManyOps', message);
}

export type CallParse =
  | { readonly ok: true; readonly args: CallArgs }
  | { readonly ok: false; readonly problems: readonly Problem[]; readonly ops: number };

/** The call's arguments, every key checked. */
export function parseCall(args: unknown): CallParse {
  if (!isRecord(args)) {
    const message = `got ${sent(args)}. The arguments are an object: {"scope", "ops", "note", "request_id", "dry_run"}.`;
    return { ok: false, problems: [problem(null, 'invalidValue', message)], ops: 0 };
  }
  const problems = unknownKeys(args, CALL_KEYS, []);
  const ops = Array.isArray(args.ops) ? args.ops.length : 0;
  if (ops > MAX_BATCH_OPS) return { ok: false, problems: [...problems, tooManyOps(ops)], ops };
  const parsed = CallSchema.safeParse(args);
  const issued = new Set(parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0])));
  for (const key of CALL_KEYS) if (issued.has(key)) problems.push(keyProblem(args, key, [], CALL_TEXTS[key]));
  const { note } = args;
  if (typeof note === 'string' && note.length > MAX_NOTE_CHARS && !issued.has('note')) {
    problems.push(problem(['note'], 'tooLong', `got ${note.length} characters. ${CALL_TEXTS.note}.`));
  }
  if (!parsed.success || problems.length > 0) return { ok: false, problems, ops };
  const { scope, request_id: requestId, dry_run: dryRun = false } = parsed.data;
  return {
    ok: true,
    args: {
      ops: parsed.data.ops,
      note: parsed.data.note,
      dryRun,
      ...(scope === undefined ? {} : { scope }),
      ...(requestId === undefined ? {} : { requestId }),
    },
  };
}

const isOpName = (word: string): word is OpName => (OP_NAMES as readonly string[]).includes(word);

/** Why `create` refuses an `id`: ids are the server's. */
const ID_ON_CREATE = 'Ids are assigned by the server; name the new entity with "as": "$name". ';
/** The ops whose entity fields go inside `value`. */
const VALUE_OPS: ReadonlySet<string> = new Set<OpName>(['create', 'replace', 'patch']);
const insideValue = (key: string): string =>
  `A field of the entity goes inside value: {"value": {${JSON.stringify(key)}: ...}}. `;

/** What an unknown key of `op` is likely meant as. */
const keyHint = (op: OpName, key: string): string =>
  op === 'create' && key === 'id' ? ID_ON_CREATE : VALUE_OPS.has(op) ? insideValue(key) : '';

/** `raw` with a seat's number as id written as a string, and the id of a type the map holds one of
 *  where it is left out. */
function withId(raw: Readonly<Record<string, unknown>>, type: unknown): Readonly<Record<string, unknown>> {
  if (Number.isInteger(raw.id)) return { ...raw, id: String(raw.id) };
  const single = typeof type === 'string' ? SINGLE_IDS[type] : undefined;
  return raw.id === undefined && single !== undefined ? { ...raw, id: single } : raw;
}

export type OpParse =
  | { readonly ok: true; readonly op: ParsedOp }
  | { readonly ok: false; readonly problems: Problem[] };

/** Op `index` of the batch, its envelope checked: an object of `op`, `type` and the keys its op takes. */
export function parseOp(raw: unknown, index: number): OpParse {
  const path: JsonPath = ['ops', index];
  if (!isRecord(raw)) {
    const message = `got ${sent(raw)}. An op is an object {"op", "type", "id" | "as", "if_match"?, "value"?}.`;
    return { ok: false, problems: [problem(path, 'invalidValue', message)] };
  }
  const { op } = raw;
  const type =
    raw.type !== undefined || typeof op !== 'string'
      ? raw.type
      : RULE_ONLY_OPS.has(op)
        ? RULE_TYPE
        : isRowOp(op)
          ? PLAN_TYPE
          : undefined;
  const problems: Problem[] = [];
  if (typeof type !== 'string' || type.length > MAX_KEY_CHARS)
    problems.push(keyProblem(raw, 'type', path, 'an entity type such as "rule"'));
  if (typeof op !== 'string') {
    problems.push(keyProblem(raw, 'op', path, OP_NAMES.join(', ')));
    return { ok: false, problems };
  }
  if (!isOpName(op)) {
    const synonym = OP_SYNONYMS[op.toLowerCase()];
    const hint =
      synonym === undefined ? `Did you mean ${nearestWords(op, OP_NAMES, 1).join(', ')}?` : synonym;
    const message = `got ${sent(op)}. ${hint} Ops: ${OP_NAMES.join(', ')}.`;
    return { ok: false, problems: [...problems, problem([...path, 'op'], 'unknownOp', message)] };
  }
  const schema = OP_SCHEMAS[op];
  const takes = ['op', 'type', ...Object.keys(schema.shape)];
  problems.push(...unknownKeys(raw, takes, path, (key) => keyHint(op, key)));
  const parsed = schema.safeParse(withId(raw, type));
  if (!parsed.success) {
    const keys = new Set(parsed.error.issues.map((issue) => String(issue.path[0])));
    for (const key of keys) problems.push(keyProblem(raw, key, path, KEY_TEXTS[key] ?? key));
  }
  if (!parsed.success || problems.length > 0 || typeof type !== 'string') return { ok: false, problems };
  const { index: line, ...keys }: Readonly<Record<string, unknown>> = parsed.data;
  // The schema of `op` parsed the keys of that op; a line op's index moves to `line`.
  return { ok: true, op: { ...keys, ...(line === undefined ? {} : { line }), op, type, index } as ParsedOp };
}
