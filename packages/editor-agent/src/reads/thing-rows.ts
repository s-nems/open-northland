import type { Language, Seat } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { groupMembers, type ScriptIndex, signalLines, tributeLines } from '@open-northland/editor/rules';
import { textUses } from '@open-northland/editor/texts';
import type {
  ConvertedBlock,
  Group,
  Page,
  PageBlock,
  PageView,
  Place,
  RuleId,
  TextId,
  TributeId,
  Unit,
} from '@open-northland/map-format';
import type { RuleReading } from '../script/index.js';
import { oneLine, readText, writtenIn } from '../words/index.js';
import type { Node } from './args.js';
import { MAX_NAMED_USERS, scriptUsers, textUsers, type User, usedByText } from './uses.js';

/** The kinds `find_things` lists, in its order, after the document shapes. */
export const FOUND_KINDS = [
  'point',
  'area',
  'square',
  'group',
  'unit',
  'signal',
  'tribute',
  'text',
  'page',
] as const;
export type FoundKind = (typeof FOUND_KINDS)[number];

/** The characters of a text a row quotes. An agent design value: `ids` with detail "full" prints it
 *  whole. */
export const TEXT_ROW_CHARS = 120;
const INDENT = '  ';

/** One thing as the filters read it, its rows made only once printed. */
export interface Found {
  readonly id: string;
  readonly kind: FoundKind;
  readonly seats: readonly (Seat | 'wild')[] | null;
  readonly node: Node | null;
  /** What `label_like` searches, lower case: labels, names and the words of texts naming the thing. */
  readonly words: string;
  /** Null for a unit, which no line names. */
  readonly users: readonly User[] | null;
  readonly members: number;
  row(): string;
  /** The row and what it leaves out, as rows a page may part between: a text in every language, a
   *  page's content, every rule of a tribute, a group's members. */
  full(): FullThing;
}

/** A thing in full: its heading, and the rows under it, none where the heading says all. */
export interface FullThing {
  readonly head: string;
  readonly rows: readonly string[];
}

const alone = (head: string): FullThing => ({ head, rows: [] });

export interface ThingContext {
  readonly reading: RuleReading;
  readonly scope: MapScopeModel;
  readonly main: Language;
  readonly languages: readonly Language[];
}

const nodeText = ({ hx, hy }: Node): string => `${hx},${hy}`;
const labelText = (label: string | undefined): string =>
  label === undefined ? '' : ` ${JSON.stringify(label)}`;

/** Every language's words of text `id`, lower case, for `label_like`. */
const textWords = (scope: MapScopeModel, id: TextId | null | undefined): string =>
  id === null || id === undefined ? '' : Object.values(scope.texts.texts[id] ?? {}).join(' ');

/** `named "Saladyn" (t104)`: a text in the main language, clipped, with its id. */
function namedText(context: ThingContext, id: TextId): string {
  const read = readText(context.scope.texts.texts[id], context.main);
  const words = read === undefined ? '(no text)' : JSON.stringify(oneLine(read.words, TEXT_ROW_CHARS));
  return `named ${words} (${context.reading.qualified(id)})`;
}

/** `r3, r4 and 2 more`, or every id where `full`. */
function idsText(ids: readonly string[], reading: RuleReading, full: boolean): string {
  const named = full ? ids : ids.slice(0, MAX_NAMED_USERS);
  const rest = ids.length - named.length;
  return `${named.map(reading.qualified).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

export function unitWhat(unit: Unit): string {
  switch (unit.kind) {
    case 'person':
      return unit.noPeople === true ? 'no people' : `${unit.tribe} ${unit.job}`;
    case 'building':
      return `${unit.house} level ${unit.level}`;
    case 'animal':
      return unit.species;
    case 'vehicle':
      return `${unit.tribe} ${unit.vehicleType}`;
    case 'signpost':
      return 'signpost';
  }
}

export function places(context: ThingContext, list: readonly Place[]): Found[] {
  const { reading } = context;
  return list.map((place) => {
    const users = scriptUsers(reading.index, place.id);
    const range = place.kind === 'point' ? '' : ` range ${place.range}`;
    const row = () =>
      `${reading.qualified(place.id)} ${place.kind}${labelText(place.label)} at ${nodeText(place)}${range}. ${usedByText(users, reading.qualified)}`;
    return {
      id: place.id,
      kind: place.kind,
      seats: null,
      node: place,
      words: (place.label ?? '').toLowerCase(),
      users,
      members: 0,
      row,
      full: () => alone(row()),
    };
  });
}

export function groups(context: ThingContext, list: readonly Group[]): Found[] {
  const { reading, scope } = context;
  const members = groupMembers(scope.script.units);
  return list.map((group) => {
    const held = members.get(group.id) ?? [];
    const seats = [...new Set(held.map((unit) => unit.seat))];
    const users = scriptUsers(reading.index, group.id);
    const of = seats.length === 0 ? '' : ` of seat ${seats.join(', ')}`;
    const count = `${held.length} ${held.length === 1 ? 'member' : 'members'}${of}`;
    const name = 'name' in group && group.name !== undefined ? group.name : undefined;
    const named = name === undefined ? '' : ` ${namedText(context, name)}`;
    const row = () =>
      `${reading.qualified(group.id)} ${group.kind} group no. ${group.number}${labelText(group.label)}${named}, ${count}. ${usedByText(users, reading.qualified)}`;
    return {
      id: group.id,
      kind: 'group',
      seats,
      node: null,
      words: `${group.label ?? ''} ${textWords(scope, name)}`.toLowerCase(),
      users,
      members: held.length,
      row,
      full: () => ({
        head: row(),
        rows:
          held.length === 0
            ? []
            : [`${INDENT}members: ${held.map((unit) => reading.qualified(unit.id)).join(', ')}`],
      }),
    };
  });
}

export function units({ reading }: ThingContext, list: readonly Unit[]): Found[] {
  return list.map((unit) => {
    const what = unitWhat(unit);
    const group =
      'group' in unit && unit.group !== undefined ? `, group ${reading.qualified(unit.group)}` : '';
    const seat = unit.seat === 'wild' ? 'wild' : `seat ${unit.seat}`;
    const row = () =>
      `${reading.qualified(unit.id)} ${unit.kind}${labelText(unit.label)} ${seat} ${what} at ${nodeText(unit)}${group}`;
    return {
      id: unit.id,
      kind: 'unit',
      seats: [unit.seat],
      node: unit,
      words: `${unit.label ?? ''} ${what}`.toLowerCase(),
      users: null,
      members: 0,
      row,
      full: () => alone(row()),
    };
  });
}

export function signals({ reading, scope }: ThingContext): Found[] {
  return scope.script.signals.map((signal) => {
    const users = scriptUsers(reading.index, signal.id);
    const sent = [...signalLines(reading.index, signal.id).sentTo];
    const to = sent.length === 0 ? '' : `, sent to seat ${sent.join(', ')}`;
    const row = () =>
      `${reading.qualified(signal.id)} signal slot ${signal.slot}${labelText(signal.label)}${to}. ${usedByText(users, reading.qualified)}`;
    return {
      id: signal.id,
      kind: 'signal',
      seats: null,
      node: null,
      words: (signal.label ?? '').toLowerCase(),
      users,
      members: 0,
      row,
      full: () => alone(row()),
    };
  });
}

type TributeRole = 'opens' | 'goods' | 'paid' | 'withdraws';
const TRIBUTE_ROLES: readonly TributeRole[] = ['opens', 'goods', 'paid', 'withdraws'];

/** The rules of the lines of `role`, each once, in run order. */
function rulesOf(lines: ReturnType<typeof tributeLines>, role: TributeRole): RuleId[] {
  return [...new Set((lines.get(role) ?? []).map((line) => line.rule))];
}

/**
 * What tribute `id` asks and who handles it: per rule that adds goods to it, the goods that rule's
 * lines add, as rules open it again at other prices; the rules waiting for its payment; the rules
 * opening and withdrawing it. Every rule where `full`, else the first few of each.
 */
function tributeText(index: ScriptIndex, id: TributeId, reading: RuleReading, full: boolean): string {
  const lines = tributeLines(index, id);
  const goods = new Map<RuleId, string[]>();
  for (const line of lines.get('goods') ?? []) {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    if (action?.kind !== 'addTributeGoods') continue;
    const asked = action.good === null || action.amount === null ? '…' : `${action.amount} ${action.good}`;
    goods.set(line.rule, [...(goods.get(line.rule) ?? []), asked]);
  }
  const askers = [...goods];
  const shown = full ? askers : askers.slice(0, MAX_NAMED_USERS);
  const rest = askers.length - shown.length;
  const asks =
    askers.length === 0
      ? 'Asks no goods yet.'
      : `Goods by rule: ${shown.map(([rule, asked]) => `${reading.qualified(rule)} ${asked.join(', ')}`).join('; ')}${rest > 0 ? ` and ${rest} more rules` : ''}.`;
  const parts = [asks];
  const paid = rulesOf(lines, 'paid');
  if (paid.length > 0) parts.push(`Waiting for its payment: ${idsText(paid, reading, full)}.`);
  const opens = rulesOf(lines, 'opens');
  if (opens.length > 0) parts.push(`Opened by ${idsText(opens, reading, full)}.`);
  const withdraws = rulesOf(lines, 'withdraws');
  if (withdraws.length > 0) parts.push(`Withdrawn by ${idsText(withdraws, reading, full)}.`);
  return parts.join(' ');
}

/** The texts of the lines that open tribute `id`: what the diplomacy window shows it as. */
function tributeTexts(index: ScriptIndex, id: TributeId): (TextId | null)[] {
  return (tributeLines(index, id).get('opens') ?? []).map((line) => {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    return action?.kind === 'openTribute' ? action.text : null;
  });
}

export function tributes({ reading, scope }: ThingContext): Found[] {
  return scope.script.tributes.map((tribute) => {
    const users = scriptUsers(reading.index, tribute.id);
    const head = `${reading.qualified(tribute.id)} tribute slot ${tribute.slot}${labelText(tribute.label)}.`;
    const lines = tributeLines(reading.index, tribute.id);
    const handled = new Set<string>(TRIBUTE_ROLES.flatMap((role) => rulesOf(lines, role)));
    const others = users.filter((user) => user.kind !== 'rule' || !handled.has(user.id));
    const also = handled.size === 0 ? ' ' : ' Also ';
    const named =
      users.length === 0 || others.length > 0 ? `${also}${usedByText(others, reading.qualified)}` : '';
    const texts = tributeTexts(reading.index, tribute.id).map((text) => textWords(scope, text));
    return {
      id: tribute.id,
      kind: 'tribute',
      seats: null,
      node: null,
      words: [tribute.label ?? '', ...texts].join(' ').toLowerCase(),
      users,
      members: 0,
      row: () => `${head} ${tributeText(reading.index, tribute.id, reading, false)}${named}`,
      full: () => alone(`${head} ${tributeText(reading.index, tribute.id, reading, true)}${named}`),
    };
  });
}

export function texts(context: ThingContext): Found[] {
  const { reading, scope, main, languages } = context;
  const uses = textUses(scope);
  return Object.entries(scope.texts.texts).map(([id, text]) => {
    const users = textUsers(uses.get(id as TextId) ?? []);
    const written = writtenIn(text);
    const missing = languages.filter((language) => !written.includes(language));
    const read = readText(text, main);
    const lacks = missing.length === 0 ? '' : `; missing ${missing.join(', ')}`;
    const used = usedByText(users, reading.qualified);
    return {
      id,
      kind: 'text',
      seats: null,
      node: null,
      words: Object.values(text).join(' ').toLowerCase(),
      users,
      members: 0,
      row: () => {
        const quoted =
          read === undefined
            ? 'empty'
            : `${read.language} ${JSON.stringify(oneLine(read.words, TEXT_ROW_CHARS))}`;
        return `${reading.qualified(id)} text ${quoted}${lacks}. ${used}`;
      },
      full: () => ({
        head: `${reading.qualified(id)} text${lacks === '' ? '' : ` ${lacks.slice(2)}`}. ${used}`,
        rows: written.map((language) => `${INDENT}${language}: ${JSON.stringify(text[language])}`),
      }),
    };
  });
}

function viewText(view: PageView | { readonly kind: 'empty' }, reading: RuleReading): string {
  switch (view.kind) {
    case 'node':
      return `the map round node ${view.hx},${view.hy}`;
    case 'person':
      return `the first person of group ${reading.qualified(view.group)}`;
    case 'portrait':
      return `a portrait of the first person of group ${reading.qualified(view.group)}`;
    case 'empty':
      return 'nothing';
  }
}

/** A block of an editor page, its texts in the main language. */
function blockText(block: PageBlock, context: ThingContext): string {
  const { reading } = context;
  const words = (id: TextId): string => {
    const read = readText(context.scope.texts.texts[id], context.main);
    return `${reading.qualified(id)} ${read === undefined ? '(no text)' : JSON.stringify(read.words)}`;
  };
  switch (block.kind) {
    case 'title':
    case 'body':
    case 'signature':
      return `${block.kind} ${words(block.text)}`;
    case 'speech':
      return `speech by ${words(block.speaker)}: ${words(block.text)}`;
    case 'picture':
      return `picture ${block.asset}`;
    case 'voice':
      return `voice in ${Object.keys(block.assets).join(', ')}`;
    case 'blank':
      return `${block.lines} blank lines`;
    case 'view':
      return `view of ${viewText(block.shows, reading)}`;
  }
}

function convertedText(block: ConvertedBlock, reading: RuleReading): string {
  switch (block.kind) {
    case 'paragraph':
      return `${block.style} ${JSON.stringify(block.words)}`;
    case 'blank':
      return `${block.lines} blank lines`;
    case 'picture':
      return `picture ${block.asset}`;
    case 'voice':
      return block.asset === undefined ? 'voice the map lacks' : `voice ${block.asset}`;
    case 'lookAt':
      return `the view moves to node ${block.hx},${block.hy}`;
    case 'lookAtGroup':
      return `the view moves to group ${reading.qualified(block.group)}`;
    case 'views':
      return `views of ${block.views.map((view) => viewText(view, reading)).join('; ')}`;
  }
}

/** The whole content of `page`, top down: an editor page's blocks, one row each, with their texts in
 *  the main language; a converted page's blocks in each language it is written in, a row per
 *  language. */
function pageContent(page: Page, context: ThingContext): readonly string[] {
  if ('layout' in page) return page.layout.map((block) => `${INDENT}${blockText(block, context)}`);
  return Object.entries(page.converted).map(([language, blocks]) =>
    [
      `${INDENT}${language}:`,
      ...(blocks ?? []).map((block) => `${INDENT}${INDENT}${convertedText(block, context.reading)}`),
    ].join('\n'),
  );
}

/** The words of a page's titles in every language, for `label_like`. */
function pageTitles(page: Page, scope: MapScopeModel): string {
  if ('layout' in page)
    return page.layout.map((block) => (block.kind === 'title' ? textWords(scope, block.text) : '')).join(' ');
  return Object.values(page.converted)
    .flatMap((blocks) => blocks ?? [])
    .map((block) => (block.kind === 'paragraph' && block.style === 'title' ? block.words : ''))
    .join(' ');
}

export function pages(context: ThingContext): Found[] {
  const { reading, scope } = context;
  return scope.briefing.pages.map((page) => {
    const users = scriptUsers(reading.index, page.id);
    const form = 'layout' in page ? 'editor page' : 'converted page';
    const row = () =>
      `${reading.qualified(page.id)} page ${JSON.stringify(page.label)} (${form}). ${usedByText(users, reading.qualified)}`;
    return {
      id: page.id,
      kind: 'page',
      seats: null,
      node: null,
      words: `${page.label} ${pageTitles(page, scope)}`.toLowerCase(),
      users,
      members: 0,
      row,
      full: () => ({ head: row(), rows: pageContent(page, context) }),
    };
  });
}
