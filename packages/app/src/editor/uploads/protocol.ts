import type { PictureType, RecordingProfile } from '@open-northland/map-format';
import type { RecordingRefusal } from '@open-northland/map-import/recording';

/** An uploaded file as the map stores it: a picture of one of its types with its sides, or an Ogg
 *  Opus recording. */
export type ConvertedUpload =
  | {
      readonly kind: 'picture';
      readonly type: PictureType;
      readonly bytes: Uint8Array;
      readonly width: number;
      readonly height: number;
      /** The uploaded file's sides, before the conversion. */
      readonly source: { readonly width: number; readonly height: number };
    }
  | { readonly kind: 'recording'; readonly ogg: Uint8Array };

/** What an unreadable upload looks like it was meant to be, by its type and name: a picture, a
 *  recording, or neither. */
export type UploadKind = 'picture' | 'recording' | 'unknown';

/** Why an upload gives the map no file before the map's own caps are asked: an empty file, one too
 *  large to read, one no decoder reads, a picture that would decode past the pixel budget, a
 *  recording the format's recording rule refuses, or a converter that failed. */
export type UploadRefusal =
  | { readonly kind: 'empty' }
  | { readonly kind: 'tooBig'; readonly bytes: number; readonly max: number }
  | { readonly kind: 'unreadable'; readonly as: UploadKind }
  | { readonly kind: 'pixels'; readonly width: number; readonly height: number; readonly max: number }
  | { readonly kind: 'recording'; readonly refusal: RecordingRefusal }
  | { readonly kind: 'failed' };

/** What the page asks the conversion worker: a picture or a WAV `decodeWav` reads, as their bytes,
 *  or a recording the page decoded, as its channels; a recording in the profile it is encoded in,
 *  absent for the profile its source's channels pick (`sourceProfile`). */
export type UploadRequest = { readonly id: number } & (
  | { readonly kind: 'picture'; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'wav'; readonly bytes: Uint8Array<ArrayBuffer>; readonly profile?: RecordingProfile }
  | {
      readonly kind: 'samples';
      readonly channels: readonly Float32Array[];
      readonly sampleRate: number;
      readonly profile?: RecordingProfile;
    }
);

export type UploadResponse = { readonly id: number } & (
  | { readonly kind: 'converted'; readonly upload: ConvertedUpload }
  | { readonly kind: 'refused'; readonly refusal: UploadRefusal }
);

/** The profile a recording uploaded for no place of its own takes: a stereo source keeps its stereo
 *  as music does, a mono one is a voice. */
export function sourceProfile(channels: number): RecordingProfile {
  return channels > 1 ? 'music' : 'voice';
}
