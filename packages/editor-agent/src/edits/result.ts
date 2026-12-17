import { jsonFingerprint, type SubMapId } from '@open-northland/data';
import {
  buildProblemReport,
  type Finding,
  intendedMark,
  markKey,
  type ProblemSubject,
  subjectKey,
} from '@open-northland/editor/check';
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
import { checkText } from '../reads/problems.js';
import { etagOf, foldedRepeat, lineSentenceText, type RuleReading, ruleSummary } from '../script/index.js';
import { qualifiedId } from '../session/index.js';
import { storedRules } from './batch.js';
import { hintSubjects, intendedOp } from './checks.js';
import { HANDLERS } from './engine.js';
import type { Draft, LineChange, Touch, TouchChange } from './handler.js';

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
  /** The map's findings before and after the commit, each null where the host could not read them;
   *  null on a dry run, which commits nothing. */
  readonly checks: {
    readonly before: readonly Finding[] | null;
    readonly after: readonly Finding[] | null;
  } | null;
  /** The written entities by id and etag alone: a dry run of the same call printed them in full. */
  readonly compact?: boolean;
  /** The checks whose intended mark an earlier answer of the session spelled out; this one adds to it. */
  readonly hinted?: Set<string>;
}

const HEADER_FIELDS = [
  'label',
  'seats',
  'active',
  'visible',
  'objective',
  'objectiveCounter',
  'objectiveCountdown',
  'objectiveSeat',
  'skip',
  'require',
] as const;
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
  const changed = HEADER_FIELDS.filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  ).map(String);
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
    const touches = byId.get(key);
    if (touches === undefined) byId.set(key, [touch]);
    else touches.push(touch);
  }
  return byId;
}

const has = (touches: readonly Touch[], change: TouchChange): boolean =>
  touches.some((touch) => touch.change === change);

/** `50`, `"p2"`, or `unset` for a field a line or rule leaves out. */
const valueText = (value: unknown): string => (value === undefined ? 'unset' : JSON.stringify(value));

/** `amount 50 -> 25, point "p1" -> "p2"`: the fields that differ between two lines, or `as it was`. */
function fieldChanges(before: Line, after: Line): string {
  const a: Readonly<Record<string, unknown>> = before;
  const b: Readonly<Record<string, unknown>> = after;
  const changes = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
    .map((key) => `${key} ${valueText(a[key])} -> ${valueText(b[key])}`);
  return changes.length === 0 ? 'as it was' : changes.join(', ');
}

/** `r56 actions[17] addTributeGoods amount 50 -> 25`, `r56 + conditions[2] <sentence>`: one line op's
 *  row, a set by its fields, an added or removed line by its sentence. */
function lineRow(id: string, rule: Rule, change: LineChange, reading: RuleReading): string {
  switch (change.kind) {
    case 'set': {
      const { list, line } = change.after;
      return `${id} ${list}[${change.index}] ${line.kind} ${fieldChanges(change.before.line, line)}`;
    }
    case 'add':
    case 'remove': {
      const sign = change.kind === 'add' ? '+' : '-';
      const sentence = lineSentenceText(rule, change.line, reading);
      return `${id} ${sign} ${change.line.list}[${change.index}] ${sentence}`;
    }
  }
}

/** The header fields of a rule as the agent writes them, the pacing folded into `repeat`. */
function headerOf(rule: Rule): Readonly<Record<string, unknown>> {
  const { repeat } = foldedRepeat(rule);
  return {
    label: rule.label,
    seats: rule.seats,
    active: rule.active === true,
    visible: rule.visible === true,
    objective: rule.objective,
    objectiveCounter: rule.objectiveCounter,
    objectiveCountdown: rule.objectiveCountdown,
    objectiveSeat: rule.objectiveSeat,
    skip: rule.skip === true,
    require: rule.require,
    repeat,
  };
}

/** `label "Old" -> "New", repeat false -> {"every":300}`: what a patch changed of a rule's header, or
 *  what it did to the rule where its header stayed. */
function headerChanges(before: Rule, after: Rule): string {
  const was = headerOf(before);
  const now = headerOf(after);
  const changes = Object.keys(now)
    .filter((key) => JSON.stringify(was[key]) !== JSON.stringify(now[key]))
    .map((key) => `${key} ${valueText(was[key])} -> ${valueText(now[key])}`);
  return changes.length === 0 ? ruleDelta(before, after) : changes.join(', ');
}

/** One row per op that edited rule `id` in place: its line ops, its patch, the lines a deletion took and
 *  its move. */
function editRows(id: string, rule: Rule, touches: readonly Touch[], outcome: Outcome): string[] {
  const { reading, draft } = outcome;
  const name = reading.qualified(id);
  const rows: string[] = [];
  const naming = new Set<string>();
  let patched = false;
  for (const touch of touches) {
    if (touch.lines !== undefined) {
      const context = touch.before ?? rule;
      rows.push(...touch.lines.map((change) => lineRow(name, context, change, reading)));
    } else if (touch.change === 'patched' && touch.before !== undefined && !patched) {
      patched = true;
      rows.push(`${name} ${headerChanges(touch.before, rule)}`);
    } else if (touch.change === 'linesRemoved' && touch.naming !== undefined) naming.add(touch.naming);
  }
  if (naming.size > 0)
    rows.push(`${name} lines naming ${[...naming].map(reading.qualified).join(', ')} removed`);
  if (has(touches, 'moved')) rows.push(`${name} ${placeText(draft.script, id, reading)}`);
  return rows;
}

/** A created or replaced rule in full, with what the write did; a rule edited in place as one row per
 *  op, the last carrying its etag. */
function ruleText(id: string, touches: readonly Touch[], outcome: Outcome): string {
  const { draft, reading } = outcome;
  const rule = storedRules(draft.script).get(id)?.rule;
  if (rule === undefined || has(touches, 'deleted')) return `${reading.qualified(id)} deleted`;
  const rows =
    has(touches, 'created') || has(touches, 'replaced') ? [] : editRows(id, rule, touches, outcome);
  if (rows.length > 0) return `${rows.join('\n')} | etag ${etagOf(rule)}`;
  const before = touches.find((touch) => touch.before !== undefined)?.before;
  const what = [has(touches, 'created') ? 'new' : before === undefined ? '' : ruleDelta(before, rule)];
  const naming = [...new Set(touches.flatMap((touch) => (touch.naming === undefined ? [] : [touch.naming])))];
  if (naming.length > 0) what.push(`lines naming ${naming.map(reading.qualified).join(', ')} removed`);
  if (has(touches, 'moved')) what.push(placeText(draft.script, id, reading));
  const done = what.filter((part) => part !== '').join('; ');
  return `${ruleSummary(rule, reading)}\n  etag ${etagOf(rule)}${done === '' ? '' : ` | ${done}`}`;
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
  const after = textUses({ script: draft.script, texts: draft.texts, briefing: draft.briefing });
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

/** The fewest findings of one check about one subject a delta folds behind the first. An agent design
 *  value: a missing translation per language says the same thing several times. */
const FOLDED_CHECK_ROWS = 3;

/** `findings` with each run of one check about one subject, of at least {@link FOLDED_CHECK_ROWS},
 *  folded into its first and a count. */
function foldedChecks(
  findings: readonly Finding[],
  map: MapContent,
): readonly { readonly first: Finding; readonly more: number }[] {
  const groups = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = `${finding.check}${subjectText(map, finding.subject)}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [finding]);
    else group.push(finding);
  }
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    if (group.length < FOLDED_CHECK_ROWS) return group.map((each) => ({ first: each, more: 0 }));
    return [{ first, more: group.length - 1 }];
  });
}

/** Every finding the commit added, removed or reworded over the whole map, whatever it is about: a
 *  finding about a language or a count changes with what the batch wrote as much as one about an id. */
function deltaText(outcome: Outcome): string[] {
  const { checks, ports, map } = outcome;
  if (checks === null) return ['checks: not run on a dry run; they run on the applied batch'];
  const { before, after } = checks;
  if (before === null || after === null)
    return ["checks after the write: the editor's problems could not be read; get_problems reads them"];
  // A warning marked intended leaves the count, so the delta tells only the unmarked ones.
  const marks = new Set(outcome.draft.editor.intended.map(markKey));
  const open = (finding: Finding) => !marks.has(markKey(intendedMark(finding.check, finding.subject)));
  const came = without(after, before).filter(open);
  const left = without(before, after).filter(open);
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
    `${sign} ${finding.check}${subjectText(map, finding.subject)}: ${checkText(ports, finding.message)}`;
  const rows = (sign: string, findings: readonly Finding[]) => {
    const shown = foldedChecks(findings.slice(0, MAX_DELTA_ROWS), map).flatMap(({ first, more }) => [
      row(sign, first),
      ...(more === 0 ? [] : [`${sign} and ${more} more ${first.check}${subjectText(map, first.subject)}`]),
    ]);
    const rest = findings.length - Math.min(findings.length, MAX_DELTA_ROWS);
    return rest > 0 ? [...shown, `${sign} and ${rest} more (get_problems)`] : shown;
  };
  return [
    `checks after the write: ${said.join(', ')}`,
    ...rows('+', added),
    ...rows('-', left),
    ...rows('~', changed),
    ...fixHints(added),
    ...markHint(added, outcome.hinted),
  ];
}

/** `fix: ...`: what would clear a new warning, for the warnings whose cure an op states; by subject. */
const FIX_HINTS: Readonly<Partial<Record<string, (ids: readonly string[]) => string>>> = {
  'rules.neverSwitchedOn': (ids) =>
    `fix for ${listed(ids)}: add {"kind": "switchOnRule", "rule": "${ids[0] ?? ''}"} to a rule that runs, one line per rule, or patch the rule {"active": true}.`,
};

function fixHints(added: readonly Finding[]): string[] {
  return Object.entries(FIX_HINTS).flatMap(([check, hint]) => {
    const ids = hintSubjects(added.filter((finding) => finding.check === check));
    return ids.length === 0 || hint === undefined ? [] : [hint(ids)];
  });
}

/** The op that marks the first new warning intended, about its subjects; a warning about the whole
 *  map takes a map-wide mark, which the hint says hides the whole check. */
function markHint(added: readonly Finding[], hinted = new Set<string>()): string[] {
  const [warning] = buildProblemReport(added, []).filter((row) => row.section === 'warning');
  if (warning === undefined) return [];
  if (hinted.has(warning.check))
    return [`hint: to keep the new ${warning.check} warning, mark it intended as shown before (type check).`];
  hinted.add(warning.check);
  const subjects = hintSubjects(warning.findings);
  const op = intendedOp(warning.check, subjects);
  const whole =
    subjects.length === 0
      ? `; the mark is about the whole map and hides every ${warning.check} warning, also later ones`
      : '';
  return [`hint: where the player wants a new warning as it is, mark it intended: ${op}${whole}`];
}

/** Each written entity's line, in the order the ops first touched it, the ones left unchanged apart. */
function entityLines(outcome: Outcome) {
  const { draft, reading } = outcome;
  const documents = {
    script: draft.script,
    texts: draft.texts,
    briefing: draft.briefing,
    editor: draft.editor,
    meta: draft.meta,
    main: draft.main,
  };
  const written: { readonly id: string; readonly text: string; readonly etag: string }[] = [];
  const unchanged: string[] = [];
  const created: string[] = [];
  const folders = new Map<string, Folder>(draft.script.folders.map((folder) => [folder.id, folder]));
  for (const touches of touchesById(draft.touched).values()) {
    const [first] = touches;
    if (first === undefined) continue;
    const id = reading.qualified(first.id);
    const { summary, etag: etagIn } = HANDLERS[first.type];
    const etag = etagIn(documents, first.id);
    // A mark's row says why it marked nothing, so a check is never listed as merely unchanged.
    if (first.type !== 'check' && touches.every((touch) => touch.change === 'unchanged')) unchanged.push(id);
    else if (first.type === 'folder')
      written.push({ id, etag, text: folderText(folders.get(first.id), first.id, touches, reading) });
    else if (summary !== undefined)
      written.push({ id, etag, text: summary(first.id, touches, draft, reading, outcome.ports) });
    else written.push({ id, etag, text: ruleText(first.id, touches, outcome) });
    if (first.type === 'rule' && has(touches, 'created')) created.push(first.id);
  }
  return { written, unchanged, created };
}

/** What parts two ids with their etags on one line. */
const PAIR_SEPARATOR = ', ';

/** The written entities past the budget by id and etag, while `room` lasts; the rest by count. */
function moreText(more: readonly { readonly id: string; readonly etag: string }[], room: number): string {
  const head = `${more.length} more written, each with its etag (read_script or find_things ids reads them):`;
  const pairs: string[] = [];
  let left = room - head.length;
  for (const { id, etag } of more) {
    const pair = etag === '' ? id : `${id} ${etag}`;
    const takes = pair.length + PAIR_SEPARATOR.length;
    if (takes > left) break;
    pairs.push(pair);
    left -= takes;
  }
  const rest = more.length - pairs.length;
  const tail = rest > 0 ? ` and ${rest} more, whose etags read_script with ids and detail "full" prints` : '';
  return `${head} ${pairs.join(PAIR_SEPARATOR)}${tail}`;
}

/** An id as answers print it, bare or qualified: `r12`, `g3`, `s1:u40`. */
const ID_IN_NOTE = /\b(?:[a-z]\w*:)?[a-z]{1,2}\d+\b/g;

/** `notes` with those alike but for the ids they name folded into the first, followed by `(likewise
 *  r7, r8)` naming the ids that told the others apart, as refusal rows fold. */
export function foldedNotes(notes: readonly string[]): string[] {
  const byShape = new Map<string, { readonly first: string; readonly ids: string[][] }>();
  for (const note of notes) {
    const shape = note.replace(ID_IN_NOTE, '#');
    const ids = note.match(ID_IN_NOTE) ?? [];
    const held = byShape.get(shape);
    if (held === undefined) byShape.set(shape, { first: note, ids: [ids] });
    else held.ids.push(ids);
  }
  return [...byShape.values()].map(({ first, ids }) => {
    const [own = [], ...others] = ids;
    if (others.length === 0) return first;
    const told = others.map((each) => [...new Set(each.filter((id, at) => id !== own[at]))].join(' '));
    return `${first} (likewise ${[...new Set(told)].join(', ')})`;
  });
}

/** The written entities by id and etag on one line. */
function compactText(written: readonly { readonly id: string; readonly etag: string }[]): string {
  const pairs = written.map(({ id, etag }) => (etag === '' ? id : `${id} ${etag}`));
  return `written, as the dry run showed them (read_script or find_things with ids prints them): ${pairs.join(', ')}`;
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
    ? `Dry run: nothing was applied. The ${ops} would apply${outcome.changed ? ` as one undo step: ${note}` : ' but change nothing'}. Ids and etags below are provisional; the last line applies it.`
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
  const folded = foldedNotes(notes);
  const noteLines = folded.slice(0, MAX_NOTES).map((each) => `note: ${each}`);
  if (folded.length > MAX_NOTES) noteLines.push(`and ${folded.length - MAX_NOTES} more notes`);
  const tail = [
    ...(unchanged.length > 0 ? [`unchanged, etags stand: ${listed(unchanged)}`] : []),
    ...noteLines,
    ...deltaText(outcome),
  ];
  let room = DEFAULT_RESPONSE_CHARS - lineChars(essentials) - lineChars(tail);
  const shown: string[] = outcome.compact === true && written.length > 0 ? [compactText(written)] : [];
  for (const entity of outcome.compact === true ? [] : written) {
    if (shown.length >= MAX_SUMMARIES || entity.text.length + 1 > room) break;
    shown.push(entity.text);
    room -= entity.text.length + 1;
  }
  const more = outcome.compact === true ? [] : written.slice(shown.length);
  if (more.length > 0) shown.push(moreText(more, room));
  const text = [...essentials, ...shown, ...tail].join('\n');
  const cap = HARD_CAP_CHARS - HEADER_ROOM;
  if (text.length <= cap) return text;
  const cut = tried
    ? '[cut at the cap; nothing was applied]'
    : '[cut at the cap; the batch was applied, do not send it again]';
  return `${text.slice(0, cap - cut.length - 1)}\n${cut}`;
}
