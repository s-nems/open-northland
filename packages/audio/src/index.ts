/**
 * `@open-northland/audio` - the browser audio layer. It reads the same read-only sim snapshot +
 * one-shot events `render` does (never reaching into sim state) and plays the decoded sounds. Split
 * like `render`: a pure `data/` decision layer (headless-testable) and an impure `web/` Web Audio sink
 * whose platform seams (context, fetch, random) are injectable for tests.
 */

export {
  AMBIENCE_BURST,
  AMBIENCE_STARTS_PER_S,
  IMMEDIATE_JINGLES,
  isCompletionJingle,
  JINGLE_COOLDOWN_MAX_S,
  OneShotArbiter,
  SCREAM_BURST,
  SFX_BURST,
  SFX_STARTS_PER_S,
} from './data/arbitration/arbiter.js';
export { POOL_INSTANCE_CAP, WORLD_VOICE_CAP } from './data/arbitration/one-shot-ledger.js';
export {
  copySoundStats,
  type LaneCounts,
  type SoundStatsView,
  STAT_LANES,
  zeroLanes,
} from './data/arbitration/sound-stats.js';
export {
  AUTHORED_VOLUME_MAX,
  AUTHORED_VOLUME_RANGE_DB,
  authoredVolumeGain,
  buildSoundIndex,
  DEFAULT_AUTHORED_VOLUME,
  type HeroFigure,
  type SoundIndex,
  staticGroupsByLogicSoundType,
} from './data/bank/bank.js';
export { defaultBindings } from './data/bank/bindings.js';
export { preloadPlan } from './data/bank/preload-plan.js';
// Pure decision layer (headless-testable; no Web Audio / DOM). The event→sound MusicType/group
// constants (JINGLE_*, GROUP_*) are intentionally not re-exported: they are implementation detail of
// `defaultBindings`, which is the surface a consumer overrides.
export {
  ALERT_DUCK_DB,
  ATTACK_ALERT_GAIN,
  ATTACK_ALERT_INTERVAL_S,
  ATTACK_ALERT_MIN_GAP_S,
  AttackAlerts,
  type AttackFront,
  type AttackReport,
  attackAlertShot,
  type NoticeVoice,
} from './data/cues/alerts.js';
export { type AuditionRole, auditionBed, auditionShot } from './data/cues/audition.js';
export { BUS_PREVIEWS, busPreviewShot } from './data/cues/bus-preview.js';
export {
  NOTICE_CUE_INTERVAL_S,
  NOTIFICATION_SOUNDS,
  type NotificationCue,
  notificationShot,
  SHIP_BELL_FILE,
  UI_CUE_FILES,
  type UiCue,
  uiCueShot,
} from './data/cues/ui-cues.js';
export {
  AmbientBedMemory,
  ANIMAL_ROLL_RANGE,
  ANSWER_LAYERS,
  ANSWER_MAX_PAN,
  BED_SWAP_HOLD_S,
  directAudio,
  GENERIC_ROLL_RANGE,
  HOUSE_CRASH_MIN_BUILT,
  layerCount,
  MAX_AMBIENT_BEDS,
  MURMUR_COOLDOWN_S,
  MURMUR_GAIN_DB,
  MURMUR_LINE_VOLUME,
  MURMUR_LINES,
  MURMUR_MIN_GROUP,
  SELECT_COOLDOWN_S,
} from './data/director/index.js';
export {
  LANDSCAPE_SECTOR_TILES,
  type LandscapeSectors,
  landscapeSectorsOf,
  type SceneryObject,
} from './data/director/landscape-sectors.js';
export {
  LANDSCAPE_CHANCE_RANGE,
  LANDSCAPE_REFERENCE_SCREEN_H,
  LANDSCAPE_REFERENCE_SCREEN_W,
  LandscapeRollClock,
  landscapeDensity,
  MAX_LANDSCAPE_ROLLS_PER_FRAME,
} from './data/director/object-ambience.js';
export {
  clampVolume,
  DEFAULT_VOLUMES,
  type MixerVolumes,
  oneShotBus,
  type SoundBus,
  VOICE_MUSIC_DUCK_DB,
  VOLUME_CHANNELS,
  VOLUME_MAX,
  type VolumeChannel,
  volumeGain,
} from './data/mixer.js';
export {
  ATTACK_HOLD_TICKS,
  CALM_FADE_IN_S,
  CALM_MOOD,
  CALM_PASSES_MAX,
  CALM_PASSES_MIN,
  CALM_RETURN_MAX_WAIT_S,
  CUE_GAP_S,
  choosePlaylistMusic,
  cultureOfStem,
  culturePools,
  DEFAULT_MUSIC_SOURCE,
  INTERLUDE_FADE_IN_S,
  MAP_PASSES,
  MENU_MUSIC_TIMING,
  MUSIC_SOURCES,
  MUSIC_VARIANTS,
  type MusicCue,
  type MusicManifest,
  type MusicMoodState,
  MusicPlaylist,
  type MusicPools,
  type MusicRandom,
  type MusicSequence,
  type MusicSource,
  type MusicStanding,
  type MusicTrack,
  mapVariantsFor,
  musicIntensity,
  nextMusicMood,
  OWN_MUSIC_STEMS,
  ownCalmStem,
  ownTenseStem,
  type PlaylistMood,
  parseMusicManifest,
  parseMusicSource,
  TENSE_ENTER_THREAT,
  TENSE_EXIT_THREAT,
  TENSE_FADE_IN_S,
  TENSE_PASSES,
  THREAT_HALF_LIFE_TICKS,
  trackRotation,
  WEALTHY_POPULATION,
} from './data/music/index.js';
export {
  FAR_ZOOM_SCALE,
  NEAR_ZOOM_SCALE,
  perspectiveGain,
  type ShotLayer,
  shotLayer,
  zoomDistance,
} from './data/perspective.js';
export { computeSpatial, EDGE_GAIN, MAX_PAN, OFFSCREEN_FADE_SHARE, screenOffset } from './data/spatial.js';
export type {
  AudioTerrain,
  DirectorInput,
  EventSound,
  OneShot,
  OrderAnswer,
  SoundBindings,
  VoiceCall,
  WielderSounds,
} from './data/types.js';
export {
  DEFAULT_UNIT_RESPONSES,
  parseUnitResponses,
  responseSpeaks,
  UNIT_RESPONSE_MODES,
  type UnitResponses,
} from './data/unit-responses.js';
export {
  AMBIENT_FADE_S,
  type AudioEngineOptions,
  BACKGROUND_FADE_S,
  CLICK_FREE_RAMP_S,
  CLOCK_STALL_MS,
  CLOSE_GRACE_S,
  DECODED_BYTES_PER_SAMPLE,
  DEFAULT_MUSIC_BASE_URL,
  DEFAULT_SOUNDS_BASE_URL,
  isNarrationRate,
  type MapRecordingLoader,
  MONO_SWAP_DELAY_S,
  MUSIC_DUCK_RAMP_S,
  MUSIC_STOP_FADE_S,
  MUSIC_SWITCH_TIMING,
  musicBusGain,
  NARRATION_IDLE,
  NARRATION_RATES,
  type NarrationCue,
  type NarrationRate,
  type NarrationState,
  PERSPECTIVE_RAMP_S,
  type PreloadSample,
  VOICE_DUCK_DIP_S,
  VOICE_DUCK_RELEASE_S,
  WebAudioEngine,
} from './web/engine/index.js';
// Impure Web Audio sink (browser-only). The default-tuning constants stay exported as the documented
// knobs behind the options; the platform function types are the injectable test seams.
export type { ContextFactory } from './web/platform.js';
export { webAudioContextFactory } from './web/platform.js';
export { type MusicMap, SoundDriver } from './web/sound-driver.js';
