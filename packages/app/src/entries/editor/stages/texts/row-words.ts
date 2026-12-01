import type { Language } from '@open-northland/data';
import { MAX_TEXT_CHARS, type SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '@open-northland/editor/model';
import { isMissing, type MapTextEntry, type TextWords } from '@open-northland/editor/texts';
import { foldText } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { hasHiddenCharacters, shownMapText } from '../../shell/map-text.js';
import { OFFERED_DESCRIPTION_CHARS, OFFERED_NAME_CHARS } from './map-tab.js';
import { filteredRows, holdsLines, type RowWhere, type TableFilter, type TextRow } from './rows.js';
import type { StaleMarks } from './stale.js';
import type { CellView, RowView } from './table.js';

type TextsWords = EditorMessages['texts'];

/** What the words of the table read: the map, the session's choices and the catalogue. */
export interface RowContext {
  readonly map: MapContent;
  /** The main map or the sub-map the view shows, whose rules, groups, add-ons and players a row leads to. */
  readonly shown: SubMapId | null;
  readonly words: TextsWords;
  readonly names: Readonly<Record<Language, string>>;
  readonly required: Language;
  /** The second column's language. */
  readonly beside: Language | null;
  /** „Nieużywane” is on, which offers „Usuń”. */
  readonly unused: boolean;
  readonly stale: StaleMarks;
  readonly localeTag: string;
}

const counted = (
  forms: PluralForms,
  count: number,
  tag: string,
  params: Readonly<Record<string, string>> = {},
) => formatMessage(pluralForm(count, forms, tag), { ...params, count });

/** A text in `language`, else in the first language it holds. */
function wordsIn(words: TextWords, language: Language): string {
  return words[language] ?? Object.values(words)[0] ?? '';
}

/** What the „Gdzie” column says of a row: the rule, player, group, add-on, page or part of the map,
 *  after the sub-map's name for a sub-map's text. The map's own names are shown safely. */
export function whereText(row: TextRow, map: MapContent, words: TextsWords): string {
  return placeText(row.where, row.subMap, map, words);
}

/** One place of a text as the „Gdzie” column names it, after the sub-map's name for a sub-map's. */
export function placeText(
  place: RowWhere,
  subMap: SubMapId | null,
  map: MapContent,
  words: TextsWords,
): string {
  const where = words.where;
  const subMapTitle = (id: string): string => {
    const found = map.meta.subMaps.find((each) => each.id === id);
    return shownMapText(found === undefined ? id : wordsIn(found.title, map.meta.language));
  };
  const own = (() => {
    switch (place.kind) {
      case 'rule':
        return place.label === undefined
          ? formatMessage(where.ruleNumber, { number: place.number })
          : formatMessage(where.rule, { number: place.number, label: shownMapText(place.label) });
      case 'player':
        return formatMessage(where.player, { seat: place.seat });
      case 'group':
        return place.label === undefined
          ? formatMessage(where.groupNumber, { number: place.number })
          : formatMessage(where.group, { label: shownMapText(place.label) });
      case 'addon':
        return where.addons[place.addon];
      case 'page':
        return formatMessage(where.page, { label: shownMapText(place.label) });
      case 'map':
        return where.map;
      case 'subMap':
        return formatMessage(where.subMap, { title: subMapTitle(place.subMap) });
      case 'mode':
        return where.mode;
      case 'nowhere':
        return where.nowhere;
    }
  })();
  return subMap === null ? own : formatMessage(where.scoped, { subMap: subMapTitle(subMap), where: own });
}

/** The words a search finds a row by, folded as a query is: where it is used, with the rule's
 *  number, what kind of text it is, and its text in the required language and the second one. */
export function rowSearchText(
  row: TextRow,
  entry: MapTextEntry,
  required: Language,
  second: Language | null,
  map: MapContent,
  words: TextsWords,
): string {
  const parts = [
    whereText(row, map, words),
    words.kinds[row.kind],
    row.kind === 'infoLine' ? words.infoLineAlias : '',
    entry.words[required] ?? '',
    second === null ? '' : (entry.words[second] ?? ''),
  ];
  return foldText(parts.join('\n'));
}

/** The longest text the editor offers in a row's field: the format's own for a record of the texts
 *  document. */
function offeredLength(row: TextRow): number {
  switch (row.kind) {
    case 'mapName':
    case 'subMapTitle':
    case 'modeTitle':
      return OFFERED_NAME_CHARS;
    case 'mapDescription':
    case 'subMapDescription':
    case 'modeDescription':
      return OFFERED_DESCRIPTION_CHARS;
    default:
      return MAX_TEXT_CHARS;
  }
}

/** Whether „Gdzie” leads somewhere: a rule of any scope, a people group, an add-on or a player of the
 *  scope `shown`, a briefing page, or the map's name or description. */
export function rowLeads(row: TextRow, shown: SubMapId | null): boolean {
  const { kind } = row.where;
  return (
    kind === 'rule' ||
    ((kind === 'group' || kind === 'addon' || kind === 'player') && row.subMap === shown) ||
    kind === 'page' ||
    row.kind === 'mapName' ||
    row.kind === 'mapDescription'
  );
}

/** A row as the table shows it, its text `entry` as the map holds it now. */
export function rowView(row: TextRow, entry: MapTextEntry, context: RowContext): RowView {
  const { words, names, required, beside, stale } = context;
  const table = words.table;
  const where = whereText(row, context.map, words);
  const kindParts = [words.kinds[row.kind]];
  if (row.skipped) kindParts.push(table.skipped);
  if (row.others > 0) kindParts.push(counted(table.others, row.others, context.localeTag));
  const maxLength = offeredLength(row);
  const lineBreaks = holdsLines(row.kind);
  const cell = (language: Language, translation: boolean): CellView => ({
    language,
    value: entry.words[language] ?? '',
    editable: !row.unnamed,
    missing: translation && isMissing(entry, language, required),
    placeholder: translation ? table.untranslated : table.noText,
    tags: [
      ...(translation &&
      entry.words[language] !== undefined &&
      stale.isStale(row.key, language, entry.words[required])
        ? [{ text: table.toCheck, tip: formatMessage(table.toCheckTip, { language: names[required] }) }]
        : []),
      ...(hasHiddenCharacters(entry.words[language] ?? '', { lineBreaks })
        ? [{ text: table.hiddenCharacters, tip: table.hiddenCharactersTip }]
        : []),
    ],
    label: formatMessage(table.cellLabel, { where, kind: words.kinds[row.kind], language: names[language] }),
    maxLength,
    lineBreaks,
  });
  const others = row.places.slice(1).map((place) => placeText(place, row.subMap, context.map, words));
  return {
    where,
    places:
      others.length === 0
        ? ''
        : formatMessage(table.otherPlaces, { places: others.join(table.placesJoiner) }),
    link: rowLeads(row, context.shown) ? (row.where.kind === 'rule' ? table.openRule : table.openMap) : null,
    kind: kindParts.join(words.map.metaJoiner),
    cells: beside === null ? [cell(required, false)] : [cell(required, false), cell(beside, true)],
    drop: context.unused && row.unnamed,
  };
}

/** What the count line over the table says: the missing texts of the second language and how many
 *  stand outside the rules, the unused texts, or the texts of the rules and players and the matches. */
export function countText(
  rows: readonly TextRow[],
  listed: number,
  filter: TableFilter,
  searching: boolean,
  context: RowContext,
): string {
  const { words, names, required, beside, localeTag } = context;
  const table = words.table;
  if (filter === 'missing' && beside !== null) {
    const missing = filteredRows(rows, { kind: 'missing', language: beside, required });
    if (missing.length === 0) return formatMessage(table.allTranslated, { language: names[beside] });
    if (searching) return formatMessage(table.matching, { shown: listed, count: missing.length });
    const outside = missing.filter((row) => !row.ofRules).length;
    const count = counted(table.missing, missing.length, localeTag, { inLanguage: words.inLanguage[beside] });
    return `${count}${outside > 0 ? counted(table.outside, outside, localeTag) : table.missingEnd}`;
  }
  if (filter === 'unused') {
    return listed === 0 && !searching ? table.noUnused : counted(table.unusedCount, listed, localeTag);
  }
  const all = filteredRows(rows, { kind: 'rules' }).length;
  return searching
    ? formatMessage(table.matching, { shown: listed, count: all })
    : counted(table.count, all, localeTag);
}
