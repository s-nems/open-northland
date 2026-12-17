import { type Asset, MAX_FILM_WIDTH } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webmFilm } from '../../../formats/test/fixtures/webm.js';
import { type MapFileSource, storedMapFetch } from '../../src/map-source/files.js';
import { mapFilmFiles } from '../../src/map-source/films.js';

afterEach(() => vi.restoreAllMocks());

const MAP = 'films-map';
const FILM = '0123456789abcdef';
const OTHER_FILM = '1123456789abcdef';
const POSTER = '2123456789abcdef';
const POLISH = '3123456789abcdef';
const ASSETS: readonly Asset[] = [
  { id: POSTER, type: 'image/png', bytes: 1, width: 64, height: 36 },
  { id: OTHER_FILM, type: 'video/webm', bytes: 1, poster: POSTER },
  { id: FILM, type: 'video/webm', bytes: 1, poster: POSTER, subtitles: { pol: POLISH }, label: 'Intro' },
  { id: POLISH, type: 'text/vtt', bytes: 1 },
];
const VTT = 'WEBVTT\n\n00:00.000 --> 00:01.000\nWitaj';

/** A map's files from a store holding `files` by suffix, as an installed or delivered copy reads. */
function stored(files: Readonly<Record<string, Uint8Array>>): MapFileSource {
  return {
    mapId: MAP,
    fetch: storedMapFetch(MAP, async (suffix) => files[suffix] ?? null),
    served: false,
  };
}

const signal = new AbortController().signal;

describe('a map`s films', () => {
  it('names a rule`s film by its place among the films and reads its subtitles from the map', async () => {
    const films = mapFilmFiles(ASSETS, stored({ [`.asset-${POLISH}.vtt`]: new TextEncoder().encode(VTT) }));
    expect([films.idAt(0), films.idAt(1), films.idAt(2)]).toEqual([OTHER_FILM, FILM, null]);
    expect(films.label(FILM)).toBe('Intro');
    expect(films.subtitleLanguages(FILM)).toEqual(['pol']);
    expect(await films.subtitles(FILM, 'pol', signal)).toBe(VTT);
    await expect(films.subtitles(FILM, 'eng', signal)).rejects.toThrow();
  });

  it('plays a stored film from a blob URL of its checked bytes, released by its caller', async () => {
    const films = mapFilmFiles(
      ASSETS,
      stored({ [`.asset-${FILM}.webm`]: webmFilm({ width: 320, height: 180 }) }),
    );
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const file = await films.load(FILM, signal);
    expect(file?.url).toMatch(/^blob:/);
    expect(file?.picture).toEqual({ width: 320, height: 180 });
    file?.release();
    expect(revoke).toHaveBeenCalledWith(file?.url);
  });

  it('passes over a film this copy lacks, and bytes that are no film a map stores', async () => {
    const lacking = mapFilmFiles(ASSETS, stored({}));
    expect(await lacking.load(FILM, signal)).toBeNull();
    const oversized = mapFilmFiles(
      ASSETS,
      stored({ [`.asset-${FILM}.webm`]: webmFilm({ width: MAX_FILM_WIDTH + 2 }) }),
    );
    expect(await oversized.load(FILM, signal)).toBeNull();
    expect(await mapFilmFiles(ASSETS, null).load(FILM, signal)).toBeNull();
  });

  it('knows a film a room`s copy came without, and reads nothing for it', async () => {
    const fetchFile = vi.fn(async () => new Response(null, { status: 500 }));
    const copy: MapFileSource = { mapId: MAP, fetch: fetchFile, served: false, lacking: new Set([FILM]) };
    const films = mapFilmFiles(ASSETS, copy);
    expect([films.lacks(FILM), films.lacks(OTHER_FILM)]).toEqual([true, false]);
    expect(await films.load(FILM, signal)).toBeNull();
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it('plays a served map`s film from its URL, reading none of its bytes', async () => {
    const fetchFile = vi.fn(async () => new Response(null, { status: 500 }));
    const films = mapFilmFiles(ASSETS, { mapId: MAP, fetch: fetchFile, served: true });
    const file = await films.load(FILM, signal);
    expect(file?.url).toBe(`/maps/${MAP}.asset-${FILM}.webm`);
    expect(fetchFile).not.toHaveBeenCalled();
  });
});
