import { isLanguage } from '@open-northland/data';
import { isRefusalReason } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { CatalogueText } from '@open-northland/editor/model';
import { refusalText, type SeatNaming } from '../../../content/map/refusal-text.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';

/** The parameters of a check's sentence that name a language, said as the Texts stage says it. */
const LANGUAGE_PARAMS = ['language', 'fallback'] as const;

/**
 * A row's sentence. A refusal says what the game says of it in its map list. An editor check's
 * sentence counts what its message counts, else the findings the row folds, where its catalogue text
 * has plural forms; a seat it names reads with the seat's name (`seatName`), a language as the Texts
 * stage says it („po angielsku”).
 */
export function rowSentence(words: EditorMessages, row: ProblemRow, seats: SeatNaming): string {
  const { key, params } = row.message;
  if (isRefusalReason(key)) return refusalText({ refusals: [{ reason: key, params }], omitted: 0 }, seats);
  const shown: Record<string, string | number> = { ...params, count: params.count ?? row.findings.length };
  if (typeof params.seat === 'number') shown.seatName = seats.name(params.seat) ?? '';
  for (const name of LANGUAGE_PARAMS) {
    const language = params[name];
    if (isLanguage(language)) shown[name] = words.texts.inLanguage[language];
  }
  const text: CatalogueText = { key, params: shown };
  return editorText(words, text);
}
