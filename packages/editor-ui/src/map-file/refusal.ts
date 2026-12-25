import { refusalText } from '@open-northland/content/map/refusal-text';
import type { Language } from '@open-northland/data';
import type { AssetUse } from '@open-northland/editor/assets';
import { formatMessage } from '@open-northland/i18n';
import { type Asset, assetKindOf } from '@open-northland/map-format';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { type EditorMessages, joinSentences } from '../i18n/index.js';
import type { ImportFailure } from '../library/protocol.js';
import { mibText } from '../shell/top/save-view.js';

/** A file the map lists whose bytes are missing, and the first place that uses it;
 *  null for a file nothing uses. A file this build writes always passes its own import, which
 *  refuses a map without such a file, so the file is not written. */
export interface MissingFile {
  readonly type: Asset['type'];
  readonly use: AssetUse | null;
}

/** How writing a map's zip ended: the zip, a missing file the map lists, or a failure. */
export type ZipExport =
  | { readonly kind: 'zip'; readonly zip: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'missing'; readonly file: MissingFile }
  | { readonly kind: 'failed' };

/** Why a map's file was not written for want of a file it lists, naming it by where the map shows
 *  or plays it, and where the author puts it back. */
export function missingFileText(
  file: MissingFile,
  words: EditorMessages,
  languageNames: Readonly<Record<Language, string>>,
): string {
  const fix = formatMessage(words.mapFile.missing.fix, {
    stage: words.texts.name,
    tab: words.texts.tabs.files,
  });
  return joinSentences(words.shell, [missingText(file, words.mapFile.missing, languageNames), fix]);
}

/** The missing file by the place that uses it: the menu picture, a briefing page, else its kind. */
function missingText(
  { type, use }: MissingFile,
  missing: EditorMessages['mapFile']['missing'],
  languageNames: Readonly<Record<Language, string>>,
): string {
  const kind = assetKindOf(type);
  if (use?.kind === 'mapPicture') return missing.mapPicture;
  if (
    use?.kind === 'itemIcon' ||
    use?.kind === 'itemGround' ||
    use?.kind === 'peopleIcon' ||
    use?.kind === 'peopleGraphic' ||
    use?.kind === 'buildingGraphic'
  )
    return missing.unusedGraphics;
  if (use?.kind !== 'page') {
    const unused = {
      picture: missing.unusedPicture,
      recording: missing.unusedRecording,
      film: missing.unusedFilm,
      subtitles: missing.unusedSubtitles,
      graphics: missing.unusedGraphics,
    };
    return unused[kind];
  }
  if (kind === 'film') return formatMessage(missing.film, { page: use.label });
  return use.language === null
    ? formatMessage(missing.picture, { page: use.label })
    : formatMessage(missing.recording, { page: use.label, language: languageNames[use.language] });
}

/** Why the library took no map from a file, in one plain sentence: what is wrong with the file, as the
 *  game's lists say it of a map's documents, or that the store had no room. */
export function importFailureText(failure: ImportFailure, words: EditorMessages['mapFile']): string {
  switch (failure.kind) {
    case 'zip':
      return failure.refusal === 'tooLarge'
        ? formatMessage(words.refusal.tooLarge, { size: mibText(MAX_MAP_ZIP_BYTES) })
        : words.refusal[failure.refusal];
    case 'unreadable':
      return refusalText(failure.stage);
    case 'assets':
      return words.refusal.assets;
    case 'language':
      return formatMessage(words.refusal.language, { language: failure.language });
    case 'full':
      return formatMessage(words.refusal.full, { needs: mibText(failure.needs) });
    case 'changed':
      return words.refusal.changed;
    case 'notKept':
      return words.refusal.notKept;
    case 'failed':
      return words.refusal.failed;
  }
}
