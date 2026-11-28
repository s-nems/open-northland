import { type Asset, assetRefusals, type MapAssetFile } from '@open-northland/data/map-format';
import { wholeMapPicture } from './picture.js';
import { boundedMapRecording } from './recording.js';

/**
 * Why a map's asset files are refused, or null when they pass: the checks every file passes before
 * the game stores or shows it, whether a catalogue install or a room delivered it. The files match
 * the meta document's listing as a map's asset stage reads it, which bounds every picture's sides
 * before a browser decodes it and walks a WebP's whole container; every PNG is whole, and every
 * recording's length is bounded before the narration decodes it whole.
 */
export function mapAssetsProblem(
  assets: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile>,
): string | null {
  if (!assetRefusals(assets, files).empty) return 'assets do not match their listing';
  for (const { type, bytes } of files.values()) {
    if (type === 'image/png' && !wholeMapPicture(bytes)) return 'holds a picture that is not a whole PNG';
    if (type === 'audio/ogg' && !boundedMapRecording(bytes))
      return 'holds a recording that is not a bounded Ogg Opus';
  }
  return null;
}
