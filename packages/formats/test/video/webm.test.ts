import { describe, expect, it } from 'vitest';
import { readWebmFilm, type WebmRefusal } from '../../src/video/webm.js';
import { element, floatField, stringField, uintField, WEBM_ID, webmFilm } from '../fixtures/webm.js';

const refused = (reason: WebmRefusal) => ({ kind: 'refused', reason });

/** `bytes` with the byte at `at` replaced. */
function patched(bytes: Uint8Array, at: number, value: number): Uint8Array {
  const copy = bytes.slice();
  copy[at] = value;
  return copy;
}

/** Where the first picture frame starts: its key frame's marker byte, then the VP9 sync code. */
function firstFrameAt(bytes: Uint8Array): number {
  const sync = [0x82, 0x49, 0x83, 0x42];
  return bytes.findIndex((_, at) => sync.every((byte, i) => bytes[at + i] === byte));
}

describe('reading a WebM film', () => {
  it('reads a film’s picture sides, declared length and whether it has sound', () => {
    expect(readWebmFilm(webmFilm({ width: 854, height: 480, durationMs: 2500 }))).toEqual({
      kind: 'film',
      width: 854,
      height: 480,
      seconds: 2.5,
      sound: true,
    });
    expect(readWebmFilm(webmFilm({ sound: null }))).toMatchObject({ kind: 'film', sound: false });
  });

  it('refuses every shape a stored film does not take, naming why', () => {
    const film = webmFilm();
    const cases: readonly (readonly [Uint8Array, WebmRefusal])[] = [
      [new Uint8Array(), 'notWebm'],
      [Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'notWebm'],
      [webmFilm({ docType: 'matroska' }), 'notWebm'],
      [film.subarray(0, film.length - 1), 'cut'],
      [Uint8Array.from([...film, 0]), 'cut'],
      [webmFilm({ topExtra: element(WEBM_ID.chapters, []) }), 'extra'],
      [webmFilm({ videoCodec: 'V_VP8' }), 'video'],
      [webmFilm({ videoExtra: uintField(WEBM_ID.alphaMode, 1) }), 'video'],
      [webmFilm({ videoExtra: uintField(WEBM_ID.displayWidth, 128) }), 'video'],
      // The frame header of profile 1, 4:4:4 or 4:2:2 at 8 bits.
      [patched(film, firstFrameAt(film), 0xa2), 'video'],
      // Laced picture frames.
      [patched(film, firstFrameAt(film) - 1, 0x82), 'video'],
      [webmFilm({ sound: { codec: 'A_OPUS', rate: 44_100, channels: 2 } }), 'sound'],
      [webmFilm({ sound: { codec: 'A_OPUS', rate: 48_000, channels: 6 } }), 'sound'],
      [webmFilm({ sound: { codec: 'A_VORBIS', rate: 48_000, channels: 2 } }), 'sound'],
      [webmFilm({ durationMs: null }), 'duration'],
      [webmFilm({ durationMs: Number.MAX_VALUE }), 'duration'],
      [webmFilm({ durationMs: 900, clustersMs: [0, 1000] }), 'duration'],
      [webmFilm({ cues: false }), 'cues'],
      [webmFilm({ clustersMs: [] }), 'empty'],
    ];
    for (const [bytes, reason] of cases) expect(readWebmFilm(bytes)).toEqual(refused(reason));
  });

  it('refuses a second picture track and a track of another type', () => {
    const track = (number: number, type: number, codec: string) =>
      element(WEBM_ID.trackEntry, [
        ...uintField(WEBM_ID.trackNumber, number),
        ...uintField(WEBM_ID.trackType, type),
        ...stringField(WEBM_ID.codecId, codec),
        ...element(WEBM_ID.video, [
          ...uintField(WEBM_ID.pixelWidth, 8),
          ...uintField(WEBM_ID.pixelHeight, 8),
        ]),
      ]);
    // A second Tracks element after the first is itself refused, as is any track the first lacks.
    expect(readWebmFilm(webmFilm({ topExtra: element(WEBM_ID.tracks, track(3, 1, 'V_VP9')) }))).toEqual(
      refused('tracks'),
    );
    const info = element(WEBM_ID.info, [...floatField(WEBM_ID.duration, 10)]);
    const header = element(WEBM_ID.ebml, [...stringField(WEBM_ID.docType, 'webm')]);
    const withTracks = (...entries: number[][]) =>
      Uint8Array.from([
        ...header,
        ...element(WEBM_ID.segment, [...info, ...element(WEBM_ID.tracks, entries.flat())]),
      ]);
    expect(readWebmFilm(withTracks(track(1, 1, 'V_VP9'), track(2, 1, 'V_VP9')))).toEqual(refused('tracks'));
    expect(readWebmFilm(withTracks(track(1, 1, 'V_VP9'), track(2, 0x11, 'S_TEXT/WEBVTT')))).toEqual(
      refused('tracks'),
    );
  });

  it('answers any corruption of a film with a reading, never a throw or an endless walk', () => {
    const film = webmFilm();
    // A fixed linear congruential sequence (Numerical Recipes constants), so a failure repeats.
    let state = 12_345;
    const next = () => {
      state = (state * 1_664_525 + 1_013_904_223) >>> 0;
      return state;
    };
    for (let round = 0; round < 3000; round++) {
      const bytes = film.slice();
      for (let flips = 1 + (next() % 4); flips > 0; flips--) bytes[next() % bytes.length] = next() & 0xff;
      expect(['film', 'refused']).toContain(readWebmFilm(bytes).kind);
    }
    // A size that claims the most an eight-byte number holds, and one of all one bits (unknown).
    const huge = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0, 0, 0, 0, 0, 0, 0xfe]);
    expect(readWebmFilm(huge)).toEqual(refused('notWebm'));
    const header = element(WEBM_ID.ebml, [...stringField(WEBM_ID.docType, 'webm')]);
    const unknownSegment = Uint8Array.from([...header, 0x18, 0x53, 0x80, 0x67, 0xff]);
    expect(readWebmFilm(unknownSegment)).toEqual(refused('cut'));
  });
});
