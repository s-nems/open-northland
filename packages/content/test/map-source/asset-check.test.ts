import type { Asset, MapAssetFile } from '@open-northland/map-format';
import { expect, it } from 'vitest';
import { webmFilm } from '../../../formats/test/fixtures/webm.js';
import { mapAssetsProblem } from '../../src/map-source/asset-check.js';
import { filmAsset, PICTURE, pictureAsset, subtitlesAsset, subtitlesOf } from '../support/map-envelope.js';

/** `bytes` listed as `asset`, its id the one its bytes give, beside the film's poster. */
function problemOf(asset: Asset, bytes: Uint8Array): string | null {
  const files = new Map<string, MapAssetFile>([
    [asset.id, { type: asset.type, bytes }],
    [pictureAsset(PICTURE).id, { type: 'image/png', bytes: PICTURE }],
  ]);
  return mapAssetsProblem([pictureAsset(PICTURE), asset], files);
}

it('takes a film the format stores and refuses one the player would be handed past its caps', () => {
  const film = webmFilm();
  expect(problemOf(filmAsset(film, PICTURE), film)).toBeNull();
  const wide = webmFilm({ width: 1280, height: 720 });
  expect(problemOf(filmAsset(wide, PICTURE), wide)).toMatch(/film the game does not play \(sides\)/);
  const h264 = webmFilm({ videoCodec: 'V_MPEG4/ISO/AVC' });
  expect(problemOf(filmAsset(h264, PICTURE), h264)).toMatch(/\(video\)/);
});

it('takes UTF-8 WebVTT subtitles and refuses a byte order mark, another first line or broken UTF-8', () => {
  const vtt = subtitlesOf('Żagiel');
  expect(problemOf(subtitlesAsset(vtt), vtt)).toBeNull();
  const header = new TextEncoder().encode('WEBVTT - Wyspa\n');
  expect(problemOf(subtitlesAsset(header), header)).toBeNull();
  const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...vtt]);
  const glued = new TextEncoder().encode('WEBVTTX\n');
  const broken = Uint8Array.from([...vtt, 0xc5]);
  // The format's signature check already refuses what does not open with `WEBVTT`.
  expect(problemOf(subtitlesAsset(bom), bom)).toBe('assets do not match their listing');
  for (const bytes of [glued, broken])
    expect(problemOf(subtitlesAsset(bytes), bytes)).toBe('holds subtitles that are not UTF-8 WebVTT');
});
