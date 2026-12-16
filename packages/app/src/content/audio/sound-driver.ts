import {
  type AudioEngineOptions,
  buildSoundIndex,
  DEFAULT_MUSIC_BASE_URL,
  DEFAULT_SOUNDS_BASE_URL,
  defaultBindings,
  type SoundBindings,
  SoundDriver,
  type SoundIndex,
} from '@open-northland/audio';
import type { SoundBank, SoundQuality } from '@open-northland/data';
import type { OggOpusDecoder } from '@open-northland/formats/audio/opus';
import { timedAudioContext } from '../../diag/audio-context.js';
import { playedJobLookup } from '../ir/played-jobs.js';
import type { ContentIr } from '../ir/rows.js';
import { heroFigures } from '../settler-gfx/hero-figures.js';
import { contentUrl } from '../url.js';
import { WIELDER_SOUNDS } from './wielder-sounds.js';

/**
 * The audio content boundary: build the {@link SoundDriver} the live loop pumps from the decoded sound
 * bank in the shared IR.
 */

/** Where an audio engine of this page reads the content tree's clips and music. */
const CONTENT_AUDIO_URLS = {
  baseUrl: contentUrl(DEFAULT_SOUNDS_BASE_URL),
  musicBaseUrl: contentUrl(DEFAULT_MUSIC_BASE_URL),
} as const satisfies AudioEngineOptions;

/** The engine options of this page's content tree, loading its sound banks at `soundQuality`. Every
 *  engine plays on the page's one context. */
export function contentAudioOptions(soundQuality: SoundQuality): AudioEngineOptions {
  return {
    ...CONTENT_AUDIO_URLS,
    soundQuality,
    createContext: pageAudioContext,
    sharedContext: true,
    oggOpusDecoder,
  };
}

const createAudioContext = timedAudioContext();
let pageContext: AudioContext | null = null;

/** The page's audio context, created by the first engine that starts and kept for the menu, game and
 *  editor engines after it: creating one opens the output device on the main thread, which has blocked
 *  it for seconds on some machines, so a page pays that once. */
function pageAudioContext(): AudioContext | null {
  if (pageContext === null || pageContext.state === 'closed') pageContext = createAudioContext();
  return pageContext;
}

let oggOpusLoad: Promise<OggOpusDecoder> | null = null;

/** The JavaScript Ogg Opus decoder, its module and WebAssembly fetched on the first narration a
 *  browser without Ogg Opus speaks and shared by every engine after; a failed load is asked again. */
function oggOpusDecoder(): Promise<OggOpusDecoder> {
  if (oggOpusLoad === null) {
    const loading = import('./opus-decoder.js').then((module) => module.bundledOggOpusDecoder());
    oggOpusLoad = loading;
    loading.catch(() => {
      if (oggOpusLoad === loading) oggOpusLoad = null;
    });
  }
  return oggOpusLoad;
}

/**
 * True when the bank carries at least one clip in any category. The one "is there anything to play?" test,
 * so a consumer's silent/empty decision cannot drift from another's.
 */
export function hasSoundContent(sounds: SoundBank | undefined): sounds is SoundBank {
  return (
    sounds !== undefined && sounds.staticGroups.length + sounds.ambient.length + sounds.jingles.length > 0
  );
}

/** The sound index over `sounds`, joined with the IR rows that place, voice and bed it and that name the
 *  job a wielder is played as. */
export function soundIndexOf(ir: ContentIr, sounds: SoundBank): SoundIndex {
  return buildSoundIndex(
    sounds,
    ir.gfxPatterns ?? [],
    ir.terrainPatterns ?? [],
    ir.tribes ?? [],
    ir.landscapeGfx ?? [],
    heroFigures(ir),
    playedJobLookup(ir),
  );
}

/** A swallow for a draught drunk on the eat clip, which the data sounds only as chewing. CC0 (notice in
 *  public/licenses), levelled to the chewing's loudness. */
const SIP_CUE = ['/audio/mead-sip.ogg'];

/** The event bindings of the game: the bank's own plus the app's {@link WIELDER_SOUNDS} and sip. */
export function gameSoundBindings(): SoundBindings {
  return { ...defaultBindings(), wielderSounds: WIELDER_SOUNDS, sipCue: SIP_CUE };
}

/**
 * Build a {@link SoundDriver} from the fetched IR, or `null` when content is absent - the caller then
 * runs silent.
 */
export function createSoundDriver(ir: ContentIr | null, soundQuality: SoundQuality): SoundDriver | null {
  const sounds = ir?.sounds;
  if (ir === null || !hasSoundContent(sounds)) return null;
  return new SoundDriver(soundIndexOf(ir, sounds), gameSoundBindings(), contentAudioOptions(soundQuality));
}
