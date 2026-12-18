import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapTextLanguage } from '@open-northland/data';
import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptIndex, SentenceNames } from '@open-northland/editor/rules';
import { isSharedCounter } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type Button,
  type Counter,
  idNumber,
  type MetaDocument,
  type Question,
  type RuleId,
  type ScriptDocument,
  type SharedCounter,
  type TextId,
} from '@open-northland/map-format';
import type { EditorMessages } from '../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import { type SeatCase, type SeatChip, seatChipOf, seatColourName, seatText } from '../shell/seat-ink.js';
import { musicLabel } from '../stages/texts/music.js';
import { subMapName } from '../sub-maps/name.js';
import type { ContentNames } from './content-names.js';

type SeatEntry = ScriptDocument['seats'][number];
type ListWords = EditorMessages['rules']['list'];

/** The names a rule's sentence takes from the map, a seat's chip and a seat in running text. */
export interface MapNames extends SentenceNames {
  /** Undefined for a seat the roster lacks. */
  seatChip(seat: number): SeatChip | undefined;
  /** „gracz 8 (czarny)”, or „gracz 4 (nie ma na mapie)” for a seat the roster lacks, in `grammar`
   *  (`seatText`). */
  seatText(seat: number, grammar?: SeatCase): string;
}

/** One lookup per list of the script, each row as `shown` gives it, made again only when that list is
 *  new. */
function keyed<Row, Key>(
  key: (row: Row) => Key,
  shown: (row: Row) => Row = (row) => row,
): (rows: readonly Row[]) => ReadonlyMap<Key, Row> {
  let held: readonly Row[] | undefined;
  let map: ReadonlyMap<Key, Row> = new Map();
  return (rows) => {
    if (rows !== held) {
      held = rows;
      map = new Map(rows.map((row) => [key(row), shown(row)]));
    }
    return map;
  };
}

/** `row` with its authored label shown safely. */
const withShownLabel = <Row extends { readonly label?: string | undefined }>(row: Row): Row =>
  row.label === undefined ? row : { ...row, label: shownMapText(row.label) };

/** An authored label as the stage shows it (`shownMapText`), undefined without one. */
export const shownLabel = (label: string | undefined): string | undefined =>
  label === undefined ? undefined : shownMapText(label);

/** A folder as the rules list names it: its label, or „Folder 3” by its place among the folders. */
export const folderName = (
  words: Pick<ListWords, 'folderName'>,
  label: string | undefined,
  at: number,
): string => shownLabel(label) ?? formatMessage(words.folderName, { number: at + 1 });

/** A rule by its number and label: „#12 „Atak””, or „#12” without a label. */
export const ruleName = (
  words: Pick<ListWords, 'number' | 'named'>,
  number: number,
  label: string | undefined,
): string =>
  label === undefined
    ? formatMessage(words.number, { number })
    : formatMessage(words.named, { number, label: shownMapText(label) });

/** The map-wide documents the names of a scope's things read: the map's facts, and the main script, whose
 *  shared counters every sub-map names. */
export interface MapOfNames {
  readonly meta: MetaDocument;
  readonly main: { readonly script: ScriptDocument };
}

/** The list of a script without counters, one array so two such lists are read once. */
const NO_ROWS: readonly never[] = [];

/**
 * The names of the scope's things for its rules' sentences, in `language` or the language a reader of
 * it falls back to: a seat by its authored name or its lobby colour, one the roster lacks said to be
 * missing, a place, group, tribute, signal or counter by its label, a button by its label or else its
 * caption, a question by its label or else its title with the words of its answers, a rule by its label and the number the author sees (`run + 1`), a page by its label, a sub-map by its title, a text by its words. Every
 * authored word is shown safely (`shownMapText`).
 */
export function mapNames(
  scope: ScopeDocuments,
  map: MapOfNames,
  index: ScriptIndex,
  content: ContentNames,
  language: MapTextLanguage,
  words: EditorMessages,
): MapNames {
  const seats = keyed((seat: SeatEntry) => seat.seat);
  const places = keyed((place: ScriptDocument['places'][number]) => place.id as string, withShownLabel);
  const groups = keyed((group: ScriptDocument['groups'][number]) => group.id as string, withShownLabel);
  const tributes = keyed(
    (tribute: ScriptDocument['tributes'][number]) => tribute.id as string,
    withShownLabel,
  );
  const signals = keyed((signal: ScriptDocument['signals'][number]) => signal.id as string, withShownLabel);
  const counters = keyed((counter: Counter) => counter.id as string, withShownLabel);
  const shared = keyed((counter: SharedCounter) => counter.id as string, withShownLabel);
  const buttons = keyed((button: Button) => button.id as string);
  const questions = keyed((question: Question) => question.id as string);
  const seat = (number: number) => seats(scope.script.seats).get(number);
  // A sentence asks only for the ids its lines hold, each of its slot's kind.
  const typedText = (id: string): string | undefined =>
    localizedMapText(scope.texts.texts[id as TextId], language);

  /** Seat `number`'s authored name, shown safely, undefined without one. */
  const authored = (entry: SeatEntry): string | undefined => {
    const typed = entry.name === undefined ? undefined : typedText(entry.name);
    return typed === undefined || typed === '' ? undefined : shownMapText(typed);
  };
  /** A recording or a film reads by its authored label, else by `unnamed`, its place among the map's
   *  files. */
  const fileName = (id: string, unnamed: string): string | undefined => {
    const assets = map.meta.assets;
    const at = assets.findIndex((asset) => asset.id === id);
    if (at < 0) return undefined;
    return shownLabel(assets[at]?.label) ?? formatMessage(unnamed, { number: at + 1 });
  };
  return {
    ...content,
    seatName(number) {
      const entry = seat(number);
      return entry === undefined ? words.shell.missingSeat : (authored(entry) ?? seatColourName(entry.color));
    },
    seatText(number, grammar) {
      const entry = seat(number);
      return seatText(words.shell, number, entry && { name: authored(entry), colour: entry.color }, grammar);
    },
    seatTribe: (number) => seat(number)?.tribe,
    seatChip(number) {
      const entry = seat(number);
      return entry === undefined ? undefined : seatChipOf(entry.color);
    },
    recording: (id) => fileName(id, words.texts.files.unnamed.recording),
    film: (id) => fileName(id, words.texts.files.unnamed.film),
    music: (piece) => musicLabel(piece, words.texts.map.musicPieces),
    place: (id) => places(scope.script.places).get(id),
    group: (id) => groups(scope.script.groups).get(id),
    rule(id) {
      const found = index.rule(id as RuleId);
      return found === undefined ? undefined : { label: shownLabel(found.rule.label), number: found.run + 1 };
    },
    tribute(id) {
      const found = tributes(scope.script.tributes).get(id);
      return found === undefined ? undefined : { label: found.label, number: idNumber(found.id) };
    },
    signal(id) {
      const found = signals(scope.script.signals).get(id);
      return found === undefined ? undefined : { label: found.label, number: idNumber(found.id) };
    },
    counter(id) {
      const found =
        counters(scope.script.counters ?? NO_ROWS).get(id) ??
        shared(map.main.script.sharedCounters ?? NO_ROWS).get(id);
      if (found === undefined) return undefined;
      const values = found.values?.map(({ value, label }) => ({ value, label: shownMapText(label) }));
      return { label: found.label, number: idNumber(found.id), shared: isSharedCounter(found.id), values };
    },
    button(id) {
      const found = buttons(scope.script.buttons ?? NO_ROWS).get(id);
      if (found === undefined) return undefined;
      const caption = typedText(found.text);
      const label = found.label ?? (caption === '' ? undefined : caption);
      return { label: shownLabel(label), number: idNumber(found.id) };
    },
    question(id) {
      const found = questions(scope.script.questions ?? NO_ROWS).get(id);
      if (found === undefined) return undefined;
      const title = typedText(found.title);
      const label = found.label ?? (title === '' ? undefined : title);
      const answers = found.answers.map(({ text }) => {
        const words = typedText(text);
        return words === undefined || words === '' ? undefined : shownMapText(words);
      });
      return { label: shownLabel(label), number: idNumber(found.id), answers };
    },
    page: (id) => shownLabel(scope.briefing.pages.find((page) => page.id === id)?.label),
    subMap: (id) => shownLabel(subMapName(map.meta, id, language, words.rules.slots.subMapApart)),
    text(id) {
      const typed = typedText(id);
      return typed === undefined ? undefined : shownMapText(typed, { lineBreaks: true });
    },
  };
}
