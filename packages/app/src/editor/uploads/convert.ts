import { isOggOpus, oggOpusLength } from '@open-northland/formats/audio/ogg-opus';
import { inspectWav } from '@open-northland/formats/audio/wav';
import { pictureHeader } from '@open-northland/formats/picture-header';
import type { RecordingProfile } from '@open-northland/map-format';
import { MAX_RECORDING_SAMPLE_RATE, recordingRefusal } from '@open-northland/map-import/recording';
import {
  type ConvertedUpload,
  sourceProfile,
  type UploadKind,
  type UploadRefusal,
  type UploadRequest,
  type UploadResponse,
} from './protocol.js';

/** The largest file an upload reads, checked before it is read: the longest music recording as 24-bit
 *  stereo WAV at 48 kHz, the fastest rate a recording takes, is 151 MB. An editor design value. */
const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;
/** How long the page waits for a recording's declared length before it decodes without one, an
 *  editor design value. */
const METADATA_WAIT_MS = 5000;

export type UploadOutcome =
  | { readonly kind: 'converted'; readonly upload: ConvertedUpload }
  | { readonly kind: 'refused'; readonly refusal: UploadRefusal };

/** Converts uploaded files as the map stores them, off the main thread. */
export interface UploadConverter {
  /** A recording is encoded in `profile`, a voice mono, music stereo; without one, in the profile its
   *  source's channels pick. */
  convert(file: File, profile?: RecordingProfile): Promise<UploadOutcome>;
  dispose(): void;
}

type Job = Omit<Extract<UploadRequest, { kind: 'picture' | 'wav' }>, 'id'> | SamplesJob;
type SamplesJob = Omit<Extract<UploadRequest, { kind: 'samples' }>, 'id'>;

/**
 * The page's side of the conversion. A picture and a WAV `decodeWav` reads move to
 * the worker as bytes; any other recording is decoded here by the browser (`decodeAudioData`, which a
 * worker lacks) at the recording's rate, its length and shape checked before its samples are copied
 * to the worker. The worker, and with it the encoder, starts on the first upload and serves the
 * session; one that fails answers its open uploads as failed and the next upload starts another.
 */
export function createUploadConverter(): UploadConverter {
  let worker: Worker | null = null;
  let next = 0;
  const pending = new Map<number, (outcome: UploadOutcome) => void>();

  const stop = (): void => {
    worker?.terminate();
    worker = null;
    for (const settle of pending.values()) settle({ kind: 'refused', refusal: { kind: 'failed' } });
    pending.clear();
  };
  const started = (): Worker => {
    if (worker !== null) return worker;
    const spawned = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    spawned.onmessage = (event: MessageEvent<UploadResponse>) => {
      const message = event.data;
      const settle = pending.get(message.id);
      pending.delete(message.id);
      settle?.(
        message.kind === 'converted'
          ? { kind: 'converted', upload: message.upload }
          : { kind: 'refused', refusal: message.refusal },
      );
    };
    spawned.onerror = stop;
    spawned.onmessageerror = stop;
    worker = spawned;
    return spawned;
  };
  const run = (job: Job, transfer: Transferable[]): Promise<UploadOutcome> =>
    new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      try {
        started().postMessage({ id, ...job } satisfies UploadRequest, transfer);
      } catch {
        pending.delete(id);
        resolve({ kind: 'refused', refusal: { kind: 'failed' } });
      }
    });

  return {
    async convert(file, profile) {
      if (file.size === 0) return { kind: 'refused', refusal: { kind: 'empty' } };
      if (file.size > MAX_UPLOAD_BYTES) {
        return { kind: 'refused', refusal: { kind: 'tooBig', bytes: file.size, max: MAX_UPLOAD_BYTES } };
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (pictureHeader(bytes) !== null) return run({ kind: 'picture', bytes }, [bytes.buffer]);
      if (readsAsWav(bytes))
        return run({ kind: 'wav', bytes, ...(profile === undefined ? {} : { profile }) }, [bytes.buffer]);
      const decoded = await decodedHere(bytes, file, profile);
      if ('refusal' in decoded) return { kind: 'refused', refusal: decoded.refusal };
      return run(
        decoded,
        decoded.channels.map((channel) => channel.buffer),
      );
    },
    dispose: stop,
  };
}

/** Whether `decodeWav` reads the file, judged from its header alone. */
function readsAsWav(bytes: Uint8Array): boolean {
  try {
    inspectWav(bytes);
    return true;
  } catch {
    return false;
  }
}

/** The extensions of the recordings an upload takes. */
const RECORDING_EXTENSIONS: ReadonlySet<string> = new Set([
  'wav',
  'mp3',
  'm4a',
  'flac',
  'ogg',
  'opus',
  'webm',
]);

/** What a file was meant to be, by its type and name. */
export function kindOf(file: File): UploadKind {
  if (file.type.startsWith('image/')) return 'picture';
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? '';
  const sound = file.type.startsWith('audio/') || file.type.startsWith('video/');
  return sound || RECORDING_EXTENSIONS.has(extension) ? 'recording' : 'unknown';
}

/** A recording the browser decodes, as its channels, or why it gives none. Its length and channels
 *  are asked first, since the decode holds the whole recording at once: an Ogg Opus file's packets
 *  and its family 0 head give them, which no field of the file can misstate; any other container's
 *  declared length bounds one that declares it honestly. A container that declares none, as a
 *  recorder's WebM may, is decoded and its length asked after. */
async function decodedHere(
  bytes: Uint8Array<ArrayBuffer>,
  file: File,
  chosen: RecordingProfile | undefined,
): Promise<SamplesJob | { readonly refusal: UploadRefusal }> {
  const unreadable = { refusal: { kind: 'unreadable', as: kindOf(file) } } as const;
  // Another container's channels are known once its samples are.
  const declared = isOggOpus(bytes)
    ? oggOpusLength(bytes)
    : { seconds: await declaredSeconds(bytes, file.type), channels: 1 };
  if (declared === null) return unreadable;
  const early = recordingRefusal(
    {
      frames: Math.ceil(declared.seconds * MAX_RECORDING_SAMPLE_RATE),
      sampleRate: MAX_RECORDING_SAMPLE_RATE,
      channelCount: declared.channels,
    },
    // Before its channels are known, a source the profile does not name is held to the longer one.
    chosen ?? 'music',
  );
  if (early?.kind === 'long' || early?.kind === 'channels') {
    return { refusal: { kind: 'recording', refusal: early } };
  }
  let audio: AudioBuffer;
  try {
    const context = new OfflineAudioContext({
      numberOfChannels: 1,
      length: 1,
      sampleRate: MAX_RECORDING_SAMPLE_RATE,
    });
    audio = await context.decodeAudioData(bytes.buffer);
  } catch {
    return unreadable;
  }
  const profile = chosen ?? sourceProfile(audio.numberOfChannels);
  const refusal = recordingRefusal(
    { frames: audio.length, sampleRate: audio.sampleRate, channelCount: audio.numberOfChannels },
    profile,
  );
  if (refusal !== null) return { refusal: { kind: 'recording', refusal } };
  // The channels move to the worker: the decoded buffer is not read again.
  const channels = Array.from({ length: audio.numberOfChannels }, (_, at) => audio.getChannelData(at));
  return { kind: 'samples', channels, sampleRate: audio.sampleRate, profile };
}

/** The seconds the media element reads from the file's container without decoding it, or 0 when it
 *  reads none: a container that declares no length, or a file the element does not take, which the
 *  decode then judges. */
function declaredSeconds(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<number> {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const media = new Audio();
  media.preload = 'metadata';
  return new Promise<number>((resolve) => {
    const timer = setTimeout(() => resolve(0), METADATA_WAIT_MS);
    media.addEventListener('loadedmetadata', () => {
      clearTimeout(timer);
      resolve(Number.isFinite(media.duration) ? media.duration : 0);
    });
    media.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(0);
    });
    media.src = url;
  }).finally(() => {
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
  });
}
