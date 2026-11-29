import { decodeMissionGoal, decodeMissionResult, type MissionDecodeWarning } from '@open-northland/data';
import {
  GOAL_FIELDS,
  GoalLine,
  type Group,
  type LineField,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  type Place,
  RESULT_FIELDS,
  ResultLine,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { type EditedLine, liftEditedLine, type ScriptNames } from '@open-northland/map-import';
import { freeId } from '../../model/index.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import type { ListedLine } from './lines.js';
import { locate, withRule } from './rules.js';
import { placeSize } from './things.js';

/** A token written bare: no space, quote or backslash in it. Any other token is written quoted, as a
 *  JSON string, so a text reads back to exactly the tokens it shows. */
const BARE_TOKEN = /^[^\s"\\]+$/;
const QUOTE = '"';
const BACKSLASH = '\\';
/** The prefix the ids of each kind of place take in a script. */
const PLACE_PREFIX = { point: 'p', area: 'a', square: 'sq' } as const satisfies Record<Place['kind'], string>;
/** The groups the game tells apart by number: buildings and animals share the object numbers. */
const NUMBER_SPACE = {
  people: 'people',
  vehicles: 'vehicles',
  buildings: 'objects',
  animals: 'objects',
} as const;
/** The field values that name a place, a group, a signal, a tribute or a rule. */
const PLACE_VALUES: ReadonlySet<LineField['value']> = new Set(['point', 'area', 'areaOrWholeMap', 'square']);
const GROUP_VALUES: ReadonlySet<LineField['value']> = new Set([
  'people',
  'peopleOrKeep',
  'vehicles',
  'buildings',
  'animals',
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

/** The tokens `text` holds, as {@link rawLineText} writes them; null for no token or a quote left open. */
export function rawLineTokens(text: string): string[] | null {
  const tokens: string[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text.charAt(at);
    if (/\s/.test(char)) {
      at += 1;
      continue;
    }
    if (char !== QUOTE) {
      let end = at;
      while (end < text.length && !/\s/.test(text.charAt(end))) end += 1;
      tokens.push(text.slice(at, end));
      at = end;
      continue;
    }
    let end = at + 1;
    while (end < text.length && text.charAt(end) !== QUOTE) end += text.charAt(end) === BACKSLASH ? 2 : 1;
    if (end >= text.length) return null;
    try {
      tokens.push(String(JSON.parse(text.slice(at, end + 1))));
    } catch {
      return null;
    }
    at = end + 1;
  }
  return tokens.length === 0 ? null : tokens;
}

/** Whether the game knows the opcode raw line `tokens` of `list` names: it then reads the line's values
 *  as written; an opcode it does not know reads as a condition that holds, or an action that does
 *  nothing. */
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

/** What the script's lines lift against: its rules in run order and the numbers its buildings hold. */
function liftScriptOf(script: ScriptDocument) {
  const rules = script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));
  const buildingNumbers = new Set(
    script.groups.filter((group) => group.kind === 'buildings').map((group) => group.number),
  );
  return { rules, buildingNumbers };
}

/** The thing of `script` the lifted thing stands for, made where the script lacks one: a place of its
 *  kind, node and size; a group of its number space and number; a signal or tribute of its slot. Null
 *  where the script holds that number under a group of another kind, or has no room or id left. */
function joinedThings(script: ScriptDocument, lifted: EditedLine, rules: readonly RuleId[]) {
  const ids = new Map<string, string>();
  const places = [...script.places];
  for (const place of lifted.places) {
    const same = places.find(
      (each) =>
        each.kind === place.kind &&
        each.hx === place.hx &&
        each.hy === place.hy &&
        placeSize(each) === placeSize(place),
    );
    const id =
      same?.id ??
      freeId(
        PLACE_PREFIX[place.kind],
        places.filter((each) => each.kind === place.kind).map((each) => each.id),
      );
    if (id === null || (same === undefined && places.length >= MAX_LONG_LIST_ENTRIES)) return null;
    if (same === undefined) places.push({ ...place, id } as Place);
    ids.set(place.id, id);
  }
  const groups = [...script.groups];
  for (const group of lifted.groups) {
    const space = NUMBER_SPACE[group.kind];
    const same = groups.find((each) => each.number === group.number && NUMBER_SPACE[each.kind] === space);
    if (
      same !== undefined &&
      same.kind !== group.kind &&
      !(group.kind === 'animals' && same.kind === 'buildings')
    )
      return null;
    const id =
      same?.id ??
      freeId(
        'g',
        groups.map((each) => each.id),
      );
    if (id === null || (same === undefined && groups.length >= MAX_LONG_LIST_ENTRIES)) return null;
    if (same === undefined) groups.push({ id, kind: group.kind, number: group.number } as Group);
    ids.set(group.id, id);
  }
  const slotted = <Row extends { readonly id: string; readonly slot: number }>(
    held: readonly Row[],
    named: readonly { readonly id: string; readonly slot: number }[],
    prefix: string,
  ): Row[] | null => {
    const rows = [...held];
    for (const { id: lifted, slot } of named) {
      const same = rows.find((each) => each.slot === slot);
      const id =
        same?.id ??
        freeId(
          prefix,
          rows.map((each) => each.id),
        );
      if (id === null || (same === undefined && rows.length >= MAX_LIST_ENTRIES)) return null;
      // A new row holds its id and slot alone, as a row the editor adds unnamed does.
      if (same === undefined) rows.push({ id, slot } as Row);
      ids.set(lifted, id);
    }
    return rows;
  };
  const signals = slotted(script.signals, lifted.signals, 'sg');
  const tributes = slotted(script.tributes, lifted.tributes, 'tr');
  if (signals === null || tributes === null) return null;
  const rule = (lifted: string): string | null => {
    const index = LIFTED_RULE.exec(lifted)?.[1];
    return index === undefined ? null : (rules[Number(index)] ?? null);
  };
  return { ids, rule, script: { ...script, places, groups, signals, tributes } };
}

/**
 * The line `tokens` make in `list`, and the script with what it names: a line the editor reads as a
 * typed line of its own, the places, groups, signals and tributes it names joined to the script's own or
 * added, its rule named by run order; else, and where `names` are not there to lift with, the raw line
 * of the tokens as the author wrote them.
 */
export function retypedLine(
  script: ScriptDocument,
  list: ListedLine['list'],
  tokens: readonly string[],
  names: ScriptNames | null,
): { readonly line: ListedLine; readonly script: ScriptDocument } {
  const raw = { list, line: { op: 'raw', tokens: [...tokens] } } as ListedLine;
  if (names === null) return { line: raw, script };
  const { rules, buildingNumbers } = liftScriptOf(script);
  const key = list === 'conditions' ? 'goal' : 'result';
  const lifted = liftEditedLine(names, key, tokens, { rules: rules.length, buildingNumbers });
  if (lifted.line.op === 'raw') return { line: raw, script };
  const joined = joinedThings(script, lifted, rules);
  if (joined === null) return { line: raw, script };
  const table: Readonly<Record<string, readonly LineField[]>> =
    list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
  const fields = table[lifted.line.op] ?? [];
  const typed: Record<string, unknown> = { ...lifted.line };
  for (const { name, value } of fields) {
    const held = typed[name];
    if (typeof held !== 'string') continue;
    if (PLACE_VALUES.has(value) || GROUP_VALUES.has(value) || value === 'signal' || value === 'tribute')
      typed[name] = joined.ids.get(held) ?? held;
    else if (value === 'rule') {
      const rule = joined.rule(held);
      if (rule === null) return { line: raw, script };
      typed[name] = rule;
    }
  }
  const parsed = (list === 'conditions' ? GoalLine : ResultLine).safeParse(typed);
  if (!parsed.success) return { line: raw, script };
  return { line: { list, line: parsed.data } as ListedLine, script: joined.script };
}

/**
 * Raw line `index` of `list` of rule `id` with the tokens `text` holds, as one undo step: a line the
 * editor reads becomes its typed line, and what it names joins the script ({@link retypedLine}). The
 * script stays as it is where the text holds the tokens the line has. Throws for a text of no token, or
 * a line at `index` that is not raw.
 */
export function setRawLine(
  script: ScriptDocument,
  id: RuleId,
  list: ListedLine['list'],
  index: number,
  text: string,
  names: ScriptNames | null,
): ScriptEdit {
  const tokens = rawLineTokens(text);
  if (tokens === null) throw new RangeError('rules: a raw line holds one token at least');
  const step = ruleStep(CHANGED[list]);
  const line = locate(script, id).rule[list][index];
  if (line?.op !== 'raw') throw new Error(`rules: line ${index} of ${list} of ${id} is not raw`);
  if (JSON.stringify(line.tokens) === JSON.stringify(tokens))
    return { base: script, script, step, parts: ['rules'] };
  const made = retypedLine(script, list, tokens, names);
  const next = withRule(made.script, id, (rule) => ({
    ...rule,
    [list]: rule[list].map((each, at) => (at === index ? made.line.line : each)),
  }));
  return { base: script, script: next, step, parts: ['rules'] };
}
