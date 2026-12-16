import { refusalNaming, refusalText, type SeatNaming } from '@open-northland/content/map/refusal-text';
import { isLanguage, type MapsIndexPlayerSlot, type SubMapId } from '@open-northland/data';
import { type ProblemRow, subjectKey } from '@open-northland/editor/check';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import { isRefusalReason } from '@open-northland/map-format';
import { type EditorMessages, editorText } from '../../i18n/editor/index.js';
import { shownMapText } from '../shell/map-text.js';
import { seatColourName } from '../shell/seat-ink.js';

/** The parameters of a check's sentence that name a language, said as the Texts stage says it. */
const LANGUAGE_PARAMS = ['language', 'fallback'] as const;

/** A player of the main map (`subMap` null) or of a sub-map as the editor names it: by its script
 *  number, its typed name or else its colour. */
export function editorSeats(model: MapModel, subMap: SubMapId | null = null): SeatNaming {
  return {
    number: (seat) => seat,
    name: (seat) => {
      const scope = subMap === null ? model.main : model.subMaps.get(subMap);
      if (scope === undefined) return undefined;
      const { script, texts } = scope;
      const entry = script.seats.find((row) => row.seat === seat);
      if (entry === undefined) return undefined;
      const typed = entry.name === undefined ? '' : (texts.texts[entry.name]?.[model.meta.language] ?? '');
      return typed === '' ? seatColourName(entry.color) : shownMapText(typed);
    },
    // Inside its stages the editor counts players as the script does, before the name.
    editor: false,
  };
}

/** The scope a row is about, whose players its sentence names: its first finding's. */
export const rowScope = (row: ProblemRow): SubMapId | null => row.findings[0]?.subject.subMap ?? null;

/** A player of a map the library lists as the editor names it, from the listing's players: by its
 *  script number, its name or else its colour. */
export function listedEditorSeats(players: readonly MapsIndexPlayerSlot[]): SeatNaming {
  return { ...refusalNaming(players, false), number: (seat) => seat };
}

/**
 * The parameters of a check's catalogue text as its sentence reads them: a seat it names with the
 * seat's name (`seatName`), a language as the Texts stage says it („po angielsku”) and a rule line's
 * field by the noun its slot shows („gracz”).
 */
export function shownParams(
  words: EditorMessages,
  params: CatalogueText['params'],
  seats: Pick<SeatNaming, 'name'>,
): Record<string, string | number> {
  const shown: Record<string, string | number> = { ...params };
  if (typeof params.seat === 'number') shown.seatName = seats.name(params.seat) ?? '';
  for (const name of LANGUAGE_PARAMS) {
    const language = params[name];
    if (isLanguage(language)) shown[name] = words.texts.inLanguage[language];
  }
  if (typeof params.field === 'string') {
    const nouns: Readonly<Record<string, string | undefined>> = words.rules.opened.slots;
    shown.field = nouns[params.field] ?? params.field;
  }
  return shown;
}

/**
 * A row's sentence. A refusal says what the game says of it in its map list. An editor check's
 * sentence counts what its message counts, else the findings the row folds (`count`), and the things
 * they are about (`subjects`), where its catalogue text has plural forms; its other parameters read as
 * {@link shownParams} gives them.
 */
export function rowSentence(words: EditorMessages, row: ProblemRow, seats: SeatNaming): string {
  const { key, params } = row.message;
  if (isRefusalReason(key)) return refusalText({ refusals: [{ reason: key, params }], omitted: 0 }, seats);
  const subjects = new Set(row.findings.map((finding) => subjectKey(finding.subject))).size;
  const shown = {
    ...shownParams(words, params, seats),
    count: params.count ?? row.findings.length,
    subjects,
  };
  const text: CatalogueText = { key, params: shown };
  return editorText(words, text);
}
