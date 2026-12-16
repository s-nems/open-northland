import { MAX_FILM_BYTES, MAX_FILM_HEIGHT, MAX_FILM_WIDTH } from '@open-northland/map-format';
import { readWebmFilm, type WebmFilm, type WebmRefusal } from './webm.js';

/** Why bytes are not a film a map stores: more bytes or a larger picture than a film holds, or a
 *  WebM the reader refuses. */
export type FilmRefusal = 'bytes' | 'sides' | WebmRefusal;

/** The film `bytes` hold as a map stores it, or why they hold none: the file cap is asked before
 *  any element is read. */
export function storedFilm(
  bytes: Uint8Array,
): WebmFilm | { readonly kind: 'refused'; readonly reason: FilmRefusal } {
  if (bytes.length > MAX_FILM_BYTES) return { kind: 'refused', reason: 'bytes' };
  const film = readWebmFilm(bytes);
  if (film.kind === 'refused') return film;
  if (film.width > MAX_FILM_WIDTH || film.height > MAX_FILM_HEIGHT)
    return { kind: 'refused', reason: 'sides' };
  return film;
}
