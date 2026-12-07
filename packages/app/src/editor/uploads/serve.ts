import { fitPicture, type PictureEncoder, type PictureSides } from '@open-northland/editor/assets';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { decodeWav, inspectWav, type WavPcm } from '@open-northland/formats/audio/wav';
import { pictureHeader } from '@open-northland/formats/picture-header';
import type { RecordingProfile } from '@open-northland/map-format';
import { encodeRecording, recordingRefusal } from '@open-northland/map-import/recording';
import {
  type ConvertedUpload,
  sourceProfile,
  type UploadRefusal,
  type UploadRequest,
  type UploadResponse,
} from './protocol.js';

/** The most pixels a picture upload decodes to, read from its header first: above a 48-megapixel
 *  phone photograph, and 256 MB as RGBA. An editor design value. */
export const MAX_UPLOAD_PIXELS = 64_000_000;

/** A picture decoded once, written in each way the browser can at each size the fit asks for. */
export interface DecodedPicture extends PictureSides {
  readonly encode: PictureEncoder;
  close(): void;
}

/** What the worker converts with: the recording encoder, loaded on the first recording, and the
 *  picture decoder, which answers null for bytes it does not read. */
export interface UploadCodecs {
  readonly opus: () => Promise<OggOpusEncoder>;
  readonly picture: (bytes: Uint8Array<ArrayBuffer>) => Promise<DecodedPicture | null>;
}

type Outcome = { readonly upload: ConvertedUpload } | { readonly refusal: UploadRefusal };

const unreadable = (as: 'picture' | 'recording'): Outcome => ({ refusal: { kind: 'unreadable', as } });

/**
 * One upload converted as the format stores it (MAP-FORMAT.md "Picture conversion", "Recording
 * conversion"), each budget asked before what it bounds is allocated: a picture's pixels from its
 * header before it decodes, a WAV's length and shape from its header before its samples decode.
 */
export async function convertUpload(request: UploadRequest, codecs: UploadCodecs): Promise<Outcome> {
  switch (request.kind) {
    case 'picture':
      return convertPicture(request.bytes, codecs);
    case 'wav': {
      let pcm: WavPcm;
      let profile: RecordingProfile;
      try {
        const shape = inspectWav(request.bytes);
        profile = request.profile ?? sourceProfile(shape.channelCount);
        const refusal = recordingRefusal(shape, profile);
        if (refusal !== null) return { refusal: { kind: 'recording', refusal } };
        pcm = decodeWav(request.bytes);
      } catch {
        return unreadable('recording');
      }
      return convertRecording(pcm, profile, codecs);
    }
    case 'samples':
      return convertRecording(
        { channels: request.channels, sampleRate: request.sampleRate },
        request.profile ?? sourceProfile(request.channels.length),
        codecs,
      );
  }
}

async function convertPicture(bytes: Uint8Array<ArrayBuffer>, codecs: UploadCodecs): Promise<Outcome> {
  const header = pictureHeader(bytes);
  if (header === null) return unreadable('picture');
  if (header.width * header.height > MAX_UPLOAD_PIXELS) {
    return {
      refusal: { kind: 'pixels', width: header.width, height: header.height, max: MAX_UPLOAD_PIXELS },
    };
  }
  const decoded = await codecs.picture(bytes).catch(() => null);
  if (decoded === null) return unreadable('picture');
  try {
    const { type, bytes: stored, width, height } = await fitPicture(decoded, decoded.encode);
    const source = { width: header.width, height: header.height };
    return { upload: { kind: 'picture', type, bytes: stored, width, height, source } };
  } finally {
    decoded.close();
  }
}

/** An author's recording in `profile`, its loudness levelled. A source the encoder refuses, such as one
 *  at a rate it cannot resample from, reads as one no decoder reads: saved again in a common format
 *  it converts. */
async function convertRecording(
  pcm: WavPcm,
  profile: RecordingProfile,
  codecs: UploadCodecs,
): Promise<Outcome> {
  const encode = await codecs.opus();
  try {
    return { upload: { kind: 'recording', ogg: encodeRecording(pcm, encode, { profile, levelled: true }) } };
  } catch {
    return unreadable('recording');
  }
}

export interface UploadWorkerPort {
  postMessage(message: UploadResponse, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<UploadRequest>) => void): void;
}

/** Answers each request on `port` as it converts; the converted bytes move to the page. A converter
 *  that throws, such as an encoder that does not load, answers that the conversion failed. */
export function serveUploads(port: UploadWorkerPort, codecs: UploadCodecs): void {
  port.addEventListener('message', (event) => {
    const { id } = event.data;
    const refuse = (refusal: UploadRefusal) => port.postMessage({ id, kind: 'refused', refusal });
    void convertUpload(event.data, codecs).then(
      (outcome) => {
        if ('refusal' in outcome) {
          refuse(outcome.refusal);
          return;
        }
        const { upload } = outcome;
        const { buffer } = upload.kind === 'picture' ? upload.bytes : upload.ogg;
        port.postMessage({ id, kind: 'converted', upload }, buffer instanceof ArrayBuffer ? [buffer] : []);
      },
      () => refuse({ kind: 'failed' }),
    );
  });
}
