import type { SoundDriver } from '@open-northland/audio';
import { followPageFocus } from '@open-northland/client-shell/page/sound-background';
import { startSound } from '@open-northland/client-shell/page/sound-start';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { loadMusicManifest } from '@open-northland/content/audio/music';
import { createSoundDriver } from '@open-northland/content/audio/sound-driver';
import { loadBuildingSignGfx } from '@open-northland/content/building-gfx/signs';
import {
  loadExperienceStarGfx,
  loadImportMarkerGfx,
  loadSettlerBubbleGfx,
} from '@open-northland/content/gui/bubbles';
import { loadIr } from '@open-northland/content/ir/load';
import { loadCombatBones, loadWreckDebris } from '@open-northland/content/object-gfx/objects';
import type { JobType } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { WorldRenderer } from '@open-northland/render';
import { presentationPack } from '../../presentation/pack.js';
import type { MapSoundtrack } from '../script/music.js';
import { gameSoundEnabled } from './game-settings.js';

/** Hand the driver the map's recordings, then its music and the rendered-music manifest, after which
 *  each frame picks the mood variant; playback starts once audio is unlocked. A missing manifest
 *  degrades to "no music". */
async function startMapMusic(sound: SoundDriver, soundtrack: MapSoundtrack): Promise<void> {
  sound.setMapRecordings(soundtrack.recordings, soundtrack.load);
  const manifest = await loadMusicManifest();
  if (manifest === null) return;
  sound.setMusicMap({ music: soundtrack.listed, manifest });
}

/** Bytes in the megabyte the preload log reports in. */
const BYTES_PER_MB = 1e6;

/** Decode the bank in the background once audio has started, and log what the cache then holds and
 *  how long it took. A first click or fight after it plays from memory. */
async function preloadSounds(sound: SoundDriver): Promise<void> {
  const report = await sound.preload();
  if (report === null) return;
  diag.info('audio', 'sound bank preloaded', {
    ...report,
    cachedMB: Math.round(report.cachedBytes / BYTES_PER_MB),
    pinnedMB: Math.round(report.pinnedBytes / BYTES_PER_MB),
    elapsedMs: Math.round(report.elapsedMs),
  });
}

/** Load the optional decoded assets the game view's sound and combat rendering share, and return the
 *  sound driver they were loaded for. */
export async function mountGamePresentation(
  params: URLSearchParams,
  renderer: WorldRenderer,
  /** The running content's job rows, which decide who never wears the import marker. */
  jobs: readonly JobType[],
  /** The map's music and recordings; undefined for a world without music, such as a scene. */
  soundtrack: MapSoundtrack | undefined,
  /** The view's lifetime; it ends the gesture listeners that start and restore audio. */
  signal: AbortSignal,
  /** False when the match's rule draws no weather, whatever the player's setting. */
  weatherAllowed: boolean,
): Promise<ReturnType<typeof createSoundDriver> | null> {
  const ir = await loadIr();
  const settings = readStoredSettings();
  const sound = createSoundDriver(ir, settings.soundQuality);
  const weatherDrawn = settings.weather && weatherAllowed;
  renderer.setWeatherEnabled(weatherDrawn);
  try {
    if (sound !== null) {
      const enabled = gameSoundEnabled(params, settings.soundEnabled);
      sound.setEnabled(enabled);
      sound.setVolumes(settings.volumes);
      sound.setWeatherEnabled(weatherDrawn);
      sound.setPlayInBackground(settings.soundInBackground);
      sound.setMono(settings.monoSound);
      sound.setJinglesEnabled(settings.jinglesEnabled);
      sound.setUnitResponses(settings.unitResponses);
      sound.setMusicSource(settings.musicSource);
      startSound(sound, { signal });
      followPageFocus(sound, { signal });
      // A game started muted decodes on demand if it is unmuted later.
      if (enabled) void preloadSounds(sound);
      if (soundtrack !== undefined) void startMapMusic(sound, soundtrack);
    }
    if (presentationPack(params) !== null) return sound;
    renderer.setCombatBonesGfx(ir !== null ? await loadCombatBones(ir) : null);
    renderer.setWreckGfx(ir !== null ? await loadWreckDebris(ir) : null);
    renderer.setSettlerBubbleGfx(await loadSettlerBubbleGfx());
    renderer.setExperienceStarGfx(await loadExperienceStarGfx());
    renderer.setImportMarkerGfx(await loadImportMarkerGfx(jobs));
    renderer.setBuildingSignGfx(await loadBuildingSignGfx());
    return sound;
  } catch (error) {
    sound?.close();
    throw error;
  }
}
