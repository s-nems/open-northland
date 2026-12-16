import { readdirSync, readFileSync } from 'node:fs';
import { MAP_FORMAT_VERSION, MAX_FILM_BYTES, MAX_FILM_WIDTH } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { storedFilm } from '../../src/video/film.js';
import { webmFilm } from '../fixtures/webm.js';

/** The map format corpus of this build, which holds a film with sound and a silent one. */
const CORPUS = new URL(`../../../map-format/test/fixtures/v${MAP_FORMAT_VERSION}/`, import.meta.url);

describe('a film a map stores', () => {
  it('takes every film of the map format corpus', () => {
    const films = readdirSync(CORPUS).filter((name) => name.endsWith('.webm'));
    expect(films.map((name) => storedFilm(readFileSync(new URL(name, CORPUS))).kind)).toEqual(
      films.map(() => 'film'),
    );
    expect(films).toHaveLength(2);
  });

  it('refuses more bytes than a film holds before reading any, and a picture past the sides', () => {
    expect(storedFilm(new Uint8Array(MAX_FILM_BYTES + 1))).toEqual({ kind: 'refused', reason: 'bytes' });
    expect(storedFilm(webmFilm({ width: MAX_FILM_WIDTH + 1 }))).toEqual({ kind: 'refused', reason: 'sides' });
  });
});
