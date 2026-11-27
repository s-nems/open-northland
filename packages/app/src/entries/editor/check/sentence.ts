import { isLanguage, type MapsIndexPlayerSlot } from '@open-northland/data';
import { isRefusalReason } from '@open-northland/data/map-format';
import { type ProblemRow, subjectKey } from '@open-northland/editor/check';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import { refusalNaming, refusalText, type SeatNaming } from '../../../content/map/refusal-text.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { shownMapText } from '../shell/map-text.js';
import { seatColourName } from '../shell/seat-ink.js';

/** The parameters of a check's sentence that name a language, said as the Texts stage says it. */
const LANGUAGE_PARAMS = ['language', 'fallback'] as const;

/** A player as the editor names it: by its script number, its typed name or else its colour. */
export function editorSeats(model: MapModel): SeatNaming {
  return {
    number: (seat) => seat,
    name: (seat) => {
      const { script, strings } = model.main;
      const entry = script.seats.find((row) => row.seat === seat);
      if (entry === undefined) return undefined;
      const typed = entry.name === undefined ? '' : (strings.texts[entry.name]?.[model.meta.language] ?? '');
      return typed === '' ? seatColourName(entry.colour) : shownMapText(typed);
    },
    // Inside its stages the editor counts players as the script does, before the name.
    editor: false,
  };
}

/** A player of a map the library lists as the editor names it, from the listing's players: by its
 *  script number, its name or else its colour. */
export function listedEditorSeats(players: readonly MapsIndexPlayerSlot[]): SeatNaming {
  return { ...refusalNaming(players, false), number: (seat) => seat };
}

/**
 * A row's sentence. A refusal says what the game says of it in its map list. An editor check's
 * sentence counts what its message counts, else the findings the row folds (`count`), and the things
 * they are about (`subjects`), where its catalogue text has plural forms; a seat it names reads with
 * the seat's name (`seatName`), a language as the Texts stage says it („po angielsku”) and a rule
 * line's field by the noun its slot shows („gracz”).
 */
export function rowSentence(words: EditorMessages, row: ProblemRow, seats: SeatNaming): string {
  const { key, params } = row.message;
  if (isRefusalReason(key)) return refusalText({ refusals: [{ reason: key, params }], omitted: 0 }, seats);
  const subjects = new Set(row.findings.map((finding) => subjectKey(finding.subject))).size;
  const shown: Record<string, string | number> = {
    ...params,
    count: params.count ?? row.findings.length,
    subjects,
  };
  if (typeof params.seat === 'number') shown.seatName = seats.name(params.seat) ?? '';
  for (const name of LANGUAGE_PARAMS) {
    const language = params[name];
    if (isLanguage(language)) shown[name] = words.texts.inLanguage[language];
  }
  if (typeof params.field === 'string') {
    const nouns: Readonly<Record<string, string | undefined>> = words.rules.opened.slots;
    shown.field = nouns[params.field] ?? params.field;
  }
  const text: CatalogueText = { key, params: shown };
  return editorText(words, text);
}
