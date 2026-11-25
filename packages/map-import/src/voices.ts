import {
  type BriefingVoice,
  briefingVoiceKey,
  callbackVoice,
  MAP_TEXT_LANGUAGES,
} from '@open-northland/data';
import { ASSET_MAX_BYTES } from '@open-northland/data/map-format';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { mixToMono } from '@open-northland/formats/audio/pcm';
import { decodeWav, inspectWav, WavDecodeError } from '@open-northland/formats/audio/wav';
import type { RenderedPages } from './briefing.js';
import { sha256Hex } from './digest.js';
import type { MapFolder } from './folder.js';
import { VOICE_DIR, voiceClipFile } from './layout.js';

/** The map format's recording setting: mono, 48 kHz, 32 kbit/s, for every recording a map holds. */
const RECORDING_BITRATE = 32_000;
const BITS_PER_BYTE = 8;
/** The longest clip a recording holds at that bitrate within the format's cap, about 393 s. A longer
 *  one is left out before it is decoded, since decoding and encoding it cost minutes of work. */
const MAX_RECORDING_SECONDS = (ASSET_MAX_BYTES['audio/ogg'] * BITS_PER_BYTE) / RECORDING_BITRATE;

/** A clip's recording, or why it gives none. */
type ClipRecording = Uint8Array | string;

/** Recordings one run shares between its maps, by the SHA-256 of the clip's bytes, so a clip that
 *  several maps ship converts once. */
export type RecordingMemo = Map<string, Promise<ClipRecording>>;

/**
 * The clips the pages speak that the folder ships under `sfx/<lang>/`, each converted once to an Ogg
 * Opus recording, by `briefingVoiceKey`. A clip the folder lacks is left out, and so, with a warning,
 * is one that holds no sound a wav decodes to, runs longer than a recording may, or does not
 * convert: its callback stays silent and the rest of the map converts.
 */
export async function convertBriefingVoices(
  folder: MapFolder,
  pages: RenderedPages,
  opus: () => Promise<OggOpusEncoder>,
  memo?: RecordingMemo,
): Promise<Map<string, Uint8Array>> {
  const recordings = new Map<string, Uint8Array>();
  for (const voice of spokenClips(pages).values()) {
    const file = voiceClipFile(voice.id);
    const bytes = folder.read([VOICE_DIR, voice.lang, file]);
    if (bytes === undefined) continue;
    const recording = await sharedRecording(memo, bytes, () => recordingOf(bytes, opus));
    if (typeof recording === 'string') folder.warn(`${VOICE_DIR}/${voice.lang}/${file} ${recording}`);
    else recordings.set(briefingVoiceKey(voice), recording);
  }
  return recordings;
}

/** The recording `memo` holds for `bytes`, converted by `convert` the first time they come. */
async function sharedRecording(
  memo: RecordingMemo | undefined,
  bytes: Uint8Array,
  convert: () => Promise<ClipRecording>,
): Promise<ClipRecording> {
  if (memo === undefined) return convert();
  const key = await sha256Hex(bytes);
  let recording = memo.get(key);
  if (recording === undefined) {
    recording = convert();
    memo.set(key, recording);
  }
  return recording;
}

/** `bytes` as a recording, mixed to mono at the format's bitrate. */
async function recordingOf(bytes: Uint8Array, opus: () => Promise<OggOpusEncoder>): Promise<ClipRecording> {
  const clip = decodedClip(bytes);
  if (typeof clip === 'string') return clip;
  const encode = await opus();
  try {
    return encode([mixToMono(clip.channels)], clip.sampleRate, RECORDING_BITRATE);
  } catch (error) {
    return `does not convert (${String(error)})`;
  }
}

/** Every clip the pages speak once, by `briefingVoiceKey`, in language then page order. */
function spokenClips(pages: RenderedPages): Map<string, BriefingVoice> {
  const voices = new Map<string, BriefingVoice>();
  for (const lang of MAP_TEXT_LANGUAGES) {
    for (const blocks of Object.values(pages[lang] ?? {})) {
      for (const block of blocks) {
        const voice = block.kind === 'callback' ? callbackVoice(lang, block.args) : null;
        if (voice !== null) voices.set(briefingVoiceKey(voice), voice);
      }
    }
  }
  return voices;
}

/** The clip's samples, or why it gives no recording. */
function decodedClip(bytes: Uint8Array): ReturnType<typeof decodeWav> | string {
  try {
    const { frames, sampleRate } = inspectWav(bytes);
    if (frames === 0) return 'holds no sound';
    const seconds = frames / sampleRate;
    if (seconds > MAX_RECORDING_SECONDS)
      return `runs ${Math.round(seconds)} s, longer than a recording holds (${Math.floor(MAX_RECORDING_SECONDS)} s)`;
    return decodeWav(bytes);
  } catch (error) {
    if (!(error instanceof WavDecodeError)) throw error;
    return error.failure === 'notWav' ? 'is not a wav' : `is not a playable wav (${error.message})`;
  }
}
