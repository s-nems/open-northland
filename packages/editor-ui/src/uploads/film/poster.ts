import { fitPicture } from '@open-northland/editor/assets';
import { BufferSource, Input, type VideoSample, VideoSampleSink, WEBM } from 'mediabunny';
import { bitmapPicture } from '../picture.js';
import type { ConvertedFilm, FilmPoster } from './protocol.js';

/** The frames a poster is chosen from: one each half second of the first five, an editor design
 *  value that passes a fade from black or a dark title. */
const POSTER_SEARCH_S = 5;
const POSTER_STEP_S = 0.5;
/** The mean luma, from 0 to 1, a frame needs to be taken as a poster before the first frame is, an
 *  editor design value: a frame darker than this reads as black at a poster's size. */
const POSTER_MIN_LUMA = 0.15;
/** The sides a frame is shrunk to for its mean luma. */
const LUMA_PROBE_SIDE = 16;
/** Rec. 709 luma weights of red, green and blue. */
const LUMA_WEIGHTS = [0.2126, 0.7152, 0.0722] as const;
const RGBA = 4;
const CHANNEL_MAX = 255;

function meanLuma(sample: VideoSample): number {
  const canvas = new OffscreenCanvas(LUMA_PROBE_SIDE, LUMA_PROBE_SIDE);
  const context = canvas.getContext('2d');
  if (context === null) return 0;
  sample.draw(context, 0, 0, LUMA_PROBE_SIDE, LUMA_PROBE_SIDE);
  const { data } = context.getImageData(0, 0, LUMA_PROBE_SIDE, LUMA_PROBE_SIDE);
  const [red, green, blue] = LUMA_WEIGHTS;
  let sum = 0;
  for (let at = 0; at < data.length; at += RGBA) {
    sum += red * (data[at] ?? 0) + green * (data[at + 1] ?? 0) + blue * (data[at + 2] ?? 0);
  }
  return sum / (CHANNEL_MAX * LUMA_PROBE_SIDE * LUMA_PROBE_SIDE);
}

/** The first frame bright enough within the first seconds, else the first frame; null when none
 *  decodes. */
async function posterFrame(sink: VideoSampleSink, seconds: number): Promise<VideoSample | null> {
  const last = Math.min(POSTER_SEARCH_S, seconds);
  const times = Array.from({ length: Math.floor(last / POSTER_STEP_S) + 1 }, (_, at) => at * POSTER_STEP_S);
  let first: VideoSample | null = null;
  for await (const sample of sink.samplesAtTimestamps(times)) {
    if (sample === null) continue;
    if (meanLuma(sample) >= POSTER_MIN_LUMA) {
      first?.close();
      return sample;
    }
    if (first === null) first = sample;
    else sample.close();
  }
  return first;
}

/**
 * A still of `film` at its own sides, written as an uploaded picture is (`fitPicture`), or null when
 * this machine decodes no frame of it.
 */
export async function filmPoster(film: ConvertedFilm): Promise<FilmPoster | null> {
  const input = new Input({ source: new BufferSource(film.bytes), formats: [WEBM] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (track === null || !(await track.canDecode())) return null;
    const frame = await posterFrame(new VideoSampleSink(track), film.seconds);
    if (frame === null) return null;
    const canvas = new OffscreenCanvas(film.width, film.height);
    const context = canvas.getContext('2d');
    if (context !== null) frame.draw(context, 0, 0, film.width, film.height);
    frame.close();
    if (context === null) return null;
    const decoded = await bitmapPicture(canvas.transferToImageBitmap());
    try {
      const { type, bytes, width, height } = await fitPicture(decoded, decoded.encode);
      const source = { width: film.width, height: film.height };
      return { kind: 'picture', type, bytes, width, height, source };
    } finally {
      decoded.close();
    }
  } finally {
    input.dispose();
  }
}
