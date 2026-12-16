import { MUSIC_VARIANTS } from '@open-northland/audio';
import { MUSIC_MANIFEST_VERSION } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import { describe, expect, it } from 'vitest';
import { loadMusicManifest } from '../../../src/content/audio/music.js';

/** The rendered-music fetch: a manifest of another build's layout plays no music and says why. */

const serving = (body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;

describe('loadMusicManifest', () => {
  it('logs why a manifest of another layout was rejected and plays no music', async () => {
    diag.setConsoleLevel('silent', 'audio');
    const from = diag.entries().length;
    expect(await loadMusicManifest(serving({ version: -1 }))).toBeNull();
    const logged = diag.entries().slice(from);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ channel: 'audio', level: 'warn', message: 'music manifest rejected' });
    expect(logged[0]?.data).toEqual({ reason: expect.any(String) });
  });

  it('adds the music of our own to the rendered tracks, an app asset under its stem', async () => {
    const rendered = {
      file: 'attack_viking.ogg',
      loopStartS: 1,
      loopEndS: 2,
      loudnessLufs: -20,
      gainDb: 0,
      segmentSha256: '0'.repeat(64),
    };
    const manifest = await loadMusicManifest(
      serving({
        version: MUSIC_MANIFEST_VERSION,
        renderVersion: 1,
        sources: '',
        tracks: { attack_viking: rendered },
      }),
    );
    const own = MUSIC_VARIANTS.colossalBossBattle;
    if (own.family !== 'attack') throw new Error('one piece played whole');
    expect(manifest?.tracks.attack_viking).toEqual(rendered);
    expect(manifest?.tracks[own.stem]?.file).toBe('/audio/colossal-boss-battle.ogg');
  });
});
