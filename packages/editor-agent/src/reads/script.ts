import { scopeOf } from '@open-northland/editor/model';
import { ownGroups } from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  type Folder,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type Rule,
} from '@open-northland/map-format';
import { z } from 'zod';
import { cursorKey, type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { etagOf, foldRule, type RuleReading, ruleLabels, ruleReading, ruleSummary } from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import { nearestWords } from '../words/index.js';
import { parseArgs } from './args.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { type QueryReading, readQuery, selectByQuery } from './query.js';
import { answered, listRoom } from './reply.js';
import { scriptUsers } from './uses.js';

const Scalar = z.union([z.string(), z.number(), z.boolean()]);

export const DETAILS = ['labels', 'summary', 'full'] as const;
export type Detail = (typeof DETAILS)[number];

export const ReadScriptArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  ids: z.array(z.string()).optional().describe('Rule ids to read, such as ["r12", "r13"].'),
  folder: z.string().optional().describe('A folder id: only its rules.'),
  kinds: z
    .array(z.string())
    .optional()
    .describe('Line kinds: rules holding a line of any of them, such as ["spawnPeople"].'),
  where: z
    .record(z.string(), z.union([Scalar, z.strictObject({ not: Scalar })]))
    .optional()
    .describe(
      'Fields one line (of kinds, when given) must hold: {"seat": 1}, {"seat": {"not": 1}}, {"job": "soldier*"} (* ends a start).',
    ),
  uses_of: z
    .string()
    .optional()
    .describe('An id of a place, group, signal, tribute, text, page or rule: the rules naming it.'),
  query: z
    .string()
    .optional()
    .describe('Kind names, ids or words, every one required; the answer says how it read them.'),
  detail: z
    .enum(DETAILS)
    .optional()
    .describe(
      '"labels": one short line per rule. "summary": its sentence. "full": also its etag and JSON. Default: labels for uses_of or over 20 rules without ids, else summary.',
    ),
  cursor: z.string().optional().describe('The cursor the end of a cut answer gives.'),
});

/** More matching rules than this answer as labels unless `detail` or `ids` says otherwise. An agent
 *  design value: about the summaries of this many rules fill one page. */
export const LABELS_ABOVE_RULES = 20;

/** What `uses_of` may name: what a rule's lines name. */
const USED_KINDS: ReadonlySet<ThingKind> = new Set([
  'point',
  'area',
  'square',
  'group',
  'signal',
  'tribute',
  'text',
  'page',
  'rule',
]);
const RULE_KINDS: ReadonlySet<ThingKind> = new Set(['rule']);
const FOLDER_KINDS: ReadonlySet<ThingKind> = new Set(['folder']);
const NARROW = 'narrow with folder, kinds, query, uses_of or ids';
/** A `where` value ending in this matches every value it starts. */
const PREFIX_MARK = '*';

type TypedLine = ConditionLine | ActionLine;
type Where = NonNullable<z.infer<typeof ReadScriptArgs>['where']>;

/** Every line kind of the format, each with its fields. */
const KIND_FIELDS: ReadonlyMap<string, readonly LineField[]> = new Map([
  ...Object.entries(GOAL_FIELDS),
  ...Object.entries(RESULT_FIELDS),
]);

interface Held {
  readonly rule: Rule;
  readonly folder: Folder;
  readonly run: number;
}

function fullText(held: Held, reading: RuleReading, own: ReturnType<typeof ownGroups>): string {
  const { rule, rows } = foldRule(held.rule, held.folder.id, own);
  const lines = [
    ruleSummary(held.rule, reading),
    `etag ${etagOf(held.rule)}`,
    `json ${JSON.stringify(rule)}`,
  ];
  for (const { index, count } of rows) {
    const first = index + 1;
    const last = index + count - 1;
    const rest = first === last ? `actions[${first}] continues` : `actions[${first}..${last}] continue`;
    lines.push(`row: ${rest} actions[${index}]; edit them as one action`);
  }
  return lines.join('\n');
}

const linesOf = (rule: Rule): readonly TypedLine[] => [...rule.conditions, ...rule.actions];

/** Whether `stored` is what `wanted` asks: the value, a start ending in `*`, or `{"not": value}`. */
function fieldHolds(stored: unknown, wanted: Where[string]): boolean {
  if (typeof wanted === 'object') return stored !== wanted.not;
  if (typeof wanted === 'string' && wanted.endsWith(PREFIX_MARK))
    return typeof stored === 'string' && stored.startsWith(wanted.slice(0, -PREFIX_MARK.length));
  return stored === wanted;
}

/** Whether `line` is of `kinds` (any kind where null) and holds every field `where` asks. */
function lineMatches(line: TypedLine, kinds: ReadonlySet<string> | null, where: Where | null): boolean {
  if (kinds !== null && !kinds.has(line.kind)) return false;
  if (where === null) return true;
  const fields: Readonly<Record<string, unknown>> = line;
  return Object.entries(where).every(
    ([name, wanted]) => Object.hasOwn(fields, name) && fieldHolds(fields[name], wanted),
  );
}

/** Every `kinds` name a line kind and every `where` field one of theirs, else the refusals. */
function lineFilterRefusals(kinds: readonly string[] | undefined, where: Where | undefined): string[] {
  const refusals: string[] = [];
  for (const kind of kinds ?? []) {
    if (KIND_FIELDS.has(kind)) continue;
    const near = nearestWords(kind, KIND_FIELDS.keys()).join(', ');
    refusals.push(refusalLine('unknownKind', `"${kind}" is no line kind. Nearest: ${near}.`));
  }
  const listed = (kinds ?? []).filter((kind) => KIND_FIELDS.has(kind));
  const fieldsOf = listed.length === 0 ? [...KIND_FIELDS.keys()] : listed;
  const known = new Set(fieldsOf.flatMap((kind) => KIND_FIELDS.get(kind)?.map((field) => field.name) ?? []));
  for (const name of Object.keys(where ?? {})) {
    if (known.has(name)) continue;
    const near = nearestWords(name, known).join(', ');
    const of = listed.length === 0 ? 'any line kind' : listed.join(' or ');
    refusals.push(refusalLine('unknownField', `where "${name}" is no field of ${of}. Nearest: ${near}.`));
  }
  return refusals;
}

/** The filters of a call, each id known in the scope; null where the call sets none. */
interface RuleFilters {
  readonly ids: readonly string[] | null;
  readonly folder: string | null;
  readonly kinds: ReadonlySet<string> | null;
  readonly where: Where | null;
  readonly usesOf: string | null;
  readonly query: QueryReading | null;
}

/** The rules of `all` every filter keeps, in run order or by query rank, and what the answer notes. */
function selectRules(
  all: readonly Held[],
  reading: RuleReading,
  filters: RuleFilters,
): { readonly held: readonly Held[]; readonly notes: readonly string[] } {
  let held = all;
  const notes: string[] = [];
  if (filters.ids !== null) {
    const wanted = new Set(filters.ids);
    held = held.filter(({ rule }) => wanted.has(rule.id));
  }
  if (filters.folder !== null) held = held.filter((entry) => entry.folder.id === filters.folder);
  const { kinds, where } = filters;
  if (kinds !== null || where !== null)
    held = held.filter(({ rule }) => linesOf(rule).some((line) => lineMatches(line, kinds, where)));
  if (filters.usesOf !== null) {
    const users = scriptUsers(reading.index, filters.usesOf);
    const rules = new Set(users.flatMap((user) => (user.kind === 'rule' ? [user.id] : [])));
    held = held.filter(({ rule }) => rules.has(rule.id));
    const plans = users.flatMap((user) => (user.kind === 'plan' ? [`seat ${user.seat}`] : []));
    if (plans.length > 0)
      notes.push(`Also named by the plan of ${plans.join(', ')}, which no tool here reads yet.`);
  }
  if (filters.query !== null) {
    const selected = selectByQuery(held, filters.query);
    held = selected.held;
    notes.push(...selected.notes);
  }
  return { held, notes };
}

/** `read_script`: rules as labels, sentences, or with their JSON and etag, filtered and paged. */
export function readScript(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(ReadScriptArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const { scope, ids, query, uses_of: usesOf, folder, kinds, where, cursor } = parsed.args;
  const opened = openCall(ports, session, scope);
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const documents = scopeOf(model, call.scope);
  const reading = ruleReading(ports, model, call.scope);
  const known = scopeIds(documents);
  const pick = (written: readonly string[], kinds: ReadonlySet<ThingKind>) =>
    knownIds(written, call.scope, known, reading.qualified, kinds);
  const picked = {
    ids: ids === undefined ? null : pick(ids, RULE_KINDS),
    folder: folder === undefined ? null : pick([folder], FOLDER_KINDS),
    usesOf: usesOf === undefined ? null : pick([usesOf], USED_KINDS),
  };
  const key = cursorKey('read_script', parsed.args);
  const page = readCursor(cursor, call.start.rev, key);
  const queried = query === undefined ? null : readQuery(query, call.scope, known, documents, reading);
  const refusals = [
    ...Object.values(picked).flatMap((answer) => (answer === null || answer.ok ? [] : answer.refusals)),
    ...lineFilterRefusals(kinds, where),
    ...(queried === null || queried.ok ? [] : [queried.refusal]),
    ...(page.ok ? [] : [page.refusal]),
  ];
  if (refusals.length > 0 || !page.ok)
    return answered(call, ['Nothing was read.', ...refusals].join('\n'), true);

  const all = documents.script.folders
    .flatMap((each) => each.rules.map((rule) => ({ rule, folder: each })))
    .map((entry, run) => ({ ...entry, run }));
  const { held, notes } = selectRules(all, reading, {
    ids: picked.ids?.ok ? picked.ids.ids : null,
    folder: picked.folder?.ok ? (picked.folder.ids[0] ?? null) : null,
    kinds: kinds === undefined ? null : new Set(kinds),
    where: where ?? null,
    usesOf: picked.usesOf?.ok ? (picked.usesOf.ids[0] ?? null) : null,
    query: queried?.ok ? queried.reading : null,
  });

  const labelsBy =
    usesOf !== undefined ? 'uses_of' : ids === undefined && held.length > LABELS_ABOVE_RULES ? 'many' : null;
  const detail: Detail = parsed.args.detail ?? (labelsBy === null ? 'summary' : 'labels');
  const filtered = [ids, folder, kinds, where, usesOf, query].some((filter) => filter !== undefined);
  const matching = new Map<string, number>();
  for (const { folder: each } of held) matching.set(each.id, (matching.get(each.id) ?? 0) + 1);
  const heading = (each: Folder): string => {
    const label = each.label === undefined ? '' : ` ${JSON.stringify(each.label)}`;
    const total = each.rules.length;
    const count = filtered ? `${matching.get(each.id) ?? 0} of ${total} rules match` : `${total} rules`;
    return `${reading.qualified(each.id)}${label} (${count})`;
  };
  const own = ownGroups(documents.script);
  const textOf = (entry: Held): string => {
    switch (detail) {
      case 'labels':
        return ruleLabels(entry.rule, reading);
      case 'summary':
        return ruleSummary(entry.rule, reading);
      case 'full':
        return fullText(entry, reading, own);
    }
  };
  const rows = held.map(
    (entry): ListRow => ({
      heading: heading(entry.folder),
      get text() {
        return textOf(entry);
      },
    }),
  );
  const count = held.length === 1 ? '1 rule' : `${held.length} rules`;
  const matched = held.length === 1 ? 'matches' : 'match';
  const before = [filtered ? `${count} ${matched}.` : `${count}.`, ...notes];
  if (parsed.args.detail === undefined && labelsBy !== null) {
    const why = labelsBy === 'uses_of' ? 'for uses_of' : `for more than ${LABELS_ABOVE_RULES} rules`;
    before.push(
      `Labels ${why}: call again with ids and detail "summary" for sentences, or "full" for JSON and etags.`,
    );
  }
  if (held.length === 0) return answered(call, before.join('\n'));
  const list = listPage(rowsOf(rows), {
    offset: page.offset,
    rev: call.start.rev,
    key,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow: NARROW,
  });
  return answered(call, [...before, list.text].join('\n'));
}
