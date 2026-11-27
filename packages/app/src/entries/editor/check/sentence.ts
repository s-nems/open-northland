import { isRefusalReason } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { MapModel } from '@open-northland/editor/model';
import { refusalText, type SeatNaming } from '../../../content/map/refusal-text.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';

/**
 * A row's sentence. A refusal says what the game says of it in its map list; an editor check's
 * sentence counts the findings the row folds where its catalogue text has plural forms.
 */
export function rowSentence(words: EditorMessages, row: ProblemRow, seats: SeatNaming): string {
  const { key, params } = row.message;
  if (isRefusalReason(key)) return refusalText({ refusals: [{ reason: key, params }], omitted: 0 }, seats);
  return editorText(words, { key, params: { ...params, count: row.findings.length } });
}
