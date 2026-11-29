import { decodeMissionGoal, decodeMissionResult, type MissionDecodeWarning } from '@open-northland/data';
import {
  GOAL_FIELDS,
  GoalLine,
  type LineField,
  MAX_LIST_ENTRIES,
  type Place,
  RESULT_FIELDS,
  ResultLine,
  type RuleId,
  type ScriptDocument,
  slotTakesGroup,
} from '@open-northland/data/map-format';
import {
  type EditedLine,
  liftEditedLine,
  type RawLineReason,
  type ScriptNames,
  type TokenCount,
} from '@open-northland/map-import';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import type { ListedLine } from './lines.js';
import { locate, ruleIds, withRule } from './rules.js';
import {
  addNumberedGroup,
  addPlace,
  addSignalAt,
  addTributeAt,
  type NewPlace,
  type NewThing,
  NUMBER_SPACE,
  placeSize,
} from './things.js';

/** A token written bare: no space, quote or backslash in it. Any other token is written quoted, as a
 *  JSON string, so a text reads back to exactly the tokens it shows. */
const BARE_TOKEN = /^[^\s"\\]+$/;
const SPACE = /\s/;
const QUOTE = '"';
const BACKSLASH = '\\';
/** The most tokens a raw line holds: as many as a list of the format takes. */
export const RAW_LINE_TOKENS_MAX = MAX_LIST_ENTRIES;
/** The field values that name a place, a group, a signal or a tribute, each joined by its lifted id. */
const JOINED_VALUES: ReadonlySet<LineField['value']> = new Set([
  'point',
  'area',
  'areaOrWholeMap',
  'square',
  'people',
  'peopleOrKeep',
  'vehicles',
  'buildings',
  'animals',
  'signal',
  'tribute',
]);
/** The run index a lifted line's rule id carries after its `r`. */
const LIFTED_RULE = /^r(\d+)$/;
const CHANGED = { conditions: 'changeCondition', actions: 'changeAction' } as const satisfies Record<
  ListedLine['list'],
  RuleStep
>;

/** A raw line's tokens as the author reads and edits them: separated by spaces, a token with a space,
 *  a quote or a backslash in it quoted. */
export function rawLineText(tokens: readonly string[]): string {
  return tokens.map((token) => (BARE_TOKEN.test(token) ? token : JSON.stringify(token))).join(' ');
}

/** Why a text holds no raw line: no token, a quote left open, or more tokens than a line holds. */
export type RawTextRefusal = 'empty' | 'openQuote' | 'tooLong';

/** The tokens `text` holds, as {@link rawLineText} writes them, or why it holds none. */
export function readRawLine(
  text: string,
): { readonly tokens: string[] } | { readonly refused: RawTextRefusal } {
  const tokens: string[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    if (SPACE.test(char)) {
      at += 1;
      continue;
    }
    if (char !== QUOTE) {
      let end = at;
      while (end < text.length && !SPACE.test(text.charAt(end))) end += 1;
      tokens.push(text.slice(at, end));
      at = end;
      continue;
    }
    let end = at + 1;
    while (end < text.length && text.charAt(end) !== QUOTE) end += text.charAt(end) === BACKSLASH ? 2 : 1;
    if (end >= text.length) return { refused: 'openQuote' };
    try {
      tokens.push(String(JSON.parse(text.slice(at, end + 1))));
    } catch {
      return { refused: 'openQuote' };
    }
    at = end + 1;
  }
  if (tokens.length === 0) return { refused: 'empty' };
  return tokens.length > RAW_LINE_TOKENS_MAX ? { refused: 'tooLong' } : { tokens };
}

/** Whether the game knows the opcode raw line `tokens` of `list` names, read as the game reads a line:
 *  it then reads the line's values as written; an opcode it does not know reads as a condition that
 *  holds, or an action that does nothing. */
export function rawLineKnown(list: ListedLine['list'], tokens: readonly string[]): boolean {
  let known = true;
  const warn = (warning: MissionDecodeWarning): void => {
    if (warning.reason === 'unknownOpcode') known = false;
  };
  const line = { key: list === 'conditions' ? 'goal' : 'result', values: [...tokens] };
  if (list === 'conditions') decodeMissionGoal(line, warn);
  else decodeMissionResult(line, warn);
  return known;
}

/** What a re-read raw line became: a typed line, or why it stays raw: a reason the lift gives, a text
 *  or page the map lacks, a list of the script with no room or id left, or no content names to read it
 *  with. */
export type RawLineOutcome = 'typed' | RawLineReason | 'noText' | 'noPage' | 'listFull' | 'noNames';

/** The ids of the texts and the briefing pages the map holds, which a typed line may name. */
export interface NamedTexts {
  readonly texts: ReadonlySet<string>;
  readonly pages: ReadonlySet<string>;
}

/** A place as a new place of the script takes it: its kind, node and size. */
function unnamed(place: Place): NewPlace {
  switch (place.kind) {
    case 'point':
      return { kind: 'point', hx: place.hx, hy: place.hy };
    case 'area':
      return { kind: 'area', hx: place.hx, hy: place.hy, range: place.range };
    case 'square':
      return { kind: 'square', hx: place.hx, hy: place.hy, half: place.half };
  }
}

/**
 * `script` with the things `lifted` names, and the id each lifted id stands for: a place of the script
 * of the same kind, node and size, else a new one; a group of the same number space and number, else a
 * new one; a signal or tribute of the same slot, else a new one. Why not, where the script holds the
 * number under a group of another kind, or a list has no room or id left.
 */
function joinedThings(
  script: ScriptDocument,
  lifted: EditedLine,
): { readonly ids: ReadonlyMap<string, string>; readonly script: ScriptDocument } | RawLineOutcome {
  const ids = new Map<string, string>();
  let next = script;
  const made = <Id extends string>(added: NewThing<Id>, lifted: string): boolean => {
    if (added.id === null) return false;
    next = added.script;
    ids.set(lifted, added.id);
    return true;
  };
  for (const place of lifted.places) {
    const same = next.places.find(
      (each) =>
        each.kind === place.kind &&
        each.hx === place.hx &&
        each.hy === place.hy &&
        placeSize(each) === placeSize(place),
    );
    if (same !== undefined) ids.set(place.id, same.id);
    else if (!made(addPlace(next, unnamed(place), undefined), place.id)) return 'listFull';
  }
  for (const group of lifted.groups) {
    const space = NUMBER_SPACE[group.kind];
    const same = next.groups.find((each) => each.number === group.number && space.includes(each.kind));
    if (same !== undefined && !slotTakesGroup(group.kind, same.kind)) return 'groupOfOtherKind';
    if (same !== undefined) ids.set(group.id, same.id);
    else if (!made(addNumberedGroup(next, group.kind, group.number, undefined), group.id)) return 'listFull';
  }
  for (const signal of lifted.signals) {
    const same = next.signals.find((each) => each.slot === signal.slot);
    if (same !== undefined) ids.set(signal.id, same.id);
    else if (!made(addSignalAt(next, signal.slot, undefined), signal.id)) return 'listFull';
  }
  for (const tribute of lifted.tributes) {
    const same = next.tributes.find((each) => each.slot === tribute.slot);
    if (same !== undefined) ids.set(tribute.id, same.id);
    else if (!made(addTributeAt(next, tribute.slot, undefined), tribute.id)) return 'listFull';
  }
  return { ids, script: next };
}

/** What a raw line re-read from tokens made: the line, the script with what it names, what became of
 *  it, and the count of tokens where its opcode reads another. */
export interface RetypedLine {
  readonly line: ListedLine;
  readonly script: ScriptDocument;
  readonly outcome: RawLineOutcome;
  readonly counted: TokenCount | null;
}

/**
 * The line `tokens` make in `list`, and the script with what it names: a line the editor reads as a
 * typed line of its own, the places, groups, signals and tributes it names joined to the script's own or
 * added, its rule named by run order, its text and page ones the map holds; else, and where `names` are
 * not there to read it with, the raw line of the tokens as the author wrote them and why.
 */
export function retypedLine(
  script: ScriptDocument,
  list: ListedLine['list'],
  tokens: readonly string[],
  names: ScriptNames | null,
  held: NamedTexts,
): RetypedLine {
  const raw = (outcome: RawLineOutcome): RetypedLine => ({
    line: { list, line: { op: 'raw', tokens: [...tokens] } },
    script,
    outcome,
    counted: null,
  });
  if (names === null) return raw('noNames');
  const rules = ruleIds(script);
  const buildingNumbers = new Set(
    script.groups.filter((group) => group.kind === 'buildings').map((group) => group.number),
  );
  const key = list === 'conditions' ? 'goal' : 'result';
  const lifted = liftEditedLine(names, key, tokens, { rules: rules.length, buildingNumbers });
  if (lifted.raw !== null) return raw(lifted.raw);
  const joined = joinedThings(script, lifted);
  if (typeof joined === 'string') return raw(joined);
  const table: Readonly<Record<string, readonly LineField[]>> =
    list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
  const typed: Record<string, unknown> = { ...lifted.line };
  for (const { name, value } of table[lifted.line.op] ?? []) {
    const named = typed[name];
    if (typeof named !== 'string') continue;
    if (JOINED_VALUES.has(value)) typed[name] = joined.ids.get(named) ?? named;
    else if (value === 'rule') {
      const index = LIFTED_RULE.exec(named)?.[1];
      const rule = index === undefined ? undefined : rules[Number(index)];
      if (rule === undefined) return raw('ruleOutOfScript');
      typed[name] = rule;
    } else if (value === 'text' && !held.texts.has(named)) return raw('noText');
    else if (value === 'page' && !held.pages.has(named)) return raw('noPage');
  }
  const counted = lifted.counted;
  if (list === 'conditions') {
    const parsed = GoalLine.safeParse(typed);
    if (!parsed.success) return raw('valueOutOfRange');
    return { line: { list, line: parsed.data }, script: joined.script, outcome: 'typed', counted };
  }
  const parsed = ResultLine.safeParse(typed);
  if (!parsed.success) return raw('valueOutOfRange');
  return { line: { list, line: parsed.data }, script: joined.script, outcome: 'typed', counted };
}

/** An edit of a raw line: what became of it, null where nothing changed, and the count of tokens where
 *  its opcode reads another. */
export type RawLineEdit = ScriptEdit & {
  readonly outcome: RawLineOutcome | null;
  readonly counted: TokenCount | null;
};

/**
 * Raw line `index` of `list` of rule `id` with `tokens`, as one undo step: a line the editor reads
 * becomes its typed line, and what it names joins the script ({@link retypedLine}). The script stays as
 * it is where the tokens are the ones the line has. Throws for a line at `index` that is not raw.
 */
export function setRawLine(
  script: ScriptDocument,
  id: RuleId,
  list: ListedLine['list'],
  index: number,
  tokens: readonly string[],
  names: ScriptNames | null,
  held: NamedTexts,
): RawLineEdit {
  const step = ruleStep(CHANGED[list]);
  const line = locate(script, id).rule[list][index];
  if (line?.op !== 'raw') throw new Error(`rules: line ${index} of ${list} of ${id} is not raw`);
  if (JSON.stringify(line.tokens) === JSON.stringify(tokens))
    return { base: script, script, step, parts: ['rules'], outcome: null, counted: null };
  const made = retypedLine(script, list, tokens, names, held);
  const listed = made.line;
  const next = withRule(made.script, id, (rule) =>
    listed.list === 'conditions'
      ? { ...rule, conditions: rule.conditions.map((each, at) => (at === index ? listed.line : each)) }
      : { ...rule, actions: rule.actions.map((each, at) => (at === index ? listed.line : each)) },
  );
  return { base: script, script: next, step, parts: ['rules'], outcome: made.outcome, counted: made.counted };
}
