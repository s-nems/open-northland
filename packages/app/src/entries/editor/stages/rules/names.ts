import type { MapTextLanguage } from '@open-northland/data';
import type { MetaDocument, RuleId, ScriptDocument, TextId } from '@open-northland/data/map-format';
import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptIndex, SentenceNames } from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../game/map/strings.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type SeatCase, type SeatChip, seatChipOf, seatColourName, seatText } from '../../shell/seat-ink.js';
import type { ContentNames } from './content-names.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The names a rule's sentence takes from the map, a seat's chip and a seat in running text. */
export interface MapNames extends SentenceNames {
  /** Undefined for a seat the roster lacks. */
  seatChip(seat: number): SeatChip | undefined;
  /** „gracz 8 (czarny)”, or „gracz 4 (nie ma na mapie)” for a seat the roster lacks, in `grammar`
   *  (`seatText`). */
  seatText(seat: number, grammar?: SeatCase): string;
}

/** One lookup per list of the script, made again only when that list is new. */
function keyed<Row, Key>(key: (row: Row) => Key): (rows: readonly Row[]) => ReadonlyMap<Key, Row> {
  let held: readonly Row[] | undefined;
  let map: ReadonlyMap<Key, Row> = new Map();
  return (rows) => {
    if (rows !== held) {
      held = rows;
      map = new Map(rows.map((row) => [key(row), row]));
    }
    return map;
  };
}

/**
 * The names of the scope's things for its rules' sentences, in `language` or the language a reader of
 * it falls back to: a seat by its authored name or its lobby colour, one the roster lacks said to be
 * missing, a place, group, tribute or signal
 * by its label, a rule by its label and the number the author sees (`run + 1`), a page by its label,
 * a sub-map by its title, a text by its words. Every answer reads the documents in place at the
 * question.
 */
export function mapNames(
  scope: ScopeDocuments,
  meta: () => MetaDocument,
  index: ScriptIndex,
  content: ContentNames,
  language: MapTextLanguage,
  words: EditorMessages,
): MapNames {
  const seats = keyed((seat: SeatEntry) => seat.seat);
  const places = keyed((place: ScriptDocument['places'][number]) => place.id as string);
  const groups = keyed((group: ScriptDocument['groups'][number]) => group.id as string);
  const tributes = keyed((tribute: ScriptDocument['tributes'][number]) => tribute.id as string);
  const signals = keyed((signal: ScriptDocument['signals'][number]) => signal.id as string);
  const seat = (number: number) => seats(scope.script.seats).get(number);
  // A sentence asks only for the ids its lines hold, each of its slot's kind.
  const text = (id: string): string | undefined =>
    localizedMapText(scope.strings.texts[id as TextId], language);

  /** Seat `number`'s authored name, undefined without one. */
  const authored = (entry: SeatEntry): string | undefined =>
    entry.name === undefined ? undefined : text(entry.name);
  return {
    ...content,
    seatName(number) {
      const entry = seat(number);
      return entry === undefined
        ? words.shell.missingSeat
        : (authored(entry) ?? seatColourName(entry.colour));
    },
    seatText(number, grammar) {
      const entry = seat(number);
      return seatText(words.shell, number, entry && { name: authored(entry), colour: entry.colour }, grammar);
    },
    seatTribe: (number) => seat(number)?.tribe,
    seatChip(number) {
      const entry = seat(number);
      return entry === undefined ? undefined : seatChipOf(entry.colour);
    },
    place: (id) => places(scope.script.places).get(id),
    group: (id) => groups(scope.script.groups).get(id),
    rule(id) {
      const found = index.rule(id as RuleId);
      return found === undefined ? undefined : { label: found.rule.label, number: found.run + 1 };
    },
    tribute(id) {
      const found = tributes(scope.script.tributes).get(id);
      return found === undefined ? undefined : { label: found.label, number: found.slot };
    },
    signal(id) {
      const found = signals(scope.script.signals).get(id);
      return found === undefined ? undefined : { label: found.label, number: found.slot };
    },
    page: (id) => scope.briefing.pages.find((page) => page.id === id)?.label,
    subMap(id) {
      const all = meta().subMaps;
      const at = all.findIndex((subMap) => subMap.id === id);
      const found = all[at];
      const title = found === undefined ? undefined : localizedMapText(found.title, language);
      if (title === undefined) return undefined;
      // Two sub-maps of one title are told apart by their place in the map's list.
      const shared = all.some(
        (other) => other.id !== id && localizedMapText(other.title, language) === title,
      );
      return shared ? formatMessage(words.rules.slots.subMapApart, { title, number: at + 1 }) : title;
    },
    text,
  };
}
