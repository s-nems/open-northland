import type { Language, SubMapId } from '@open-northland/data';
import { type MapContent, type ScopeDocuments, scopeOf } from '@open-northland/editor/model';
import { type ActionKind, type ConditionKind, listedCounters } from '@open-northland/editor/rules';
import { isMissing, type MapTextEntry, type TextPlace, type TextUse } from '@open-northland/editor/texts';
import {
  type ButtonId,
  type CounterRef,
  type GroupId,
  idNumber,
  type PageId,
  type QuestionId,
  type RuleId,
} from '@open-northland/map-format';

/** What a row of „Teksty reguł” is to the player, a key under `texts.kinds` of the editor catalogue. */
export type TextKind =
  | 'objective'
  | 'infoLine'
  | 'tribute'
  | 'characterName'
  | 'option'
  | 'buttonText'
  | 'buttonHint'
  | 'questionTitle'
  | 'questionText'
  | 'questionAnswer'
  | 'ruleText'
  | 'playerName'
  | 'shortName'
  | 'pageTitle'
  | 'pageText'
  | 'mapName'
  | 'mapDescription'
  | 'subMapTitle'
  | 'subMapDescription'
  | 'modeTitle'
  | 'modeDescription'
  | 'unused';

/** The rule actions that show a text, by what the text is: the info lines are the script's
 *  on-screen lines; any other kind's text is a rule's text. */
const LINE_KINDS: Readonly<Partial<Record<ConditionKind | ActionKind, TextKind>>> = {
  showInfoText: 'infoLine',
  showInfoGoodsAmountInArea: 'infoLine',
  showInfoBuildingCountInArea: 'infoLine',
  showInfoPersonCountInArea: 'infoLine',
  showInfoSoldierCountInArea: 'infoLine',
  showInfoAnimalCountInArea: 'infoLine',
  openTribute: 'tribute',
  namePerson: 'characterName',
};

/** The texts the game shows in lines, so a line break belongs to them: descriptions, a briefing's
 *  body and a question's longer text. Every other text is one line. */
const LINE_KINDS_HOLDING_BREAKS: ReadonlySet<TextKind> = new Set([
  'mapDescription',
  'subMapDescription',
  'modeDescription',
  'pageText',
  'questionText',
]);

/** Whether a text of `kind` may hold line breaks. */
export function holdsLines(kind: TextKind): boolean {
  return LINE_KINDS_HOLDING_BREAKS.has(kind);
}

/** Where a row's text is used, as the „Gdzie” column names it. */
export type RowWhere =
  | {
      readonly kind: 'rule';
      readonly rule: RuleId;
      readonly number: number;
      readonly label: string | undefined;
    }
  | { readonly kind: 'player'; readonly seat: number }
  | {
      readonly kind: 'group';
      readonly group: GroupId;
      readonly number: number;
      readonly label: string | undefined;
    }
  | { readonly kind: 'counter'; readonly number: number; readonly label: string | undefined }
  | { readonly kind: 'button'; readonly number: number; readonly label: string | undefined }
  | { readonly kind: 'question'; readonly number: number; readonly label: string | undefined }
  | { readonly kind: 'page'; readonly label: string }
  | { readonly kind: 'map' }
  | { readonly kind: 'subMap'; readonly subMap: SubMapId }
  | { readonly kind: 'mode' }
  | { readonly kind: 'nowhere' };

/** One row of „Teksty reguł”: a text of the map with where it is used and what it is. */
export interface TextRow {
  /** The text's place as one word, stable while the map keeps the text. */
  readonly key: string;
  readonly entry: MapTextEntry;
  /** The scope of a record of a sub-map; null for the main map and the meta document. */
  readonly subMap: SubMapId | null;
  readonly where: RowWhere;
  /** Every place that uses the text, `where` first, each once. */
  readonly places: readonly RowWhere[];
  readonly kind: TextKind;
  /** How many places beside `where` use the same text. */
  readonly others: number;
  /** Shown only in rules „Pomiń w grze”. */
  readonly skipped: boolean;
  /** Nothing names it, so it may go. */
  readonly unnamed: boolean;
  /** A text of the rules and players, which „Teksty reguł” lists without a filter. */
  readonly ofRules: boolean;
}

export function placeKey(place: TextPlace): string {
  switch (place.kind) {
    case 'record':
      return `${place.subMap ?? ''}/${place.text}`;
    case 'subMapTitle':
      return `title/${place.subMap}`;
    case 'subMapDescription':
      return `description/${place.subMap}`;
    default:
      return place.kind;
  }
}

/** The run number and label of each rule, and the number and label of each group, of one script. */
interface Named {
  readonly number: number;
  readonly label: string | undefined;
}
interface ScriptNames {
  readonly rules: ReadonlyMap<RuleId, Named>;
  readonly groups: ReadonlyMap<GroupId, Named>;
  readonly counters: ReadonlyMap<CounterRef, Named>;
  readonly pages: ReadonlyMap<PageId, string>;
  readonly buttons: ReadonlyMap<ButtonId, Named>;
  readonly questions: ReadonlyMap<QuestionId, Named>;
}

function scriptNames({ script, briefing }: ScopeDocuments): ScriptNames {
  const rules = new Map<RuleId, Named>();
  for (const folder of script.folders) {
    for (const rule of folder.rules) rules.set(rule.id, { number: rules.size + 1, label: rule.label });
  }
  const groups = new Map<GroupId, Named>(
    script.groups.map((group) => [group.id, { number: idNumber(group.id), label: group.label }]),
  );
  const counters = new Map<CounterRef, Named>(
    listedCounters(script).map(({ id, label }) => [id, { number: idNumber(id), label }]),
  );
  const buttons = new Map<ButtonId, Named>(
    (script.buttons ?? []).map(({ id, label }) => [id, { number: idNumber(id), label }]),
  );
  const questions = new Map<QuestionId, Named>(
    (script.questions ?? []).map(({ id, label }) => [id, { number: idNumber(id), label }]),
  );
  const pages = new Map(briefing.pages.map((page) => [page.id, page.label]));
  return { rules, groups, counters, pages, buttons, questions };
}

/** What a text of a question is, by the field that names it. */
const QUESTION_KINDS = {
  title: 'questionTitle',
  text: 'questionText',
  answer: 'questionAnswer',
} as const satisfies Readonly<Record<Extract<TextUse, { readonly kind: 'question' }>['field'], TextKind>>;

function useKind(use: TextUse): TextKind {
  switch (use.kind) {
    case 'objective':
      return 'objective';
    case 'line':
      return LINE_KINDS[use.lineKind] ?? 'ruleText';
    case 'seatName':
      return 'playerName';
    case 'seatShortName':
      return 'shortName';
    case 'groupName':
      return 'characterName';
    case 'option':
      return 'option';
    case 'button':
      return use.field === 'text' ? 'buttonText' : 'buttonHint';
    case 'question':
      return QUESTION_KINDS[use.field];
    case 'page':
      return use.block === 'title' ? 'pageTitle' : use.block === 'speaker' ? 'characterName' : 'pageText';
  }
}

function useWhere(use: TextUse, names: ScriptNames): RowWhere {
  switch (use.kind) {
    case 'objective':
    case 'line': {
      const rule = names.rules.get(use.rule);
      return { kind: 'rule', rule: use.rule, number: rule?.number ?? 0, label: rule?.label };
    }
    case 'seatName':
    case 'seatShortName':
      return { kind: 'player', seat: use.seat };
    case 'groupName': {
      const group = names.groups.get(use.group);
      return { kind: 'group', group: use.group, number: idNumber(use.group), label: group?.label };
    }
    case 'option':
      return {
        kind: 'counter',
        number: idNumber(use.counter),
        label: names.counters.get(use.counter)?.label,
      };
    case 'button':
      return { kind: 'button', number: idNumber(use.button), label: names.buttons.get(use.button)?.label };
    case 'question':
      return {
        kind: 'question',
        number: idNumber(use.question),
        label: names.questions.get(use.question)?.label,
      };
    case 'page':
      return { kind: 'page', label: names.pages.get(use.page) ?? use.page };
  }
}

const META_KINDS = {
  title: 'mapName',
  description: 'mapDescription',
  subMapTitle: 'subMapTitle',
  subMapDescription: 'subMapDescription',
  modeTitle: 'modeTitle',
  modeDescription: 'modeDescription',
} as const satisfies Readonly<Record<Exclude<TextPlace['kind'], 'record'>, TextKind>>;

/** The uses that make a text one of the rules and players: a rule's, a seat's name, a group's name,
 *  an option's title, a button's caption or hover text, a question's texts. */
const RULE_USES: ReadonlySet<TextUse['kind']> = new Set([
  'objective',
  'line',
  'seatName',
  'groupName',
  'option',
  'button',
  'question',
]);

/**
 * The row of each text of `map`, made once per entry object: an entry keeps its object while its
 * text, uses and place stay, and a new script or briefing makes every entry of its scope anew, so a
 * row's names stay those its scope holds.
 */
export function createRowMaker(map: MapContent): (entry: MapTextEntry) => TextRow {
  const rows = new WeakMap<MapTextEntry, TextRow>();
  const names = new WeakMap<
    ScopeDocuments['script'],
    { readonly briefing: unknown; readonly names: ScriptNames }
  >();
  const namesOf = (subMap: SubMapId | null): ScriptNames => {
    const scope = scopeOf(map, subMap);
    const known = names.get(scope.script);
    if (known?.briefing === scope.briefing) return known.names;
    const made = scriptNames(scope);
    names.set(scope.script, { briefing: scope.briefing, names: made });
    return made;
  };
  const make = (entry: MapTextEntry): TextRow => {
    const { place, uses } = entry;
    const key = placeKey(place);
    if (place.kind !== 'record') {
      const where: RowWhere =
        'subMap' in place
          ? { kind: 'subMap', subMap: place.subMap }
          : place.kind === 'modeTitle' || place.kind === 'modeDescription'
            ? { kind: 'mode' }
            : { kind: 'map' };
      const base = { key, entry, subMap: null, others: 0, skipped: false, unnamed: false, ofRules: false };
      return { ...base, where, places: [where], kind: META_KINDS[place.kind] };
    }
    const first = uses[0];
    const skipped = uses.length > 0 && uses.every((use) => 'skipped' in use && use.skipped);
    const names = namesOf(place.subMap);
    const places = new Map<string, RowWhere>();
    for (const use of uses) {
      const where = useWhere(use, names);
      places.set(JSON.stringify(where), where);
    }
    const where: RowWhere = first === undefined ? { kind: 'nowhere' } : useWhere(first, names);
    return {
      key,
      entry,
      subMap: place.subMap,
      where,
      places: places.size === 0 ? [where] : [...places.values()],
      kind: first === undefined ? 'unused' : useKind(first),
      others: Math.max(0, places.size - 1),
      skipped,
      unnamed: first === undefined,
      ofRules: uses.some((use) => RULE_USES.has(use.kind)),
    };
  };
  return (entry) => {
    const known = rows.get(entry);
    if (known !== undefined) return known;
    const row = make(entry);
    rows.set(entry, row);
    return row;
  };
}

/** What „Teksty reguł” lists: every text of the rules and players, or one filter's texts. */
export type TableFilter = 'rules' | 'missing' | 'unused';

/** Which rows „Teksty reguł” lists: the texts of the rules and players, the missing texts of one
 *  language, or the texts the game will not show. */
export type RowFilter =
  | { readonly kind: 'rules' }
  | { readonly kind: 'missing'; readonly language: Language; readonly required: Language }
  | { readonly kind: 'unused' };

export function filteredRows(rows: readonly TextRow[], filter: RowFilter): TextRow[] {
  switch (filter.kind) {
    case 'rules':
      return rows.filter((row) => row.ofRules);
    case 'missing':
      return rows.filter((row) => isMissing(row.entry, filter.language, filter.required));
    case 'unused':
      return rows.filter((row) => row.entry.place.kind === 'record' && !row.entry.shown);
  }
}
