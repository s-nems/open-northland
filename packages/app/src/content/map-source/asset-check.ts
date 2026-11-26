import { type Asset, assetRefusals, type MapAssetFile } from '@open-northland/data/map-format';
import { boundedMapPicture } from './picture.js';
import { boundedMapRecording } from './recording.js';

/**
 * Why a map's asset files are refused, or null when they pass: the checks every file passes before
 * the game stores or shows it, whether a catalogue install or a room delivered it. The files match
 * the meta document's listing as a map's asset stage reads it, every picture's dimensions are bounded
 * before a browser decodes it, and every recording's length before the narration decodes it whole.
 */
export function mapAssetsProblem(
  assets: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile>,
): string | null {
  if (!assetRefusals(assets, files).empty) return 'assets do not match their listing';
  for (const { type, bytes } of files.values()) {
    if (type === 'image/png' && !boundedMapPicture(bytes)) return 'holds a picture that is not a bounded PNG';
    if (type === 'audio/ogg' && !boundedMapRecording(bytes))
      return 'holds a recording that is not a bounded Ogg Opus';
  }
  return null;
}
