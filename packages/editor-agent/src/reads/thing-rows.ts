import { isLanguage, type Language, type Seat, textReadingOrder } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { BuildingHouse } from '@open-northland/editor/objects';
import { type AnyCounter, groupMembers, isSharedCounter, signalLines } from '@open-northland/editor/rules';
import { textUses } from '@open-northland/editor/texts';
import {
  type Asset,
  type Button,
  type ConvertedBlock,
  type Group,
  idNumber,
  type Page,
  type PageBlock,
  type PageView,
  type Person,
  type Place,
  type Question,
  type SharedCounter,
  type TextId,
  type Unit,
} from '@open-northland/map-format';
import { coversWholeMap, etagOf, mapFile, type RuleReading, WHOLE_MAP } from '../script/index.js';
import { oneLine, type ReadText, readText, writtenIn } from '../words/index.js';
import type { Node } from './args.js';
import { tributeRules, tributeText, tributeWords } from './tributes.js';
import { groupPageUsers, scriptUsers, textUsers, type User, usedByText } from './uses.js';

/** The kinds `find_things` lists, in its order, after the document shapes. */
export const FOUND_KINDS = [
  'point',
  'area',
  'square',
  'route',
  'group',
  'unit',
  'signal',
  'tribute',
  'counter',
  'button',
  'question',
  'text',
  'page',
  'file',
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
  /** A group's members' nodes or a route's nodes, which `within` reads them by. */
  readonly memberNodes?: readonly Node[];
  /** What `label_like` searches, lower case: labels, names and the words of texts naming the thing. */
  readonly words: string;
  /** Null for a unit, which no line names. */
  readonly users: readonly User[] | null;
  /** The rules of the scope read that play a file, which `uses_of` finds it by: no rule names it. */
  readonly playedBy?: readonly string[];
  readonly members: number;
  row(): string;
  /** The JSON a replace of it takes and its etag, for a page; null for other kinds. */
  json(): string | null;
  /** The row and what it leaves out, as rows a page may part between: a text, a page's content, every
   *  rule of a tribute, a group's members. */
  full(): FullThing;
  /** The words `text_like` searches, per language: a text's, a page's body; none for other kinds. */
  bodies(): readonly Body[];
}

/** Words of a thing in one language, the text holding them where that is not the thing itself, and
 *  the page block they are, whose exact words a match prints. */
export interface Body {
  readonly language: Language;
  readonly words: string;
  readonly text?: TextId;
  readonly block?: number;
}

const NO_BODIES = (): readonly Body[] => [];

/** A thing in full: its heading, and the rows under it, none where the heading says all. */
export interface FullThing {
  readonly head: string;
  readonly rows: readonly string[];
}

const alone = (head: string): FullThing => ({ head, rows: [] });

export interface ThingContext {
  /** The counters the main script shares with every scope. */
  readonly shared: readonly SharedCounter[];
  /** An id of the main map as a response prints it. */
  readonly mainId: (id: string) => string;
  readonly reading: RuleReading;
  /** The map's files, which a page's blocks name. */
  readonly assets: readonly Asset[];
  readonly scope: MapScopeModel;
  readonly main: Language;
  readonly languages: readonly Language[];
  /** The language a text or a page prints in, or every language. */
  readonly language: Language | 'all';
  /** The map's own texts by what they are (`title`), main language, which a text record may repeat. */
  readonly metaTexts: ReadonlyMap<string, string>;
  /** Whether a full read prints a page's block of each index; null for all. */
  readonly blocks: ((index: number) => boolean) | null;
}

/** The language a row reads texts in: the one asked, the main one for every language. */
const rowLanguage = (context: ThingContext): Language =>
  context.language === 'all' ? context.main : context.language;

/** `; also in eng, ger`: the languages `all` holds besides those printed, and how to read them. */
function alsoIn(printed: readonly Language[], all: readonly Language[]): string {
  const others = all.filter((language) => !printed.includes(language));
  return others.length === 0 ? '' : `; also in ${others.join(', ')} (pass language)`;
}

const nodeText = ({ hx, hy }: Node): string => `${hx},${hy}`;
/** `20,30 -> 24,30 -> 28,34`: the nodes a route leads through, in order. */
export const routeNodesText = (nodes: readonly Node[]): string => nodes.map(nodeText).join(' -> ');
const labelText = (label: string | undefined): string =>
  label === undefined ? '' : ` ${JSON.stringify(label)}`;

/** What a thing holds of the seats it stands for: perSeat, and a place's own nodes of some seats. */
interface SeatHeld {
  readonly id: string;
  readonly perSeat?: true | undefined;
  readonly seatNodes?: readonly (Node & { readonly seat: Seat })[] | undefined;
}

/** `, one for each seat, seat 1 at 41,23`: a thing each seat has one of, and the nodes a place of it
 *  stands on for some seats apart; nothing for a thing for all. */
export function perSeatText({ perSeat, seatNodes = [] }: SeatHeld): string {
  if (perSeat !== true) return '';
  return [', one for each seat', ...seatNodes.map((node) => `seat ${node.seat} at ${nodeText(node)}`)].join(
    ', ',
  );
}

/** Every language's words of text `id`, lower case, for `label_like`. */
const textWords = (scope: MapScopeModel, id: TextId | null | undefined): string =>
  id === null || id === undefined ? '' : Object.values(scope.texts.texts[id] ?? {}).join(' ');

/** `eng ` before words read in another language than the row's, which the answer names once. */
const otherLanguage = (read: ReadText, context: ThingContext): string =>
  read.language === rowLanguage(context) ? '' : `${read.language} `;

/** `named "Saladyn" (t104)`: a text in the main language, clipped, with its id. */
function namedText(context: ThingContext, id: TextId): string {
  const read = readText(context.scope.texts.texts[id], rowLanguage(context));
  const words =
    read === undefined
      ? '(no text)'
      : `${otherLanguage(read, context)}${JSON.stringify(oneLine(read.words, TEXT_ROW_CHARS))}`;
  return `named ${words} (${context.reading.qualified(id)})`;
}

/** `soldier sword_short`, `civilian child female`, `hero bjarni`: who a person is, as the document
 *  names him, a soldier's weapon after his profession. */
export function personWho({ profession, hero, stage, sex, equipment }: Person): string {
  return [profession, hero, stage, sex, equipment?.weapon].filter((part) => part !== undefined).join(' ');
}

/** `barracks of set viking stage 1`: the look a building stands as, its variant and a stage past the
 *  first named. */
export function buildingWho({ houseType, set, variant, stage }: BuildingHouse): string {
  const variantText = variant === undefined ? '' : ` variant ${variant}`;
  const stageText = stage === undefined ? '' : ` stage ${stage}`;
  return `${houseType} of set ${set}${variantText}${stageText}`;
}

export function unitWhat(unit: Unit): string {
  switch (unit.kind) {
    case 'person': {
      const people = unit.tribe === undefined ? '' : `${unit.tribe} `;
      return unit.noPeople === true ? 'no people' : `${people}${personWho(unit)}`;
    }
    case 'monster':
      return unit.species;
    case 'building':
      return buildingWho(unit);
    case 'animal':
      return unit.species;
    case 'vehicle':
      return unit.tribe === undefined ? unit.vehicleType : `${unit.tribe} ${unit.vehicleType}`;
    case 'signpost':
      return 'signpost';
  }
}

/** `at 20,30 range 4, following gp2`, `through 20,30 -> 24,30 (2 nodes)`: where a place stands. */
function placeWhere({ reading, scope }: ThingContext, place: Place): string {
  if (place.kind === 'route') return `through ${routeNodesText(place.nodes)} (${place.nodes.length} nodes)`;
  const whole = coversWholeMap(place, scope) ? ` (${WHOLE_MAP})` : '';
  const range = place.kind === 'point' ? '' : ` range ${place.range}${whole}`;
  const follows =
    place.kind === 'square' || place.follows === undefined
      ? ''
      : `, following ${reading.qualified(place.follows)}`;
  return `at ${nodeText(place)}${range}${follows}${perSeatText(place)}`;
}

export function places(context: ThingContext, list: readonly Place[]): Found[] {
  const { reading } = context;
  return list.map((place) => {
    const users = scriptUsers(reading.index, place.id);
    const row = () =>
      `${reading.qualified(place.id)} ${place.kind}${labelText(place.label)} ${placeWhere(context, place)}. ${usedByText(users, reading.qualified)}`;
    return {
      id: place.id,
      kind: place.kind,
      seats: null,
      ...(place.kind === 'route' ? { node: null, memberNodes: place.nodes } : { node: place }),
      words: (place.label ?? '').toLowerCase(),
      users,
      members: 0,
      row,
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

export function groups(context: ThingContext, list: readonly Group[]): Found[] {
  const { reading, scope } = context;
  const members = groupMembers(scope.script.units);
  const pageUsers = groupPageUsers(scope.briefing.pages);
  return list.map((group) => {
    const held = members.get(group.id) ?? [];
    const seats = [...new Set(held.map((unit) => unit.seat))];
    const users = [...scriptUsers(reading.index, group.id), ...(pageUsers.get(group.id) ?? [])];
    const of = seats.length === 0 ? '' : ` of seat ${seats.join(', ')}`;
    const count = `${held.length} ${held.length === 1 ? 'member' : 'members'}${of}`;
    const name = 'name' in group && group.name !== undefined ? group.name : undefined;
    const named = name === undefined ? '' : ` ${namedText(context, name)}`;
    const row = () =>
      `${reading.qualified(group.id)} ${group.kind} group${labelText(group.label)}${named}${perSeatText(group)}, ${count}. ${usedByText(users, reading.qualified)}`;
    return {
      id: group.id,
      kind: 'group',
      seats,
      node: null,
      memberNodes: held,
      words: `${group.label ?? ''} ${textWords(scope, name)}`.toLowerCase(),
      users,
      members: held.length,
      row,
      bodies: NO_BODIES,
      json: () => null,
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
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

export function signals({ reading, scope }: ThingContext): Found[] {
  return scope.script.signals.map((signal) => {
    const users = scriptUsers(reading.index, signal.id);
    const sent = [...signalLines(reading.index, signal.id).sentTo];
    const to = sent.length === 0 ? '' : `, sent to seat ${sent.join(', ')}`;
    const row = () =>
      `${reading.qualified(signal.id)} signal slot ${idNumber(signal.id)}${labelText(signal.label)}${to}. ${usedByText(users, reading.qualified)}`;
    return {
      id: signal.id,
      kind: 'signal',
      seats: null,
      node: null,
      words: (signal.label ?? '').toLowerCase(),
      users,
      members: 0,
      row,
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

export function tributes(context: ThingContext): Found[] {
  const { reading, scope } = context;
  return scope.script.tributes.map((tribute) => {
    const users = scriptUsers(reading.index, tribute.id);
    const head = `${reading.qualified(tribute.id)} tribute slot ${idNumber(tribute.id)}${labelText(tribute.label)}${perSeatText(tribute)}.`;
    const handled = tributeRules(reading.index, tribute.id);
    const others = users.filter((user) => user.kind !== 'rule' || !handled.has(user.id));
    const also = handled.size === 0 ? ' ' : ' Also ';
    const named =
      users.length === 0 || others.length > 0 ? `${also}${usedByText(others, reading.qualified)}` : '';
    return {
      id: tribute.id,
      kind: 'tribute',
      seats: null,
      node: null,
      words: `${tribute.label ?? ''} ${tributeWords(context, tribute.id)}`.toLowerCase(),
      users,
      members: 0,
      row: () => `${head} ${tributeText(context, tribute.id, false)}${named}`,
      full: () => alone(`${head} ${tributeText(context, tribute.id, true)}${named}`),
      json: () => null,
      bodies: NO_BODIES,
    };
  });
}

/** `shared counter "Gold" starting at 3, values 1 "sword", 2 "shield"`; `textId` prints the id of a text of
 *  its option, which the main map holds. */
export function counterText(counter: AnyCounter, textId: (id: TextId) => string = (text) => text): string {
  const { id, label, start, values = [], option } = counter;
  const named = values.map((each) => `${each.value} ${JSON.stringify(each.label)}`).join(', ');
  const kind = isSharedCounter(id) ? 'shared counter' : 'counter';
  const picked =
    option === undefined
      ? ''
      : `, picked before the game under ${textId(option.title)}: ${option.choices.map((each) => `${each.value} ${textId(each.title)}`).join(', ')}`;
  return `${kind}${labelText(label)} starting at ${start}${named === '' ? '' : `, values ${named}`}${picked}${perSeatText(counter)}`;
}

/** `button "Help" text t3, hint t4, icon horn, pinned, once, cooldown 30 s, cost 40 wood + 5 sword`. */
export function buttonText(row: Button): string {
  const parts = [
    `text ${row.text}`,
    ...(row.hint === undefined ? [] : [`hint ${row.hint}`]),
    `icon ${row.icon}`,
    ...(row.pinned === true ? ['pinned'] : []),
    ...(row.once === true ? ['once'] : []),
    ...(row.cooldownSeconds === undefined ? [] : [`cooldown ${row.cooldownSeconds} s`]),
    ...(row.shownAtStart === true ? ['shown at start'] : []),
    ...(row.cost === undefined
      ? []
      : [`cost ${row.cost.map(({ good, amount }) => `${amount} ${good}`).join(' + ')}`]),
  ];
  return `button${labelText(row.label)} ${parts.join(', ')}`;
}

/** Each button with its caption's words, which `label_like` finds it by too, and what names it. */
export function buttons(context: ThingContext): Found[] {
  const { reading, scope } = context;
  return (scope.script.buttons ?? []).map((button) => {
    const users = scriptUsers(reading.index, button.id);
    const row = () =>
      `${reading.qualified(button.id)} ${buttonText(button)}, ${namedText(context, button.text)}. ${usedByText(users, reading.qualified)}`;
    return {
      id: button.id,
      kind: 'button',
      seats: null,
      node: null,
      words: `${button.label ?? ''} ${textWords(scope, button.text)}`.toLowerCase(),
      users,
      members: 0,
      row,
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

/** `question "Druid" title t3, text t4, answers t5 sword, t6, t7 bow, computer picks 2`. */
export function questionText(row: Question): string {
  const answers = row.answers.map(({ text, icon }) => (icon === undefined ? text : `${text} ${icon}`));
  const parts = [
    `title ${row.title}`,
    ...(row.text === undefined ? [] : [`text ${row.text}`]),
    ...(row.picture === undefined ? [] : [`picture ${row.picture}`]),
    `answers ${answers.join(', ')}`,
    ...(row.computerAnswer === undefined ? [] : [`computer picks ${row.computerAnswer}`]),
  ];
  return `question${labelText(row.label)} ${parts.join(', ')}`;
}

/** Each question with its title's and answers' words, which `label_like` finds it by too, and what names
 *  it. */
export function questions(context: ThingContext): Found[] {
  const { reading, scope } = context;
  return (scope.script.questions ?? []).map((question) => {
    const users = scriptUsers(reading.index, question.id);
    const row = () =>
      `${reading.qualified(question.id)} ${questionText(question)}, ${namedText(context, question.title)}. ${usedByText(users, reading.qualified)}`;
    const texts = [question.title, ...question.answers.map((answer) => answer.text)];
    return {
      id: question.id,
      kind: 'question',
      seats: null,
      node: null,
      words: `${question.label ?? ''} ${texts.map((text) => textWords(scope, text)).join(' ')}`.toLowerCase(),
      users,
      members: 0,
      row,
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

export function counters({ reading, scope, shared, mainId }: ThingContext): Found[] {
  return [...(scope.script.counters ?? []), ...shared].map((counter) => {
    const users = scriptUsers(reading.index, counter.id);
    const row = () =>
      `${reading.qualified(counter.id)} ${counterText(counter, mainId)}. ${usedByText(users, reading.qualified)}`;
    return {
      id: counter.id,
      kind: 'counter',
      seats: null,
      node: null,
      words: (counter.label ?? '').toLowerCase(),
      users,
      members: 0,
      row,
      bodies: NO_BODIES,
      full: () => alone(row()),
      json: () => null,
    };
  });
}

/** What the map's own field `text` repeats the words of in the main language, such as `the map's
 *  title`: a converted map keeps its title and description as text records beside its own fields. */
function repeatedField(context: ThingContext, text: Readonly<Record<string, string | undefined>>) {
  const words = text[context.main]?.trim();
  if (words === undefined || words === '') return undefined;
  return [...context.metaTexts].find(([, field]) => field === words)?.[0];
}

export function texts(context: ThingContext): Found[] {
  const { reading, scope, languages } = context;
  const uses = textUses(scope);
  const language = rowLanguage(context);
  return Object.entries(scope.texts.texts).map(([id, text]) => {
    const users = textUsers(uses.get(id as TextId) ?? []);
    const written = writtenIn(text);
    const missing = languages.filter((each) => !written.includes(each));
    const read = readText(text, language);
    const lacks = missing.length === 0 ? '' : `, missing ${missing.join(', ')}`;
    const field = users.length === 0 ? repeatedField(context, text) : undefined;
    const repeats =
      field === undefined
        ? ''
        : ` (its words repeat ${field}, which the map holds in its own field and never reads from here)`;
    const used = `${usedByText(users, reading.qualified)}${repeats}`;
    return {
      id,
      kind: 'text',
      seats: null,
      node: null,
      words: Object.values(text).join(' ').toLowerCase(),
      users,
      members: 0,
      row: () => {
        const words = read === undefined ? '' : JSON.stringify(oneLine(read.words, TEXT_ROW_CHARS));
        const quoted =
          read === undefined ? 'empty' : read.language === language ? words : `${read.language} ${words}`;
        return `${reading.qualified(id)} text ${quoted}${lacks}. ${used}`;
      },
      full: () => {
        const printed = context.language === 'all' || read === undefined ? written : [read.language];
        return {
          head: `${reading.qualified(id)} text${lacks}${alsoIn(printed, written)}. ${used}`,
          rows: printed.map((each) => `${INDENT}${each}: ${JSON.stringify(text[each])}`),
        };
      },
      bodies: () => written.map((each) => ({ language: each, words: text[each] ?? '' })),
      json: () => null,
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

/** The text ids an editor page block shows. */
function blockTexts(block: PageBlock): readonly TextId[] {
  switch (block.kind) {
    case 'title':
    case 'body':
    case 'signature':
      return [block.text];
    case 'speech':
      return [block.speaker, block.text];
    case 'picture':
    case 'film':
    case 'voice':
    case 'blank':
    case 'view':
      return [];
  }
}

/** A block of an editor page, its texts in the language asked, or in every language. */
function blockText(block: PageBlock, context: ThingContext): string {
  const { reading } = context;
  const words = (id: TextId): string => {
    const text = context.scope.texts.texts[id];
    if (context.language === 'all' && text !== undefined) {
      const each = writtenIn(text).map((language) => `${language} ${JSON.stringify(text[language])}`);
      return `${reading.qualified(id)} ${each.length === 0 ? '(no text)' : each.join(' | ')}`;
    }
    const read = readText(text, rowLanguage(context));
    const shown =
      read === undefined ? '(no text)' : `${otherLanguage(read, context)}${JSON.stringify(read.words)}`;
    return `${reading.qualified(id)} ${shown}`;
  };
  switch (block.kind) {
    case 'title':
    case 'body':
    case 'signature':
      return `${block.kind} ${words(block.text)}`;
    case 'speech':
      return `speech by ${words(block.speaker)}: ${words(block.text)}`;
    case 'picture':
    case 'film':
      return `${block.kind} ${fileText(context.assets, block.asset)}`;
    case 'voice':
      return `voice in ${Object.keys(block.assets).join(', ')}`;
    case 'blank':
      return `${block.lines} blank line${block.lines === 1 ? '' : 's'}`;
    case 'view':
      return `view of ${viewText(block.shows, reading)}`;
  }
}

/** `"Intro" (<id>)`, or `no. 3 (<id>)` for a file without a label, by its place among the map's files;
 *  the id alone for one the map lacks. */
function fileText(assets: readonly Asset[], id: string): string {
  const found = mapFile(assets, id);
  if (found === undefined) return id;
  const { label } = found.asset;
  return `${label === undefined ? `no. ${found.number}` : JSON.stringify(label)} (${id})`;
}

function convertedText(block: ConvertedBlock, { reading, assets }: ThingContext): string {
  switch (block.kind) {
    case 'paragraph':
      return `${block.style} ${JSON.stringify(block.words)}`;
    case 'blank':
      return `${block.lines} blank line${block.lines === 1 ? '' : 's'}`;
    case 'picture':
      return `picture ${fileText(assets, block.asset)}`;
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

/** The languages `page` is written in: a converted page's own, an editor page's texts'. */
function pageLanguages(page: Page, scope: MapScopeModel): readonly Language[] {
  if (!('layout' in page)) return Object.keys(page.converted).filter(isLanguage);
  const texts = page.layout.flatMap(blockTexts).map((id) => scope.texts.texts[id] ?? {});
  return [...new Set(texts.flatMap(writtenIn))];
}

/** The languages of `page` a full read prints: every one, or the one asked as a reader of it finds. */
function printedLanguages(page: Page, context: ThingContext): readonly Language[] {
  const written = pageLanguages(page, context.scope);
  if (context.language === 'all' || 'layout' in page) return written;
  const found = textReadingOrder(context.language).find((language) => written.includes(language));
  return found === undefined ? [] : [found];
}

/** The content of `page`, top down: an editor page's blocks, a row each, with their texts in the
 *  language asked; a converted page's blocks in the one language printed, a row each, which the head
 *  names, or with every language a row per language. */
function pageContent(page: Page, context: ThingContext): readonly string[] {
  const shown = (index: number) => context.blocks === null || context.blocks(index);
  if ('layout' in page)
    return page.layout.flatMap((block, index) =>
      shown(index) ? [`${INDENT}[${index}] ${blockText(block, context)}`] : [],
    );
  const printed = printedLanguages(page, context);
  const blocksOf = (language: Language) =>
    (page.converted[language] ?? []).flatMap((block, index) =>
      shown(index) ? [`[${index}] ${convertedText(block, context)}`] : [],
    );
  const [only] = printed;
  if (printed.length === 1 && only !== undefined) return blocksOf(only).map((block) => `${INDENT}${block}`);
  return printed.map((language) =>
    [`${INDENT}${language}:`, ...blocksOf(language).map((block) => `${INDENT}${INDENT}${block}`)].join('\n'),
  );
}

/** What `text_like` searches in `page`, block by block: a converted page's paragraphs per language, an
 *  editor page's texts per language with their ids. */
function pageBodies(page: Page, scope: MapScopeModel): readonly Body[] {
  if ('layout' in page)
    return page.layout.flatMap((block, index) =>
      blockTexts(block).flatMap((id) => {
        const text = scope.texts.texts[id] ?? {};
        return writtenIn(text).map((language) => ({
          language,
          words: text[language] ?? '',
          text: id,
          block: index,
        }));
      }),
    );
  return Object.keys(page.converted)
    .filter(isLanguage)
    .flatMap((language) =>
      (page.converted[language] ?? []).flatMap((block, index) =>
        block.kind === 'paragraph' ? [{ language, words: block.words, block: index }] : [],
      ),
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

/** What a converted page's full row says of its form: its blocks change whole, by a replace with
 *  `converted`, but for the words of one paragraph, which a patch writes by its index. */
const CONVERTED_FULL =
  "converted page: replace-only, but a patch writes one paragraph's words by its [index]";

export function pages(context: ThingContext): Found[] {
  const { reading, scope } = context;
  return scope.briefing.pages.map((page) => {
    const users = scriptUsers(reading.index, page.id);
    const form = 'layout' in page ? 'editor page' : 'converted page';
    const headed = (also: string, shown = form) =>
      `${reading.qualified(page.id)} page ${JSON.stringify(page.label)} (${shown})${also}. ${usedByText(users, reading.qualified)}`;
    const row = () => headed('');
    return {
      id: page.id,
      kind: 'page',
      seats: null,
      node: null,
      words: `${page.label} ${pageTitles(page, scope)}`.toLowerCase(),
      users,
      members: 0,
      row,
      full: () => {
        const printed = printedLanguages(page, context);
        const languages = 'layout' in page && context.language !== 'all' ? [rowLanguage(context)] : printed;
        const [only] = printed;
        const shownIn =
          !('layout' in page) && printed.length === 1 && only !== undefined ? ` in ${only}` : '';
        return {
          head: headed(
            `${shownIn}${alsoIn(languages, pageLanguages(page, scope))}`,
            'layout' in page ? form : CONVERTED_FULL,
          ),
          rows: pageContent(page, context),
        };
      },
      bodies: () => pageBodies(page, scope),
      json: () => {
        const { id: _id, ...value } = page;
        return `${INDENT}etag ${etagOf(page)}\n${INDENT}json ${JSON.stringify(value)}`;
      },
    };
  });
}
