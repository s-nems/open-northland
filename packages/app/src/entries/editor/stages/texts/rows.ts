import type { Language } from '@open-northland/data';
import type { GroupId, PageId, RuleId, SubMapId } from '@open-northland/data/map-format';
import { type MapContent, type ScopeDocuments, scopeOf } from '@open-northland/editor/model';
import type { GoalOp, ResultOp } from '@open-northland/editor/rules';
import { isMissing, type MapTextEntry, type TextPlace, type TextUse } from '@open-northland/editor/texts';

/** What a row of „Teksty reguł” is to the player, a key under `texts.kinds` of the editor catalogue. */
export type TextKind =
  | 'goalText'
  | 'infoLine'
  | 'tribute'
  | 'characterName'
  | 'ruleText'
  | 'playerName'
  | 'shortName'
  | 'noticeTitle'
  | 'noticeDetail'
  | 'heroName'
  | 'pageTitle'
  | 'pageText'
  | 'mapName'
  | 'mapDescription'
  | 'subMapTitle'
  | 'subMapDescription'
  | 'modeName'
  | 'modeDetail'
  | 'unused';

/** The rule actions that show a text, by what the text is: the info lines are the script's
 *  on-screen lines; any other opcode's text is a rule's text. */
const LINE_KINDS: Readonly<Partial<Record<GoalOp | ResultOp, TextKind>>> = {
  InfoShowString: 'infoLine',
  InfoCountGoodsInArea: 'infoLine',
  InfoCountHousesInArea: 'infoLine',
  InfoCountHumenInArea: 'infoLine',
  InfoCountSoldiersInArea: 'infoLine',
  InfoCountAnimalsInArea: 'infoLine',
  CreateTribute: 'tribute',
  SetHumanName: 'characterName',
};

/** The texts the game shows in lines, so a line break belongs to them: descriptions and a briefing's
 *  body. Every other text is one line. */
const LINE_KINDS_HOLDING_BREAKS: ReadonlySet<TextKind> = new Set([
  'mapDescription',
  'subMapDescription',
  'modeDetail',
  'pageText',
]);

/** Whether a text of `kind` may hold line breaks. */
export function holdsLines(kind: TextKind): boolean {
  return LINE_KINDS_HOLDING_BREAKS.has(kind);
}

/** The add-ons whose forms name texts. */
export type AddonWithTexts = 'siege' | 'gearSchedule' | 'heroes';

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
  | { readonly kind: 'addon'; readonly addon: AddonWithTexts }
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
  readonly pages: ReadonlyMap<PageId, string>;
}

function scriptNames({ script, briefing }: ScopeDocuments): ScriptNames {
  const rules = new Map<RuleId, Named>();
  for (const folder of script.folders) {
    for (const rule of folder.rules) rules.set(rule.id, { number: rules.size + 1, label: rule.label });
  }
  const groups = new Map<GroupId, Named>(
    script.groups.map((group) => [group.id, { number: group.number, label: group.label }]),
  );
  return { rules, groups, pages: new Map(briefing.pages.map((page) => [page.id, page.label])) };
}

function useKind(use: TextUse): TextKind {
  switch (use.kind) {
    case 'goalText':
      return 'goalText';
    case 'line':
      return LINE_KINDS[use.op] ?? 'ruleText';
    case 'seatName':
      return 'playerName';
    case 'seatShortName':
      return 'shortName';
    case 'groupName':
      return 'characterName';
    case 'module': {
      const field = use.path.at(-1);
      return field === 'name' ? 'heroName' : field === 'detail' ? 'noticeDetail' : 'noticeTitle';
    }
    case 'page':
      return use.block === 'title' ? 'pageTitle' : use.block === 'speaker' ? 'characterName' : 'pageText';
  }
}

function useWhere(use: TextUse, names: ScriptNames): RowWhere {
  switch (use.kind) {
    case 'goalText':
    case 'line': {
      const rule = names.rules.get(use.rule);
      return { kind: 'rule', rule: use.rule, number: rule?.number ?? 0, label: rule?.label };
    }
    case 'seatName':
    case 'seatShortName':
      return { kind: 'player', seat: use.seat };
    case 'groupName': {
      const group = names.groups.get(use.group);
      return { kind: 'group', group: use.group, number: group?.number ?? 0, label: group?.label };
    }
    case 'module': {
      const addon = use.path[0];
      return { kind: 'addon', addon: addon === 'siege' || addon === 'gearSchedule' ? addon : 'heroes' };
    }
    case 'page':
      return { kind: 'page', label: names.pages.get(use.page) ?? use.page };
  }
}

const META_KINDS = {
  title: 'mapName',
  description: 'mapDescription',
  subMapTitle: 'subMapTitle',
  subMapDescription: 'subMapDescription',
  modeName: 'modeName',
  modeDetail: 'modeDetail',
} as const satisfies Readonly<Record<Exclude<TextPlace['kind'], 'record'>, TextKind>>;

/** The uses that make a text one of the rules and players: a rule's, a seat's name, a group's name,
 *  an add-on's. */
const RULE_USES: ReadonlySet<TextUse['kind']> = new Set([
  'goalText',
  'line',
  'seatName',
  'groupName',
  'module',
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
          : place.kind === 'modeName' || place.kind === 'modeDetail'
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
