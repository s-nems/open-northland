import {
  type BriefingVoice,
  briefingVoiceKey,
  callbackVoice,
  MAP_TEXT_LANGUAGES,
} from '@open-northland/data';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { mixToMono } from '@open-northland/formats/audio/pcm';
import { decodeWav, WavDecodeError } from '@open-northland/formats/audio/wav';
import type { RenderedPages } from './briefing.js';
import type { MapFolder } from './folder.js';
import { VOICE_DIR, voiceClipFile } from './layout.js';

/** The map format's recording setting: mono, 48 kHz, 32 kbit/s, for every recording a map holds. */
const RECORDING_BITRATE = 32_000;

/**
 * The clips the pages speak that the folder ships under `sfx/<lang>/`, each converted once to an Ogg
 * Opus recording, by `briefingVoiceKey`. A clip the folder lacks is left out, and so, with a warning,
 * is one that holds no sound a wav decodes to: its callback stays silent.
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
    recordings.set(
      briefingVoiceKey(voice),
      encode([mixToMono(clip.channels)], clip.sampleRate, RECORDING_BITRATE),
    );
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

/** The clip's samples, or why it holds no sound. */
function decodedClip(bytes: Uint8Array): ReturnType<typeof decodeWav> | string {
  try {
    const clip = decodeWav(bytes);
    return (clip.channels[0]?.length ?? 0) > 0 ? clip : 'holds no sound';
  } catch (error) {
    if (!(error instanceof WavDecodeError)) throw error;
    return error.failure === 'notWav' ? 'is not a wav' : `is not a playable wav (${error.message})`;
  }
}
