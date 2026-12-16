import {
  FILM_SOUND_BITRATE,
  FILM_VIDEO_BITRATE,
  MAX_FILM_BYTES,
  MAX_FILM_HEIGHT,
  MAX_FILM_WIDTH,
  MIN_FILM_VIDEO_BITRATE,
} from '@open-northland/map-format';

/** A picture's sides in px. */
export interface FilmSides {
  readonly width: number;
  readonly height: number;
}

const BITS_PER_BYTE = 8;
/** The share of the film cap the planned bitrates fill, an editor design value: room for the
 *  container and the encoder's usual overshoot. Observation: Chromium's VP9 encoder wrote 12 % over
 *  its bitrate on 30 s of pure noise. */
const CAP_FILL = 0.95;
/** The share a second encoding plans to fill, an editor design value: the encoder overshoots a lower
 *  bitrate by more. Observation: 232 s of heavy grain encoded again, planned at 95 % of the cap,
 *  wrote 102 % of it; planned at 85 %, 99 %. */
const RETRY_CAP_FILL = 0.85;
/** How far a source's declared length may stand from the length of its media before it reads as cut
 *  short, in seconds: an editor design value above the few frames a sound and a picture track of one
 *  recording differ by. */
const TRUNCATION_TOLERANCE_S = 1;

const evenBelow = (side: number): number => Math.floor(side / 2) * 2;

/** The even side nearest `scaled`, never above the source's own `side` or `max`, at least 2 px. */
function evenSide(scaled: number, side: number, max: number): number {
  return Math.max(2, Math.min(evenBelow(side), evenBelow(max), Math.round(scaled / 2) * 2));
}

/** The sides a source shown at `display` (its rotation and pixel aspect applied) is stored at: fitted
 *  inside the film's largest picture with its aspect kept, never enlarged, each side even as VP9's
 *  4:2:0 chroma needs. */
export function filmSides(display: FilmSides): FilmSides {
  const scale = Math.min(1, MAX_FILM_WIDTH / display.width, MAX_FILM_HEIGHT / display.height);
  return {
    width: evenSide(display.width * scale, display.width, MAX_FILM_WIDTH),
    height: evenSide(display.height * scale, display.height, MAX_FILM_HEIGHT),
  };
}

/** The video bitrate that fits a film of `seconds` into `capBytes` beside its sound: the film rate
 *  when the length leaves room, less for a longer film, null for one too long to fit at the lowest. */
export function filmVideoBitrate(seconds: number, sound: boolean, capBytes = MAX_FILM_BYTES): number | null {
  const soundBitrate = sound ? FILM_SOUND_BITRATE : 0;
  const room = Math.floor((capBytes * BITS_PER_BYTE * CAP_FILL) / seconds - soundBitrate);
  const bitrate = Math.min(FILM_VIDEO_BITRATE, room);
  return bitrate >= MIN_FILM_VIDEO_BITRATE ? bitrate : null;
}

/** The longest film that fits the cap at the lowest video bitrate, in seconds. */
export function longestFilmSeconds(sound: boolean, capBytes = MAX_FILM_BYTES): number {
  return (capBytes * BITS_PER_BYTE * CAP_FILL) / (MIN_FILM_VIDEO_BITRATE + (sound ? FILM_SOUND_BITRATE : 0));
}

/** The video bitrate for a second encoding after one at `bitrate` wrote `bytes`, more than the cap:
 *  the whole film's rate scaled by how far it overshot, with more room, null when that falls under
 *  the lowest. */
export function lowerVideoBitrate(
  bitrate: number,
  sound: boolean,
  bytes: number,
  capBytes = MAX_FILM_BYTES,
): number | null {
  const soundBitrate = sound ? FILM_SOUND_BITRATE : 0;
  const lowered = Math.floor(((bitrate + soundBitrate) * capBytes * RETRY_CAP_FILL) / bytes - soundBitrate);
  return lowered >= MIN_FILM_VIDEO_BITRATE ? Math.min(lowered, bitrate - 1) : null;
}

/** Whether a source's declared length stands far enough from its media's length to read as cut short. */
export function readsAsTruncated(declaredSeconds: number | null, mediaSeconds: number): boolean {
  return declaredSeconds !== null && Math.abs(declaredSeconds - mediaSeconds) > TRUNCATION_TOLERANCE_S;
}
