import {
  LoudnessMeter,
  levellingGainDb,
  MUSIC_LOUDNESS_TARGET_LUFS,
} from '@open-northland/formats/audio/loudness';
import { storedFilm } from '@open-northland/formats/video/film';
import { FILM_SOUND_BITRATE, MAX_FILM_BYTES } from '@open-northland/map-format';
import {
  AudioSample,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  canEncodeAudio,
  canEncodeVideo,
  Input,
  MATROSKA,
  MP4,
  NullTarget,
  Output,
  QTFF,
  Quality,
  WavOutputFormat,
  WEBM,
  WebMOutputFormat,
} from 'mediabunny';
import {
  type FilmSides,
  filmSides,
  filmVideoBitrate,
  longestFilmSeconds,
  lowerVideoBitrate,
  readsAsTruncated,
} from './plan.js';
import type { ConvertedFilm, FilmOutcome, FilmPoster, FilmRefusal, FilmStep } from './protocol.js';

/** The containers a film is uploaded in: MP4, QuickTime, Matroska and WebM. */
const FILM_INPUT_FORMATS = [MP4, QTFF, MATROSKA, WEBM];
/** Opus codes 48 kHz audio; a film's sound is mono or stereo. */
const OPUS_RATE = 48_000;
const MAX_SOUND_CHANNELS = 2;

/** What a conversion reports to and is stopped by, and how it takes a film's poster: null when this
 *  machine decodes no frame of the film. */
export interface FilmJob {
  readonly signal: AbortSignal;
  report(step: FilmStep, share: number): void;
  poster(film: ConvertedFilm): Promise<FilmPoster | null>;
}

class Refused extends Error {
  constructor(readonly refusal: FilmRefusal) {
    super(refusal.kind);
  }
}

const refuse = (refusal: FilmRefusal): never => {
  throw new Refused(refusal);
};

/**
 * `file` as a film the map stores, with its poster. A file that already is one is kept as it is;
 * any other is read for its primary picture and sound, checked before any frame is decoded, its
 * sound's loudness measured, then encoded to fit the film cap, once more at a lower bitrate when the
 * first encoding overshoots. Every encoding is read back as a stored film before it is answered.
 */
export async function convertFilm(file: Blob, job: FilmJob): Promise<FilmOutcome> {
  try {
    const film = (await keptFilm(file)) ?? (await encodedFilm(file, job));
    if (job.signal.aborted) refuse({ kind: 'cancelled' });
    job.report('poster', 0);
    const poster = await job.poster(film).catch(() => null);
    return poster === null ? { kind: 'noPoster', film } : { kind: 'converted', film, poster };
  } catch (error) {
    if (error instanceof Refused) return { kind: 'refused', refusal: error.refusal };
    if (error instanceof ConversionCanceledError || job.signal.aborted) {
      return { kind: 'refused', refusal: { kind: 'cancelled' } };
    }
    return { kind: 'refused', refusal: { kind: 'failed' } };
  }
}

/** The uploaded file itself when it already is a film the map stores. */
async function keptFilm(file: Blob): Promise<ConvertedFilm | null> {
  if (file.size > MAX_FILM_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const film = storedFilm(bytes);
  if (film.kind === 'refused') return null;
  const { width, height, seconds, sound } = film;
  return { bytes, width, height, seconds, sound, kept: true };
}

/** The input's primary tracks and length, each refusal asked before any frame is decoded. */
async function readSource(input: Input) {
  try {
    await input.getFormat();
  } catch {
    return refuse({ kind: 'notFilm' });
  }
  // A container the reader knows whose tracks it cannot list is most often one cut before its index.
  const unreadable = { kind: 'truncated', declaredSeconds: null, seconds: null } as const;
  const video = await input.getPrimaryVideoTrack().catch(() => refuse(unreadable));
  if (video === null) return refuse({ kind: 'noPicture' });
  const audio = await input.getPrimaryAudioTrack().catch(() => refuse(unreadable));
  const seconds = await input.computeDuration().catch(() => refuse(unreadable));
  const declaredSeconds = await input.getDurationFromMetadata().catch(() => null);
  if (readsAsTruncated(declaredSeconds, seconds)) {
    return refuse({ kind: 'truncated', declaredSeconds, seconds });
  }
  if (!(seconds > 0)) return refuse({ kind: 'noPicture' });
  return { video, audio, seconds };
}

async function encodedFilm(file: Blob, job: FilmJob): Promise<ConvertedFilm> {
  const input = new Input({ source: new BlobSource(file), formats: FILM_INPUT_FORMATS });
  try {
    return await encodedFrom(input, job);
  } finally {
    input.dispose();
  }
}

async function encodedFrom(input: Input, job: FilmJob): Promise<ConvertedFilm> {
  const { video, audio, seconds } = await readSource(input);
  const sound = audio !== null;
  const bitrate = filmVideoBitrate(seconds, sound);
  if (bitrate === null) return refuse({ kind: 'long', seconds, maxSeconds: longestFilmSeconds(sound) });
  if (!(await video.canDecode())) {
    return refuse({ kind: 'undecodable', track: 'picture', codec: await video.getCodec() });
  }
  if (audio !== null && !(await audio.canDecode())) {
    return refuse({ kind: 'undecodable', track: 'sound', codec: await audio.getCodec() });
  }
  const sides = filmSides({ width: await video.getDisplayWidth(), height: await video.getDisplayHeight() });
  const channels = audio === null ? 0 : Math.min(MAX_SOUND_CHANNELS, await audio.getNumberOfChannels());
  const encodes =
    (await canEncodeVideo('vp9', { ...sides, quality: new Quality({ bitrate }) })) &&
    (channels === 0 ||
      (await canEncodeAudio('opus', {
        numberOfChannels: channels,
        sampleRate: OPUS_RATE,
        quality: new Quality({ bitrate: FILM_SOUND_BITRATE }),
      })));
  if (!encodes) return refuse({ kind: 'noEncoder' });
  const gainDb = channels === 0 ? 0 : await soundGainDb(input, job);
  // A picture the encoder cannot hold to its bitrate, such as grain or static, is as long as the part
  // of it that the cap holds at what it wrote per second.
  const tooMuch = (written: number) =>
    refuse({ kind: 'long', seconds, maxSeconds: (seconds * MAX_FILM_BYTES) / written });
  let bytes = await encode(input, { sides, bitrate, channels, gainDb }, job, 'encode');
  if (bytes.length > MAX_FILM_BYTES) {
    const lower = lowerVideoBitrate(bitrate, sound, bytes.length);
    if (lower === null) return tooMuch(bytes.length);
    bytes = await encode(input, { sides, bitrate: lower, channels, gainDb }, job, 'encodeAgain');
  }
  const film = storedFilm(bytes);
  if (film.kind === 'refused')
    return film.reason === 'bytes' ? tooMuch(bytes.length) : refuse({ kind: 'failed' });
  const { width, height, seconds: stored } = film;
  return { bytes, width, height, seconds: stored, sound: film.sound, kept: false };
}

/** Runs `conversion` to its end, reporting its progress as `step` and cancelling it on abort. */
async function run(conversion: Conversion, job: FilmJob, step: FilmStep): Promise<void> {
  if (!conversion.isValid) refuse({ kind: 'failed' });
  if (job.signal.aborted) refuse({ kind: 'cancelled' });
  const cancel = () => void conversion.cancel();
  job.signal.addEventListener('abort', cancel, { once: true });
  conversion.onProgress = (share) => job.report(step, share);
  try {
    await conversion.execute();
  } finally {
    job.signal.removeEventListener('abort', cancel);
  }
}

/**
 * The decibels that level the film's sound as a map's music is levelled: measured in one streaming
 * pass that writes nothing, on the samples resampled to 48 kHz as they are encoded and in stereo, so
 * a mono sound is measured as it plays, on both sides.
 */
async function soundGainDb(input: Input, job: FilmJob): Promise<number> {
  const meter = new LoudnessMeter(MAX_SOUND_CHANNELS, OPUS_RATE);
  let planes: Float32Array[] = [];
  const conversion = await Conversion.init({
    input,
    output: new Output({ format: new WavOutputFormat(), target: new NullTarget() }),
    tracks: 'primary',
    video: { discard: true },
    audio: {
      numberOfChannels: MAX_SOUND_CHANNELS,
      sampleRate: OPUS_RATE,
      forceTranscode: true,
      process: (sample) => {
        const frames = sample.numberOfFrames;
        if ((planes[0]?.length ?? 0) < frames) {
          planes = Array.from({ length: MAX_SOUND_CHANNELS }, () => new Float32Array(frames));
        }
        const read = planes.map((plane, planeIndex) => {
          const view = plane.subarray(0, frames);
          sample.copyTo(view, { planeIndex, format: 'f32-planar' });
          return view;
        });
        meter.push(read, frames);
        return sample;
      },
    },
    showWarnings: false,
  });
  await run(conversion, job, 'level');
  return levellingGainDb(meter.integrated(), meter.peakDb(), MUSIC_LOUDNESS_TARGET_LUFS);
}

interface Encoding {
  readonly sides: FilmSides;
  readonly bitrate: number;
  /** The sound's channels, 0 for a silent film. */
  readonly channels: number;
  readonly gainDb: number;
}

/** `sample` scaled by `factor`, as a new sample in planar floats; the old one is closed. */
function scaled(sample: AudioSample, factor: number): AudioSample {
  const frames = sample.numberOfFrames;
  const count = sample.numberOfChannels;
  const data = new Float32Array(frames * count);
  for (let channel = 0; channel < count; channel++) {
    const plane = data.subarray(channel * frames, (channel + 1) * frames);
    sample.copyTo(plane, { planeIndex: channel, format: 'f32-planar' });
    for (let i = 0; i < frames; i++) plane[i] = (plane[i] ?? 0) * factor;
  }
  const result = new AudioSample({
    data,
    format: 'f32-planar',
    numberOfChannels: count,
    sampleRate: sample.sampleRate,
    timestamp: sample.timestamp,
  });
  sample.close();
  return result;
}

/** The film encoded as WebM at `encoding`: rotation and pixel aspect baked into the frames, the
 *  source's tags left out. */
async function encode(input: Input, encoding: Encoding, job: FilmJob, step: FilmStep): Promise<Uint8Array> {
  const target = new BufferTarget();
  const factor = 10 ** (encoding.gainDb / 20);
  const conversion = await Conversion.init({
    input,
    output: new Output({ format: new WebMOutputFormat(), target }),
    tracks: 'primary',
    video: {
      codec: 'vp9',
      ...encoding.sides,
      fit: 'fill',
      allowTransformationMetadata: false,
      forceTranscode: true,
      quality: new Quality({ bitrate: encoding.bitrate }),
    },
    audio:
      encoding.channels === 0
        ? { discard: true }
        : {
            codec: 'opus',
            numberOfChannels: encoding.channels,
            sampleRate: OPUS_RATE,
            forceTranscode: true,
            quality: new Quality({ bitrate: FILM_SOUND_BITRATE }),
            ...(factor === 1 ? {} : { process: (sample: AudioSample) => scaled(sample, factor) }),
          },
    tags: {},
    showWarnings: false,
  });
  await run(conversion, job, step);
  if (target.buffer === null) return refuse({ kind: 'failed' });
  return new Uint8Array(target.buffer);
}
