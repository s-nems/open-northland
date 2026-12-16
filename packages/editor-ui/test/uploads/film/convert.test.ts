import { describe, expect, it } from 'vitest';
import { webmFilm } from '../../../../formats/test/fixtures/webm.js';
import { convertFilm, type FilmJob } from '../../../src/uploads/film/convert.js';
import type { FilmPoster } from '../../../src/uploads/film/protocol.js';

/** A job that is never cancelled and makes no poster, as a machine that decodes no frame. */
function job(overrides: Partial<FilmJob> = {}): FilmJob {
  return {
    signal: new AbortController().signal,
    report: () => {},
    poster: () => Promise.resolve(null),
    ...overrides,
  };
}

const blob = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)]);

describe('converting a film', () => {
  it('keeps a file that already is a stored film as it is, with its poster', async () => {
    const bytes = webmFilm({ width: 640, height: 360, durationMs: 2000 });
    const poster: FilmPoster = {
      kind: 'picture',
      type: 'image/png',
      bytes: new Uint8Array([1]),
      width: 640,
      height: 360,
      source: { width: 640, height: 360 },
    };
    const outcome = await convertFilm(blob(bytes), job({ poster: () => Promise.resolve(poster) }));
    expect(outcome).toEqual({
      kind: 'converted',
      film: { bytes, width: 640, height: 360, seconds: 2, sound: true, kept: true },
      poster,
    });
    // Where no frame of it decodes, the film comes without a poster rather than not at all.
    expect(await convertFilm(blob(bytes), job())).toMatchObject({ kind: 'noPoster', film: { kept: true } });
  });

  it('names why an upload gives no film', async () => {
    const cut = webmFilm({ durationMs: 5000, clustersMs: [0, 1000, 2000, 3000, 4000] });
    // Without Cues the film is not kept as it is, so it is read and encoded.
    const encoded = (fixture: Parameters<typeof webmFilm>[0]) => blob(webmFilm({ cues: false, ...fixture }));
    const cases = [
      [new Blob([]), { kind: 'notFilm' }],
      [blob(new TextEncoder().encode('not a film at all, only words')), { kind: 'notFilm' }],
      [blob(cut.subarray(0, cut.length - 300)), { kind: 'truncated' }],
      [
        encoded({ durationMs: 1_300_000, clustersMs: [0, 1_299_000] }),
        { kind: 'long', seconds: expect.closeTo(1299, 0) },
      ],
      // Node has no WebCodecs: no picture decodes here.
      [encoded({}), { kind: 'undecodable', track: 'picture', codec: 'vp9' }],
    ] as const;
    for (const [file, refusal] of cases) {
      expect(await convertFilm(file, job())).toEqual({
        kind: 'refused',
        refusal: expect.objectContaining(refusal),
      });
    }
  });

  it('answers a cancelled conversion as cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await convertFilm(blob(webmFilm()), job({ signal: controller.signal }))).toEqual({
      kind: 'refused',
      refusal: { kind: 'cancelled' },
    });
  });
});
