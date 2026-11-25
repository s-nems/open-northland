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
import type { MapFolder } from './folder.js';
import { VOICE_DIR, voiceClipFile } from './layout.js';

/** The map format's recording setting: mono, 48 kHz, 32 kbit/s, for every recording a map holds. */
const RECORDING_BITRATE = 32_000;
const BITS_PER_BYTE = 8;
/** The longest clip a recording holds at that bitrate within the format's cap, about 393 s. A longer
 *  one is left out before it is decoded, since decoding and encoding it cost minutes of work. */
const MAX_RECORDING_SECONDS = (ASSET_MAX_BYTES['audio/ogg'] * BITS_PER_BYTE) / RECORDING_BITRATE;
/** A clip is mono or stereo, as every corpus clip is mono. */
const MAX_CLIP_CHANNELS = 2;
/** The highest rate a clip is read at, the recording's own; every corpus clip is at 44.1 kHz. */
const MAX_CLIP_SAMPLE_RATE = 48_000;
/** The most samples a clip decodes to across its channels, which bounds the decode's memory: the
 *  longest recording in stereo at the highest rate, about 37.7 million, 151 MB as 32-bit floats. */
const MAX_CLIP_SAMPLES = Math.floor(MAX_RECORDING_SECONDS * MAX_CLIP_SAMPLE_RATE * MAX_CLIP_CHANNELS);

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
): Promise<Map<string, Uint8Array>> {
  const recordings = new Map<string, Uint8Array>();
  for (const voice of spokenClips(pages).values()) {
    const file = voiceClipFile(voice.id);
    const bytes = folder.read([VOICE_DIR, voice.lang, file]);
    if (bytes === undefined) continue;
    const clip = decodedClip(bytes);
    if (typeof clip === 'string') {
      folder.warn(`${VOICE_DIR}/${voice.lang}/${file} ${clip}`);
      continue;
    }
    const encode = await opus();
    try {
      recordings.set(
        briefingVoiceKey(voice),
        encode([mixToMono(clip.channels)], clip.sampleRate, RECORDING_BITRATE),
      );
    } catch (error) {
      folder.warn(`${VOICE_DIR}/${voice.lang}/${file} does not convert (${String(error)})`);
    }
  }
  return recordings;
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
    const { frames, sampleRate, channelCount } = inspectWav(bytes);
    if (frames === 0) return 'holds no sound';
    if (channelCount > MAX_CLIP_CHANNELS)
      return `has ${channelCount} channels, more than a recording takes (${MAX_CLIP_CHANNELS})`;
    if (sampleRate > MAX_CLIP_SAMPLE_RATE)
      return `runs at ${sampleRate} Hz, faster than a recording takes (${MAX_CLIP_SAMPLE_RATE} Hz)`;
    if (frames * channelCount > MAX_CLIP_SAMPLES)
      return `holds ${frames * channelCount} samples, more than a recording takes (${MAX_CLIP_SAMPLES})`;
    const seconds = frames / sampleRate;
    if (seconds > MAX_RECORDING_SECONDS)
      return `runs ${Math.round(seconds)} s, longer than a recording holds (${Math.floor(MAX_RECORDING_SECONDS)} s)`;
    return decodeWav(bytes);
  } catch (error) {
    if (!(error instanceof WavDecodeError)) throw error;
    return error.failure === 'notWav' ? 'is not a wav' : `is not a playable wav (${error.message})`;
  }
}
