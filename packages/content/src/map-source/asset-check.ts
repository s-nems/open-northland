import { decodeBmd } from '@open-northland/formats/bmd/container';
import { storedFilm } from '@open-northland/formats/video/film';
import { type Asset, assetRefusals, type MapAssetFile } from '@open-northland/map-format';
import { wholeMapPicture } from './picture.js';
import { boundedMapRecording } from './recording.js';
import { readableSubtitles } from './subtitles.js';

/**
 * Why a map's asset files are refused, or null when they pass: the checks every listed file passes
 * before the game stores or shows it, whether a catalogue install, an import or a room delivered it.
 * The files match the meta document's listing as a map's asset stage reads it, which bounds every
 * picture's sides before a browser decodes it and walks a WebP's whole container; every PNG is whole,
 * every recording's length is bounded before the narration decodes it whole, every film is a WebM
 * the format stores, and every subtitles file is UTF-8 WebVTT.
 */
export function mapAssetsProblem(
  assets: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile>,
): string | null {
  if (!assetRefusals(assets, files).empty) return 'assets do not match their listing';
  for (const asset of assets) {
    const file = files.get(asset.id);
    const problem = file === undefined ? 'lacks a listed file' : contentProblem(asset.type, file.bytes);
    if (problem !== null) return problem;
  }
  return null;
}

/** What is wrong with the content of a file of `type` whose listing already matches, null for nothing. */
function contentProblem(type: Asset['type'], bytes: Uint8Array): string | null {
  switch (type) {
    case 'image/png':
      return wholeMapPicture(bytes) ? null : 'holds a picture that is not a whole PNG';
    case 'image/webp':
      // The listing's check already walked its whole container.
      return null;
    case 'audio/ogg':
      return boundedMapRecording(bytes) ? null : 'holds a recording that is not a bounded Ogg Opus';
    case 'video/webm': {
      const film = storedFilm(bytes);
      return film.kind === 'film' ? null : `holds a film the game does not play (${film.reason})`;
    }
    case 'text/vtt':
      return readableSubtitles(bytes) ? null : 'holds subtitles that are not UTF-8 WebVTT';
    case 'application/x-bmd':
      try {
        return decodeBmd(bytes).bobCount > 0 ? null : 'holds a graphic with no bobs';
      } catch {
        return 'holds a graphic that is not a readable BMD';
      }
    default:
      return type satisfies never;
  }
}
