import {
  type BriefingVoice,
  briefingVoiceKey,
  callbackVoice,
  MAP_TEXT_LANGUAGES,
} from '@open-northland/data';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { decodeWav, inspectWav, WavDecodeError } from '@open-northland/formats/audio/wav';
import type { RenderedPages } from './briefing.js';
import type { MapFolder } from './folder.js';
import { VOICE_DIR, voiceClipFile } from './layout.js';
import {
  encodeRecording,
  MAX_RECORDING_CHANNELS,
  MAX_RECORDING_SAMPLE_RATE,
  type RecordingRefusal,
  recordingRefusal,
} from './recording.js';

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
      recordings.set(briefingVoiceKey(voice), encodeRecording(clip, encode));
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
    const refused = recordingRefusal(inspectWav(bytes));
    return refused === null ? decodeWav(bytes) : refusalWords(refused);
  } catch (error) {
    if (!(error instanceof WavDecodeError)) throw error;
    return error.failure === 'notWav' ? 'is not a wav' : `is not a playable wav (${error.message})`;
  }
}

/** How the import's warning says why a clip gives no recording. */
function refusalWords(refusal: RecordingRefusal): string {
  switch (refusal.kind) {
    case 'silent':
      return 'holds no sound';
    case 'channels':
      return `has ${refusal.channels} channels, more than a recording takes (${MAX_RECORDING_CHANNELS})`;
    case 'rate':
      return `runs at ${refusal.sampleRate} Hz, faster than a recording takes (${MAX_RECORDING_SAMPLE_RATE} Hz)`;
    case 'samples':
      return `holds ${refusal.samples} samples, more than a recording takes (${refusal.max})`;
    case 'long':
      return `runs ${Math.round(refusal.seconds)} s, longer than a recording holds (${Math.floor(refusal.max)} s)`;
  }
}
