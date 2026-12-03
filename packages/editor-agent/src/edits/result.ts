import { jsonFingerprint, type SubMapId } from '@open-northland/data';
import { type Finding, subjectKey } from '@open-northland/editor/check';
import type { ScopeDocuments } from '@open-northland/editor/model';
import { textUses } from '@open-northland/editor/texts';
import type { Folder, Rule, ScriptDocument, TextId } from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { etagOf, foldedRepeat, type RuleReading, ruleSummary } from '../script/index.js';
import { storedRules } from './batch.js';
import { HANDLERS } from './engine.js';
import type { Draft, Touch, TouchChange } from './handler.js';

/** The most written rules a result shows with their sentence; the rest are listed by id. An agent
 *  design value. */
export const MAX_SUMMARIES = 40;
/** The most ids one line of a result lists before it counts the rest. An agent design value. */
export const MAX_LISTED_IDS = 20;
/** The most check findings a result lists each way. An agent design value. */
export const MAX_DELTA_ROWS = 20;

/** What a committed batch answers with. */
export interface Outcome {
  readonly ports: AgentPorts;
  readonly reading: RuleReading;
  readonly scope: SubMapId | null;
  readonly opCount: number;
  readonly note: string;
  readonly names: ReadonlyMap<string, string>;
  /** The scope's documents the batch was made from. */
  readonly base: ScopeDocuments;
  readonly draft: Draft;
  /** Whether the batch changed a document and recorded an undo step. */
  readonly recorded: boolean;
  readonly before: readonly Finding[];
  readonly after: readonly Finding[];
}

const HEADER_FIELDS = ['label', 'active', 'visible', 'objective', 'skip', 'require'] as const;

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

function listed(ids: readonly string[]): string {
  const shown = ids.slice(0, MAX_LISTED_IDS).join(', ');
  const rest = ids.length - MAX_LISTED_IDS;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

/** How many lines of `after` are not in `before` and the other way, as multisets. */
function lineDelta(before: readonly object[], after: readonly object[]) {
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

/** `+1 condition, -2 actions; changed: label, repeat`: what a write did to `before`, as the agent reads
 *  rules, pacing folded. */
function ruleDelta(before: Rule, after: Rule): string {
  const was = foldedRepeat(before);
  const now = foldedRepeat(after);
  const parts: string[] = [];
  const lists = [
    ['condition', lineDelta(was.conditions, now.conditions)],
    ['action', lineDelta(before.actions, after.actions)],
  ] as const;
  for (const [noun, { added, removed }] of lists) {
    if (added > 0) parts.push(`+${counted(added, noun)}`);
    if (removed > 0) parts.push(`-${counted(removed, noun)}`);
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

/** Whether a finding is about an entity the batch touched: its subject, or the rule its fix opens. */
function aboutTouched(finding: Finding, scope: SubMapId | null, ids: ReadonlySet<string>): boolean {
  if (finding.subject.subMap !== scope) return false;
  const { thing } = finding.subject;
  if (thing.kind === 'id' && ids.has(thing.id)) return true;
  const to = finding.fix?.to;
  return to?.kind === 'rule' && ids.has(to.rule);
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

function deltaText(outcome: Outcome, ids: ReadonlySet<string>): string[] {
  const { ports, reading, scope } = outcome;
  const touched = (findings: readonly Finding[]) => findings.filter((each) => aboutTouched(each, scope, ids));
  const before = touched(outcome.before);
  const after = touched(outcome.after);
  const added = without(after, before);
  const gone = without(before, after);
  if (added.length === 0 && gone.length === 0) return ['checks on what was written: no change'];
  const row = (sign: string, finding: Finding): string => {
    const { thing } = finding.subject;
    const subject = thing.kind === 'id' ? ` ${reading.qualified(thing.id)}` : '';
    return `${sign} ${finding.check}${subject}: ${ports.words.text(finding.message)}`;
  };
  const rows = (sign: string, findings: readonly Finding[]) => {
    const shown = findings.slice(0, MAX_DELTA_ROWS).map((finding) => row(sign, finding));
    const rest = findings.length - shown.length;
    return rest > 0 ? [...shown, `${sign} and ${rest} more (get_problems)`] : shown;
  };
  return [
    `checks on what was written: ${added.length} new, ${gone.length} gone`,
    ...rows('+', added),
    ...rows('-', gone),
  ];
}

/** The answer of a committed batch: names, what each op wrote, read-back notes, the check delta and
 *  the undo step. */
export function resultText(outcome: Outcome): string {
  const { draft, reading, names } = outcome;
  const lines = [`Applied ${counted(outcome.opCount, 'op')}.`];
  if (names.size > 0) {
    lines.push(`names: ${[...names].map(([name, id]) => `${name}=${reading.qualified(id)}`).join(', ')}`);
  }
  const unchanged: string[] = [];
  const written: string[] = [];
  const more: string[] = [];
  const folders = new Map<string, Folder>(draft.script.folders.map((folder) => [folder.id, folder]));
  for (const touches of touchesById(draft.touched).values()) {
    const [first] = touches;
    if (first === undefined) continue;
    const summary = HANDLERS[first.type].summary;
    if (touches.every((touch) => touch.change === 'unchanged')) {
      unchanged.push(reading.qualified(first.id));
    } else if (first.type === 'folder') {
      written.push(folderText(folders.get(first.id), first.id, touches, reading));
    } else if (summary !== undefined) {
      written.push(summary(first.id, touches, draft, reading));
    } else if (written.length < MAX_SUMMARIES) {
      written.push(ruleText(first.id, touches, draft.script, reading));
    } else {
      more.push(reading.qualified(first.id));
    }
  }
  lines.push(...written);
  if (more.length > 0)
    lines.push(`${more.length} more rules written (read_script ids shows them): ${listed(more)}`);
  if (unchanged.length > 0) lines.push(`unchanged, etags stand: ${listed(unchanged)}`);
  lines.push(...draft.notes.map((note) => `note: ${note}`));
  const unused = textsLeftUnused(outcome.base, draft).map(reading.qualified);
  if (unused.length > 0) {
    lines.push(
      `note: nothing names ${listed(unused)} any more; delete them with {"op": "delete", "type": "text", "id": ...} unless you will name them again.`,
    );
  }
  const ids = new Set(draft.touched.map((touch) => touch.id));
  lines.push(...deltaText(outcome, ids));
  lines.push(
    outcome.recorded ? `undo step: ${outcome.note}` : 'Nothing changed, so no undo step was recorded.',
  );
  return lines.join('\n');
}
