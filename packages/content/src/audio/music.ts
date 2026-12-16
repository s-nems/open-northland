import {
  type MusicManifest,
  type MusicTrack,
  OWN_MUSIC_STEMS,
  parseMusicManifest,
} from '@open-northland/audio';
import { OWN_MUSIC_NAMES, type OwnMapMusic } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import { type ContentFetch, contentFetch } from '../url.js';

/**
 * The tracks of the music the game ships of its own, app assets beside the rendered music.
 * "Colossal Boss Battle Theme" by Matthew Pablo, under CC-BY 3.0 (notice in
 * public/licenses/THIRD-PARTY-NOTICES.txt), is the author's MP3 as Ogg Vorbis, 3 dB lower;
 * `loudnessLufs` is measured on it, and `gainDb` takes it to the -20 LUFS the rendered music is
 * levelled to.
 */
const OWN_MUSIC_TRACKS: Readonly<Record<OwnMapMusic, MusicTrack>> = {
  colossalBossBattle: {
    file: '/audio/colossal-boss-battle.ogg',
    // The loop is the whole file, ending included.
    loopStartS: 0,
    loopEndS: 125.936,
    loudnessLufs: -14.5,
    gainDb: -5.5,
    segmentSha256: 'a695397d638533652f2682cb495613f1434e2e40acb2925c0cbc36034d07b75d',
  },
};

/** `manifest` with the tracks of our own music added under their stems. */
export function withOwnMusic(manifest: MusicManifest): MusicManifest {
  const own = OWN_MUSIC_NAMES.map((piece) => [OWN_MUSIC_STEMS[piece], OWN_MUSIC_TRACKS[piece]] as const);
  return { tracks: { ...manifest.tracks, ...Object.fromEntries(own) } };
}

/**
 * The rendered-music fetch boundary: the pipeline's `music/manifest.json` with our own music added,
 * or null when no music was rendered (a checkout without it stays silent, music-wise, and still boots).
 */
export async function loadMusicManifest(
  fetchImpl: ContentFetch = contentFetch,
): Promise<MusicManifest | null> {
  try {
    const res = await fetchImpl('/music/manifest.json');
    if (!res.ok) return null;
    const read = parseMusicManifest(await res.json());
    if (read.manifest === null) diag.warn('audio', 'music manifest rejected', { reason: read.rejected });
    return read.manifest === null ? null : withOwnMusic(read.manifest);
  } catch {
    return null;
  }
}
