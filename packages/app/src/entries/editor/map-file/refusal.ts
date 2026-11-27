import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { refusalText } from '../../../content/map/refusal-text.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { ImportFailure } from '../library/protocol.js';
import { mibText } from '../shell/save-view.js';

/** Why the library took no map from a file, in one plain sentence: what is wrong with the file, as the
 *  game's lists say it of a map's documents, or that the store had no room. */
export function importFailureText(
  failure: ImportFailure,
  words: EditorMessages['mapFile'],
  tag: string,
): string {
  switch (failure.kind) {
    case 'zip':
      return failure.refusal === 'tooLarge'
        ? formatMessage(words.refusal.tooLarge, { size: mibText(MAX_MAP_ZIP_BYTES, tag) })
        : words.refusal[failure.refusal];
    case 'unreadable':
      return refusalText(failure.stage);
    case 'assets':
      return words.refusal.assets;
    case 'full':
      return formatMessage(words.refusal.full, { needs: mibText(failure.needs, tag) });
    case 'failed':
      return words.refusal.failed;
  }
}
