import { MAP_SIDE, type SideRefusal } from '@open-northland/editor/model';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';

/** Why a side field refuses `refused`, in the words the field's own line says it with. */
export function sideRefusalText(refused: SideRefusal, words: EditorMessages['terrain']['resize']): string {
  return formatMessage(words.refusals[refused], { least: MAP_SIDE.least, most: MAP_SIDE.most });
}
