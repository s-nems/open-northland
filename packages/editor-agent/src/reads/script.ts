import { scopeOf } from '@open-northland/editor/model';
import { ownGroups } from '@open-northland/editor/rules';
import type { Folder } from '@open-northland/map-format';
import { z } from 'zod';
import { cursorKey, type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { etagOf, foldRule, type RuleReading, ruleLabels, ruleReading, ruleSummary } from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import { parseArgs } from './args.js';
import { fieldRefusals, fieldsText } from './fields.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { readQuery } from './query.js';
import { answered, listRoom } from './reply.js';
import {
  type Held,
  lineFilterRefusals,
  type RuleFilters,
  StateArg,
  selectRules,
  siblingNote,
  WhereArg,
  whereNotes,
} from './rule-filters.js';
import { differenceText, sameShape } from './similar.js';

export const DETAILS = ['labels', 'summary', 'full'] as const;
export type Detail = (typeof DETAILS)[number];

/** More matching rules than this answer as labels unless `detail` or `ids` says otherwise. An agent
 *  design value: about the summaries of this many rules fill one page. */
export const LABELS_ABOVE_RULES = 20;

export const ReadScriptArgs = z.strictObject({
  scope: z.string().optional(),
  ids: z.array(z.string()).optional().describe('["r12", "r13"]'),
  folder: z.string().optional(),
  kinds: z.array(z.string()).optional().describe('Rules holding a line of any of these.'),
  where: WhereArg.optional().describe(
    'Fields one line (of kinds) holds: {"seat": 1}, {"seat": {"not": 1}}, {"job": "soldier*"} (a prefix).',
  ),
  state: StateArg.optional().describe(
    'The rule\'s own fields: {"objective": true, "active": false}; repeat true is any repeat.',
  ),
  similar_to: z
    .string()
    .optional()
    .describe('A rule id: rules of the same line kinds, each with the values it sets otherwise.'),
  fields: z
    .array(z.string())
    .optional()
    .describe('["point", "seat"]: only these fields of the lines (of kinds and where).'),
  uses_of: z.string().optional().describe('An id: the rules naming it.'),
  query: z.string().optional().describe('Line kinds, ids or words, all required.'),
  detail: z
    .enum(DETAILS)
    .optional()
    .describe(
      `Default: labels for uses_of, similar_to or over ${LABELS_ABOVE_RULES} rules without ids, else summary.`,
    ),
  cursor: z.string().optional(),
});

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
const NARROW = 'narrow with folder, kinds, state, query, uses_of or ids';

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

/** `read_script`: rules as labels, sentences, or with their JSON and etag, filtered and paged. */
export function readScript(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(ReadScriptArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const { scope, ids, query, uses_of: usesOf, folder, kinds, where, state, cursor, fields } = parsed.args;
  const similarTo = parsed.args.similar_to;
  const opened = openCall(ports, session, scope, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const documents = scopeOf(model, call.scope);
  const reading = ruleReading(ports, model, call.scope);
  const known = scopeIds(documents);
  const context = { map: model, scope: call.scope, ids: known, qualified: reading.qualified };
  const pick = (written: readonly string[], kinds: ReadonlySet<ThingKind>) =>
    knownIds(written, context, kinds);
  const picked = {
    ids: ids === undefined ? null : pick(ids, RULE_KINDS),
    folder: folder === undefined ? null : pick([folder], FOLDER_KINDS),
    usesOf: usesOf === undefined ? null : pick([usesOf], USED_KINDS),
    similarTo: similarTo === undefined ? null : pick([similarTo], RULE_KINDS),
  };
  const key = cursorKey('read_script', parsed.args);
  const page = readCursor(cursor, call.start.rev, key);
  const queried = query === undefined ? null : readQuery(query, call.scope, known, documents, reading);
  const refusals = [
    ...Object.values(picked).flatMap((answer) => (answer === null || answer.ok ? [] : answer.refusals)),
    ...lineFilterRefusals(kinds, where),
    ...fieldRefusals(kinds, fields),
    ...(queried === null || queried.ok ? [] : [queried.refusal]),
    ...(page.ok ? [] : [page.refusal]),
  ];
  if (refusals.length > 0 || !page.ok)
    return answered(call, ['Nothing was read.', ...refusals].join('\n'), true);

  const all = documents.script.folders
    .flatMap((each) => each.rules.map((rule) => ({ rule, folder: each })))
    .map((entry, run) => ({ ...entry, run }));
  const filters: RuleFilters = {
    ids: picked.ids?.ok ? picked.ids.ids : null,
    folder: picked.folder?.ok ? (picked.folder.ids[0] ?? null) : null,
    kinds: kinds === undefined ? null : new Set(kinds),
    where: where ?? null,
    state: state ?? null,
    usesOf: picked.usesOf?.ok ? (picked.usesOf.ids[0] ?? null) : null,
    query: queried?.ok ? queried.reading : null,
  };
  const selected = selectRules(all, reading, filters);
  const likeId = picked.similarTo?.ok ? picked.similarTo.ids[0] : undefined;
  const like = likeId === undefined ? undefined : all.find(({ rule }) => rule.id === likeId);
  const held =
    like === undefined ? selected.held : selected.held.filter(({ rule }) => sameShape(rule, like.rule));
  const shaped = like === undefined ? all : all.filter(({ rule }) => sameShape(rule, like.rule));
  const siblings = siblingNote(shaped, reading, filters, held.length);
  const notes = [
    ...selected.notes,
    ...(siblings === null ? [] : [siblings.text]),
    ...whereNotes([...(kinds ?? []), ...(siblings?.kinds ?? [])], filters.where),
  ];

  const labelsBy =
    usesOf !== undefined || like !== undefined
      ? 'a filter'
      : ids === undefined && held.length > LABELS_ABOVE_RULES
        ? 'many'
        : null;
  const detail: Detail = parsed.args.detail ?? (labelsBy === null ? 'summary' : 'labels');
  const filtered = [ids, folder, kinds, where, state, similarTo, usesOf, query].some(
    (filter) => filter !== undefined,
  );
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
  /** A rule beside the one similar_to names: its id and label and the values it sets otherwise, or its
   *  text and those values where the call asks a detail. */
  const likeText = (entry: Held, base: Held): string => {
    if (entry.rule.id === base.rule.id) return `${ruleLabels(entry.rule, reading)} (compared)`;
    const differs = differenceText(base.rule, entry.rule, reading);
    if (parsed.args.detail !== undefined) return `${textOf(entry)}\n  differs: ${differs}`;
    const label = entry.rule.label === undefined ? '' : ` ${JSON.stringify(entry.rule.label)}`;
    return `${reading.qualified(entry.rule.id)}${label}: ${differs}`;
  };
  /** A rule as its id and label and the fields asked of its lines, after its text where the call asks
   *  a detail. */
  const fieldText = (entry: Held, asked: readonly string[]): string => {
    const values = fieldsText(entry.rule, asked, filters.kinds, filters.where, reading);
    if (parsed.args.detail !== undefined) return `${textOf(entry)}\n  fields: ${values}`;
    const label = entry.rule.label === undefined ? '' : ` ${JSON.stringify(entry.rule.label)}`;
    return `${reading.qualified(entry.rule.id)}${label}: ${values}`;
  };
  const rows = held.map(
    (entry): ListRow => ({
      heading: heading(entry.folder),
      get text() {
        if (fields !== undefined && fields.length > 0) return fieldText(entry, fields);
        return like === undefined ? textOf(entry) : likeText(entry, like);
      },
    }),
  );
  const count = held.length === 1 ? '1 rule' : `${held.length} rules`;
  const matched = held.length === 1 ? 'matches' : 'match';
  const before = [filtered ? `${count} ${matched}.` : `${count}.`, ...notes];
  if (fields !== undefined && fields.length > 0)
    before.push(
      `Each rule with the ${fields.join(', ')} of its lines${kinds === undefined ? '' : ` of ${kinds.join(' or ')}`}, by index in its JSON.`,
    );
  else if (like !== undefined)
    before.push(
      `Rules with the line kinds of ${reading.qualified(like.rule.id)} in order; each row names the values it sets otherwise than ${reading.qualified(like.rule.id)} (ids by their own prefix, other fields by name).`,
    );
  else if (parsed.args.detail === undefined && labelsBy !== null) {
    const why = labelsBy === 'a filter' ? 'for uses_of' : `for more than ${LABELS_ABOVE_RULES} rules`;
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
