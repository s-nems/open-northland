import { MAP_PLAYER_COLORS, type MapTextLanguage } from '@open-northland/data';
import type { MetaDocument, RuleId, ScriptDocument, TextId } from '@open-northland/data/map-format';
import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptIndex, SentenceNames } from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../game/map/strings.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../i18n/index.js';
import { teamSwatch } from '../../../../view/accessibility/team-colour.js';
import { seatInk } from '../../shell/seat-ink.js';
import type { ContentNames } from './content-names.js';

type SeatEntry = ScriptDocument['seats'][number];
type MapColour = SeatEntry['colour'];

/** A seat's chip in CSS colours: its lobby colour, and the ink its number reads in on it. */
export interface SeatChip {
  readonly fill: string;
  readonly ink: string;
}

/** The names a rule's sentence takes from the map, and a seat's chip. */
export interface MapNames extends SentenceNames {
  /** Undefined for a seat the roster lacks. */
  seatChip(seat: number): SeatChip | undefined;
}

const HEX_RADIX = 16;
const HEX_DIGITS = 6;
const cssColour = (colour: number): string => `#${colour.toString(HEX_RADIX).padStart(HEX_DIGITS, '0')}`;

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

/** A lobby colour as running text names it, in lower case: „czerwony”. */
function colourName(colour: MapColour): string {
  const name = messages().animation.playerColors[MAP_PLAYER_COLORS.indexOf(colour)] ?? colour;
  return name.toLocaleLowerCase(bcp47Tag());
}

/**
 * The names of the scope's things for its rules' sentences, in `language` or the language a reader of
 * it falls back to: a seat by its authored name or its lobby colour, a place, group, tribute or signal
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

  return {
    ...content,
    seatName(number) {
      const entry = seat(number);
      if (entry === undefined) return undefined;
      return (entry.name === undefined ? undefined : text(entry.name)) ?? colourName(entry.colour);
    },
    seatTribe: (number) => seat(number)?.tribe,
    seatChip(number) {
      const entry = seat(number);
      if (entry === undefined) return undefined;
      const fill = teamSwatch(MAP_PLAYER_COLORS.indexOf(entry.colour));
      return { fill: cssColour(fill), ink: cssColour(seatInk(fill)) };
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
      const found = meta().subMaps.find((subMap) => subMap.id === id);
      return found === undefined ? undefined : localizedMapText(found.title, language);
    },
    text,
  };
}

/** A seat as running text names it, „1 (czerwony)”, or as one the map lacks: „4 (nie ma na mapie)”. */
export function seatText(names: MapNames, words: EditorMessages['rules'], seat: number): string {
  const name = names.seatName(seat);
  return name === undefined
    ? formatMessage(words.addons.form.missingSeat, { seat })
    : formatMessage(words.vocabulary.values.seat, { number: seat, name });
}
