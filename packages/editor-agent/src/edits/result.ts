import { jsonFingerprint, type SubMapId } from '@open-northland/data';
import { type Finding, type ProblemSubject, subjectKey } from '@open-northland/editor/check';
import type { MapContent, ScopeDocuments } from '@open-northland/editor/model';
import { textUses } from '@open-northland/editor/texts';
import type {
  ActionLine,
  ConditionLine,
  Folder,
  Rule,
  ScriptDocument,
  TextId,
} from '@open-northland/map-format';
import { DEFAULT_RESPONSE_CHARS, HARD_CAP_CHARS } from '../budget/index.js';
import type { AgentPorts } from '../ports/index.js';
import { etagOf, foldedRepeat, type RuleReading, ruleSummary } from '../script/index.js';
import { qualifiedId } from '../session/index.js';
import { storedRules } from './batch.js';
import { HANDLERS } from './engine.js';
import type { Draft, Touch, TouchChange } from './handler.js';

/** The most written entities a result shows with their sentence or line; the rest are listed by id.
 *  An agent design value. */
export const MAX_SUMMARIES = 40;
/** The most ids one line of a result lists before it counts the rest. An agent design value. */
export const MAX_LISTED_IDS = 20;
/** The most check findings a result lists each way. An agent design value. */
export const MAX_DELTA_ROWS = 20;
/** The most notes a result prints before it counts the rest. An agent design value. */
export const MAX_NOTES = 30;
/** Room a result leaves for the header above it within the hard cap. An agent design value: a header
 *  names at most a bounded number of player edits. */
const HEADER_ROOM = 2000;

/** What a batch answers with, applied or tried as a dry run. */
export interface Outcome {
  readonly ports: AgentPorts;
  readonly reading: RuleReading;
  readonly map: MapContent;
  readonly scope: SubMapId | null;
  readonly opCount: number;
  readonly note: string;
  readonly names: ReadonlyMap<string, string>;
  /** The scope's documents the batch was made from. */
  readonly base: ScopeDocuments;
  readonly draft: Draft;
  /** Whether the batch changes a document, which records an undo step. */
  readonly changed: boolean;
  /** The map's findings before and after the commit; null on a dry run, which commits nothing. */
  readonly checks: { readonly before: readonly Finding[]; readonly after: readonly Finding[] } | null;
}

const HEADER_FIELDS = ['label', 'active', 'visible', 'objective', 'skip', 'require'] as const;
type Line = ConditionLine | ActionLine;

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

function listed(ids: readonly string[]): string {
  const shown = ids.slice(0, MAX_LISTED_IDS).join(', ');
  const rest = ids.length - MAX_LISTED_IDS;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

/** How many lines of `after` are not in `before` and the other way, as multisets. */
function lineDelta(before: readonly Line[], after: readonly Line[]) {
  const held = new Map<string, number>();
  for (const line of before) {
    const key = jsonFingerprint(line);
    held.set(key, (held.get(key) ?? 0) + 1);
  }
  let added = 0;
  for (const line of after) {
    const key = jsonFingerprint(line);
    const count = held.get(key) ?? 0;
    if (count > 0) held.set(key, count - 1);
    else added += 1;
  }
  const removed = [...held.values()].reduce((sum, count) => sum + count, 0);
  return { added, removed };
}

/** The fields that differ between lines of one kind at the same index of two lists of one length;
 *  null where a line changed its kind, or the lists differ in length. */
function changedFields(before: readonly Line[], after: readonly Line[]): string[] | null {
  if (before.length !== after.length) return null;
  const fields = new Set<string>();
  for (const [at, was] of before.entries()) {
    const now = after[at];
    if (now === undefined || jsonFingerprint(was) === jsonFingerprint(now)) continue;
    if (now.kind !== was.kind) return null;
    const a: Readonly<Record<string, unknown>> = was;
    const b: Readonly<Record<string, unknown>> = now;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) fields.add(key);
    }
  }
  return [...fields];
}

/** `+1 condition, 1 action changed (text); changed: label, repeat`: what a write did to `before`, as
 *  the agent reads rules, pacing folded. A line that left as another came is one changed line. */
function ruleDelta(before: Rule, after: Rule): string {
  const was = foldedRepeat(before);
  const now = foldedRepeat(after);
  const parts: string[] = [];
  const lists = [
    ['condition', was.conditions, now.conditions],
    ['action', before.actions, after.actions],
  ] as const;
  for (const [noun, old, next] of lists) {
    const { added, removed } = lineDelta(old, next);
    const swapped = Math.min(added, removed);
    if (added > swapped) parts.push(`+${counted(added - swapped, noun)}`);
    if (removed > swapped) parts.push(`-${counted(removed - swapped, noun)}`);
    if (swapped === 0) continue;
    const fields = changedFields(old, next);
    const which = fields === null || fields.length === 0 ? '' : ` (${fields.join(', ')})`;
    parts.push(`${counted(swapped, noun)} changed${which}`);
  }
  const changed = HEADER_FIELDS.filter((field) => before[field] !== after[field]).map(String);
  if (JSON.stringify(was.repeat) !== JSON.stringify(now.repeat)) changed.push('repeat');
  const lines = parts.join(', ');
  const header = changed.length === 0 ? '' : `changed: ${changed.join(', ')}`;
  return [lines, header].filter((part) => part !== '').join('; ') || 'as it was';
}

/** Where rule `id` stands in `script`: its folder and the rule after it. */
function placeText(script: ScriptDocument, id: string, reading: RuleReading): string {
  const folder = script.folders.find((each) => each.rules.some((rule) => rule.id === id));
  if (folder === undefined) return '';
  const at = folder.rules.findIndex((rule) => rule.id === id);
  const next = folder.rules[at + 1];
  const where = next === undefined ? 'at the end' : `before ${reading.qualified(next.id)}`;
  return `moved to ${reading.qualified(folder.id)}, ${where}`;
}

/** The touches of the batch by entity, in the order the ops first touched them. */
function touchesById(touched: readonly Touch[]): Map<string, Touch[]> {
  const byId = new Map<string, Touch[]>();
  for (const touch of touched) {
    const key = `${touch.type} ${touch.id}`;
    byId.set(key, [...(byId.get(key) ?? []), touch]);
  }
  return byId;
}

const has = (touches: readonly Touch[], change: TouchChange): boolean =>
  touches.some((touch) => touch.change === change);

function ruleText(
  id: string,
  touches: readonly Touch[],
  script: ScriptDocument,
  reading: RuleReading,
): string {
  const rule = storedRules(script).get(id)?.rule;
  if (rule === undefined || has(touches, 'deleted')) return `${reading.qualified(id)} deleted`;
  const what: string[] = [];
  const before = touches.find((touch) => touch.before !== undefined)?.before;
  if (has(touches, 'created')) what.push('new');
  else if (before !== undefined) what.push(ruleDelta(before, rule));
  const naming = [...new Set(touches.flatMap((touch) => (touch.naming === undefined ? [] : [touch.naming])))];
  if (naming.length > 0) what.push(`lines naming ${naming.map(reading.qualified).join(', ')} removed`);
  if (has(touches, 'moved')) what.push(placeText(script, id, reading));
  return `${ruleSummary(rule, reading)}\n  etag ${etagOf(rule)} | ${what.join('; ')}`;
}

function folderText(folder: Folder | undefined, id: string, touches: readonly Touch[], reading: RuleReading) {
  if (folder === undefined || has(touches, 'deleted')) return `${reading.qualified(id)} deleted`;
  const label = folder.label === undefined ? '' : ` ${JSON.stringify(folder.label)}`;
  const what = has(touches, 'created') ? 'new folder' : 'label changed';
  const head = folder.label === undefined ? { id: folder.id } : { id: folder.id, label: folder.label };
  return `${reading.qualified(id)}${label} | ${what} | etag ${etagOf(head)}`;
}

/** The texts something named before the batch and nothing names after it, which it did not delete. */
function textsLeftUnused(base: ScopeDocuments, draft: Draft): TextId[] {
  const before = textUses(base);
  const after = textUses({ script: draft.script, texts: draft.texts, briefing: base.briefing });
  return [...before.keys()].filter((id) => !after.has(id) && draft.texts.texts[id] !== undefined);
}

const linesKey = (rule: Rule): string =>
  jsonFingerprint({ conditions: rule.conditions, actions: rule.actions });

/** A note for each new rule whose lines equal a stored rule's, which a resent create leaves. */
function duplicateNotes(outcome: Outcome, created: readonly string[]): string[] {
  if (created.length === 0) return [];
  const { base, draft, reading } = outcome;
  const stored = new Map<string, Rule>();
  for (const { rule } of storedRules(base.script).values()) {
    if (rule.conditions.length + rule.actions.length > 0 && !stored.has(linesKey(rule)))
      stored.set(linesKey(rule), rule);
  }
  return created.flatMap((id) => {
    const rule = storedRules(draft.script).get(id)?.rule;
    const twin = rule === undefined ? undefined : stored.get(linesKey(rule));
    if (twin === undefined) return [];
    const label = twin.label === undefined ? '' : ` (${JSON.stringify(twin.label)})`;
    return [
      `${reading.qualified(id)} is identical to ${reading.qualified(twin.id)}${label}. If this was a retry, delete one; send request_id with writes to make retries safe.`,
    ];
  });
}

/** The findings of `from` that `minus` lacks, as multisets. */
function without(from: readonly Finding[], minus: readonly Finding[]): Finding[] {
  const key = (finding: Finding) =>
    `${finding.check} ${subjectKey(finding.subject)} ${JSON.stringify(finding.message)}`;
  const held = new Map<string, number>();
  for (const finding of minus) held.set(key(finding), (held.get(key(finding)) ?? 0) + 1);
  return from.filter((finding) => {
    const count = held.get(key(finding)) ?? 0;
    if (count === 0) return true;
    held.set(key(finding), count - 1);
    return false;
  });
}

/** ` s1:r12`, ` seat 2`: what a finding is about, as a delta row names it; nothing for the map. */
function subjectText(map: MapContent, { subMap, thing }: ProblemSubject): string {
  switch (thing.kind) {
    case 'id':
      return ` ${qualifiedId(map, subMap, thing.id)}`;
    case 'seat':
      return ` seat ${thing.seat}`;
    case 'cell':
      return ` cell ${thing.cell}`;
    case 'map':
    case 'asset':
      return '';
  }
}

/** What a finding is about and what its fix opens, without its words: a finding whose words alone
 *  differ, such as a count, changed rather than came. */
const placeKey = (finding: Finding): string =>
  `${finding.check} ${subjectKey(finding.subject)} ${JSON.stringify(finding.fix)}`;

/** Every finding the commit added, removed or reworded over the whole map, whatever it is about: a
 *  finding about a language or a count changes with what the batch wrote as much as one about an id. */
function deltaText(outcome: Outcome): string[] {
  const { checks, ports, map } = outcome;
  if (checks === null) return ['checks: not run on a dry run; they run on the applied batch'];
  const came = without(checks.after, checks.before);
  const left = without(checks.before, checks.after);
  const changed: Finding[] = [];
  const added = came.filter((finding) => {
    const at = left.findIndex((each) => placeKey(each) === placeKey(finding));
    if (at < 0) return true;
    left.splice(at, 1);
    changed.push(finding);
    return false;
  });
  const counts = [
    [added.length, 'new'],
    [left.length, 'gone'],
    [changed.length, 'changed'],
  ] as const;
  const said = counts.filter(([count]) => count > 0).map(([count, word]) => `${count} ${word}`);
  if (said.length === 0) return ['checks after the write: no change'];
  const row = (sign: string, finding: Finding): string =>
    `${sign} ${finding.check}${subjectText(map, finding.subject)}: ${ports.words.text(finding.message)}`;
  const rows = (sign: string, findings: readonly Finding[]) => {
    const shown = findings.slice(0, MAX_DELTA_ROWS).map((finding) => row(sign, finding));
    const rest = findings.length - shown.length;
    return rest > 0 ? [...shown, `${sign} and ${rest} more (get_problems)`] : shown;
  };
  return [
    `checks after the write: ${said.join(', ')}`,
    ...rows('+', added),
    ...rows('-', left),
    ...rows('~', changed),
  ];
}

/** Each written entity's line, in the order the ops first touched it, the ones left unchanged apart. */
function entityLines(outcome: Outcome) {
  const { draft, reading } = outcome;
  const written: { readonly id: string; readonly text: string }[] = [];
  const unchanged: string[] = [];
  const created: string[] = [];
  const folders = new Map<string, Folder>(draft.script.folders.map((folder) => [folder.id, folder]));
  for (const touches of touchesById(draft.touched).values()) {
    const [first] = touches;
    if (first === undefined) continue;
    const id = reading.qualified(first.id);
    const summary = HANDLERS[first.type].summary;
    if (touches.every((touch) => touch.change === 'unchanged')) unchanged.push(id);
    else if (first.type === 'folder')
      written.push({ id, text: folderText(folders.get(first.id), first.id, touches, reading) });
    else if (summary !== undefined) written.push({ id, text: summary(first.id, touches, draft, reading) });
    else written.push({ id, text: ruleText(first.id, touches, draft.script, reading) });
    if (first.type === 'rule' && has(touches, 'created')) created.push(first.id);
  }
  return { written, unchanged, created };
}

const lineChars = (lines: readonly string[]): number => lines.reduce((sum, line) => sum + line.length + 1, 0);

/**
 * The answer of a batch, essentials first so a cut never takes them: what was applied and its undo
 * step, the `$name`s, each written entity while the budget lasts and the rest by id, the notes on how
 * values read back, and the check findings the commit added, removed or changed.
 */
export function resultText(outcome: Outcome): string {
  const { draft, reading, names, opCount, note, checks } = outcome;
  const tried = checks === null;
  const ops = counted(opCount, 'op');
  const head = tried
    ? `Dry run: nothing was applied. The ${ops} would apply${outcome.changed ? ` as one undo step: ${note}` : ' but change nothing'}. Ids and etags below are provisional; send the call without dry_run to apply it.`
    : outcome.changed
      ? `Applied ${ops} as one undo step: ${note}`
      : `Applied ${ops}; nothing changed, so no undo step was recorded.`;
  const essentials = [head];
  if (names.size > 0) {
    const pairs = [...names].map(([name, id]) => `${name}=${reading.qualified(id)}`).join(', ');
    essentials.push(`${tried ? 'names (provisional)' : 'names'}: ${pairs}`);
  }
  const { written, unchanged, created } = entityLines(outcome);
  const notes = [...draft.notes, ...duplicateNotes(outcome, created)];
  const unused = textsLeftUnused(outcome.base, draft).map(reading.qualified);
  if (unused.length > 0) {
    notes.push(
      `nothing names ${listed(unused)} any more; delete them with {"op": "delete", "type": "text", "id": ...} unless you will name them again.`,
    );
  }
  const noteLines = notes.slice(0, MAX_NOTES).map((each) => `note: ${each}`);
  if (notes.length > MAX_NOTES) noteLines.push(`and ${notes.length - MAX_NOTES} more notes`);
  const tail = [
    ...(unchanged.length > 0 ? [`unchanged, etags stand: ${listed(unchanged)}`] : []),
    ...noteLines,
    ...deltaText(outcome),
  ];
  let room = DEFAULT_RESPONSE_CHARS - lineChars(essentials) - lineChars(tail);
  const shown: string[] = [];
  for (const entity of written) {
    if (shown.length >= MAX_SUMMARIES || entity.text.length + 1 > room) break;
    shown.push(entity.text);
    room -= entity.text.length + 1;
  }
  const more = written.slice(shown.length).map((entity) => entity.id);
  if (more.length > 0) {
    shown.push(`${more.length} more written, read them with read_script or find_things ids: ${listed(more)}`);
  }
  const text = [...essentials, ...shown, ...tail].join('\n');
  const cap = HARD_CAP_CHARS - HEADER_ROOM;
  if (text.length <= cap) return text;
  const cut = tried
    ? '[cut at the cap; nothing was applied]'
    : '[cut at the cap; the batch was applied, do not send it again]';
  return `${text.slice(0, cap - cut.length - 1)}\n${cut}`;
}
