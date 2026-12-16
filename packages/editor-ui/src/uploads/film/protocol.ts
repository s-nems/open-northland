import type { ConvertedUpload } from '../protocol.js';

/** A film as the map stores it: WebM with one VP9 picture and at most one Opus sound track. */
export interface ConvertedFilm {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly sound: boolean;
  /** Whether these are the uploaded file's own bytes, already a film the map stores. */
  readonly kept: boolean;
}

/** A still of the film, stored as an ordinary picture the film names. */
export type FilmPoster = Extract<ConvertedUpload, { readonly kind: 'picture' }>;

/**
 * Why an upload gives no film: no container a film is read from; no picture track; a track this
 * machine cannot decode, by its codec; a declared length that differs from the media's, or an index
 * that cannot be read, as a file cut short has; a film too long to fit the cap, with the length that
 * fits: at the lowest bitrate, or at what its encoding wrote when that overshot the cap;
 * a source that needs encoding where this machine encodes no VP9 or Opus; cancelled by the author;
 * or a conversion that failed.
 */
export type FilmRefusal =
  | { readonly kind: 'notFilm' }
  | { readonly kind: 'noPicture' }
  | { readonly kind: 'undecodable'; readonly track: 'picture' | 'sound'; readonly codec: string | null }
  | { readonly kind: 'truncated'; readonly declaredSeconds: number | null; readonly seconds: number | null }
  | { readonly kind: 'long'; readonly seconds: number; readonly maxSeconds: number }
  | { readonly kind: 'noEncoder' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

/** A film with its poster; a film without one when this machine decodes no frame of it; or why
 *  there is no film. */
export type FilmOutcome =
  | { readonly kind: 'converted'; readonly film: ConvertedFilm; readonly poster: FilmPoster }
  | { readonly kind: 'noPoster'; readonly film: ConvertedFilm }
  | { readonly kind: 'refused'; readonly refusal: FilmRefusal };

/** The step a conversion is at: measuring the sound's loudness, encoding, encoding again at a lower
 *  bitrate after the first overshot the cap, taking the poster. */
export type FilmStep = 'level' | 'encode' | 'encodeAgain' | 'poster';

export type FilmRequest =
  | { readonly id: number; readonly kind: 'convert'; readonly file: Blob }
  | { readonly id: number; readonly kind: 'cancel' };

export type FilmResponse = { readonly id: number } & (
  | { readonly kind: 'progress'; readonly step: FilmStep; readonly share: number }
  | { readonly kind: 'done'; readonly outcome: FilmOutcome }
);
