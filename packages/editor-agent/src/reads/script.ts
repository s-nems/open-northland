import { scopeOf } from '@open-northland/editor/model';
import { ownGroups } from '@open-northland/editor/rules';
import type { Folder, Rule } from '@open-northland/map-format';
import { z } from 'zod';
import { type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import {
  etagOf,
  foldRule,
  type RuleReading,
  ruleReading,
  ruleSentenceText,
  ruleSummary,
} from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import { parseArgs } from './args.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { matchedWords, queryWords, wordsOf } from './query.js';
import { answered, listRoom } from './reply.js';
import { scriptUsers } from './uses.js';

export const ReadScriptArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  ids: z.array(z.string()).optional().describe('Rule ids to read, such as ["r12", "r13"].'),
  query: z
    .string()
    .optional()
    .describe('Words to find in labels, sentences, line kinds and ids; any word matches.'),
  uses_of: z
    .string()
    .optional()
    .describe('An id of a place, group, signal, tribute, text, page or rule: the rules naming it.'),
  folder: z.string().optional().describe('A folder id: only its rules.'),
  detail: z
    .enum(['summary', 'full'])
    .optional()
    .describe('"summary" (default): one line per rule. "full": also its JSON and etag.'),
  cursor: z.string().optional().describe('The cursor the end of a cut answer gives.'),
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
const NARROW = 'narrow with folder, query, uses_of or ids';

interface Held {
  readonly rule: Rule;
  readonly folder: Folder;
  readonly run: number;
}

/** The words a query finds `rule` by: its label, sentence, line kinds and the ids it names. */
function haystackOf(rule: Rule, reading: RuleReading): ReadonlySet<string> {
  const named = reading.index
    .namedBy(rule.id)
    .flatMap((referent) => (typeof referent === 'string' ? [referent, reading.qualified(referent)] : []));
  const kinds = [...rule.conditions, ...rule.actions].map((line) => line.kind);
  const text = [rule.id, rule.label ?? '', ruleSentenceText(rule, reading), ...kinds, ...named].join(' ');
  return new Set(wordsOf(text));
}

function fullText(held: Held, reading: RuleReading, own: ReturnType<typeof ownGroups>): string {
  const { rule, rows } = foldRule(held.rule, held.folder.id, own);
  const lines = [
    ruleSummary(held.rule, reading),
    `json ${JSON.stringify(rule)}`,
    `etag ${etagOf(held.rule)}`,
  ];
  for (const { index, count } of rows) {
    const first = index + 1;
    const last = index + count - 1;
    const rest = first === last ? `actions[${first}] continues` : `actions[${first}..${last}] continue`;
    lines.push(`row: ${rest} actions[${index}]; edit them as one action`);
  }
  return lines.join('\n');
}

/** The filters of a call, each id known in the scope; null where the call sets none. */
interface RuleFilters {
  readonly ids: readonly string[] | null;
  readonly folder: string | null;
  readonly usesOf: string | null;
  readonly query: string | null;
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
  if (filters.usesOf !== null) {
    const users = scriptUsers(reading.index, filters.usesOf);
    const rules = new Set(users.flatMap((user) => (user.kind === 'rule' ? [user.id] : [])));
    held = held.filter(({ rule }) => rules.has(rule.id));
    const plans = users.flatMap((user) => (user.kind === 'plan' ? [`seat ${user.seat}`] : []));
    if (plans.length > 0) notes.push(`Also named by the plan of ${plans.join(', ')} (read_players).`);
  }
  if (filters.query !== null) {
    const words = queryWords(filters.query);
    held = held
      .map((entry) => ({ entry, score: matchedWords(words, haystackOf(entry.rule, reading)) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.entry.run - b.entry.run)
      .map(({ entry }) => entry);
    notes.push(
      `Ranked by how many of the words ${words.map((word) => `"${word}"`).join(' ')} each rule holds.`,
    );
  }
  return { held, notes };
}

/** `read_script`: rules as one line each, or with their JSON and etag, filtered and paged. */
export function readScript(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(ReadScriptArgs, args);
  if (!parsed.ok) return parsed.reply;
  const { scope, ids, query, uses_of: usesOf, folder, detail = 'summary', cursor } = parsed.args;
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
  const page = readCursor(cursor, model.generation);
  const refusals = [
    ...Object.values(picked).flatMap((answer) => (answer === null || answer.ok ? [] : answer.refusals)),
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
    usesOf: picked.usesOf?.ok ? (picked.usesOf.ids[0] ?? null) : null,
    query: query ?? null,
  });

  const filtered = ids !== undefined || folder !== undefined || usesOf !== undefined || query !== undefined;
  const matching = new Map<string, number>();
  for (const { folder: each } of held) matching.set(each.id, (matching.get(each.id) ?? 0) + 1);
  const heading = (each: Folder): string => {
    const label = each.label === undefined ? '' : ` ${JSON.stringify(each.label)}`;
    const total = each.rules.length;
    const count = filtered ? `${matching.get(each.id) ?? 0} of ${total} rules match` : `${total} rules`;
    return `${reading.qualified(each.id)}${label} (${count})`;
  };
  const own = ownGroups(documents.script);
  const rows = held.map(
    (entry): ListRow => ({
      heading: heading(entry.folder),
      get text() {
        return detail === 'full' ? fullText(entry, reading, own) : ruleSummary(entry.rule, reading);
      },
    }),
  );
  const count = held.length === 1 ? '1 rule' : `${held.length} rules`;
  const matched = held.length === 1 ? 'matches' : 'match';
  const before = [filtered ? `${count} ${matched}.` : `${count}.`, ...notes];
  if (held.length === 0) return answered(call, before.join('\n'));
  const list = listPage(rowsOf(rows), {
    offset: page.offset,
    rev: model.generation,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow: NARROW,
  });
  return answered(call, [...before, list.text].join('\n'));
}
