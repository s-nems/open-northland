import type { SoundDriver } from '@open-northland/audio';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { type MenuSettings, patchStoredSettings } from '@open-northland/client-shell/settings/store';
import { defaultLocale, localeParam } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import type { WorldEnhancements } from '@open-northland/render';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import type { CameraController } from '@open-northland/world-view/camera/index';
import type { MinimapHandle } from '../../hud/minimap/index.js';
import type { UnitControls } from '../unit-controls/index.js';
import { createGameHudScaleCoordinator, type HudScaleTarget } from './game-hud-scale.js';
import { createGameSettingsRuntime, type GameSettingsRuntime, gameSoundEnabled } from './game-settings.js';
import { createGameViewportCoordinator } from './game-viewport.js';

export interface LiveGameSettingsDeps {
  readonly screen: { readonly width: number; readonly height: number };
  readonly initialViewport: { readonly width: number; readonly height: number };
  readonly params: URLSearchParams;
  readonly stored: MenuSettings;
  readonly pinnedUiScale: number | null;
  readonly camera: CameraController;
  readonly minimap: MinimapHandle;
  readonly controls: UnitControls;
  /** The DOM HUD plane, scaled with the Pixi parts. */
  readonly hudDom: HudScaleTarget;
  readonly sound: SoundDriver | null;
  readonly setDebugToolsEnabled: (enabled: boolean) => void;
  readonly setSelectionStyle: (style: MenuSettings['selectionStyle']) => void;
  readonly setHoverOutline: (enabled: boolean) => void;
  readonly setGroupNumbersShown: (shown: boolean) => void;
  readonly setGraphicsEnhancements: (settings: WorldEnhancements) => void;
  readonly setDistantDetail: (enabled: boolean) => void;
  readonly setKeyBindings: (bindings: MenuSettings['keyBindings']) => void;
  readonly setWeatherEnabled: (enabled: boolean) => void;
  readonly setDayNightShown: (shown: boolean) => void;
  readonly setBloodEnabled: (enabled: boolean) => void;
  readonly setBonesFade: (fades: boolean) => void;
  readonly setEquipmentEffects: (shown: boolean) => void;
  readonly setFpsCounterShown: (shown: boolean) => void;
  readonly setFpsLimit: (limit: MenuSettings['fpsLimit']) => void;
}

/** The search params the settings page rewrites in play, so a reload or a restart keeps the change. */
const LIVE_SETTING_PARAMS = ['lang', 'sound'] as const;
type LiveSettingParam = (typeof LIVE_SETTING_PARAMS)[number];

export interface LiveGameSettings {
  readonly settings: GameSettingsRuntime;
  syncViewport(nowMs: number): void;
  dispose(): void;
}

/** Connect persisted live settings to the mounted HUD, audio driver, and Pixi viewport. */
export function createLiveGameSettings(deps: LiveGameSettingsDeps): LiveGameSettings {
  const initialUiScale =
    deps.pinnedUiScale ??
    uiScaleFor(
      displayViewOf(deps.initialViewport.width, deps.initialViewport.height),
      deps.stored.uiScaleFactor,
    );
  const hudScale = createGameHudScaleCoordinator({
    initialScale: initialUiScale,
    targets: [deps.minimap, deps.controls, deps.hudDom],
    onError: (error) => diag.warn('ui', `HUD scale rebuild failed: ${String(error)}`),
  });
  const viewport = createGameViewportCoordinator({
    initialWidth: deps.initialViewport.width,
    initialHeight: deps.initialViewport.height,
    initialDisplayHeight: window.screen.height,
    initialUiScaleFactor: deps.stored.uiScaleFactor,
    pinnedUiScale: deps.pinnedUiScale,
    camera: deps.camera.camera,
    setCamera: deps.camera.jumpTo,
    currentUiScale: hudScale.currentScale,
    requestUiScale: hudScale.request,
  });
  const initialSoundEnabled = gameSoundEnabled(deps.params, deps.stored.soundEnabled);
  const sound = deps.sound;
  const syncCarriedParam = (param: LiveSettingParam, value: string | null): void => {
    if (value === null) deps.params.delete(param);
    else deps.params.set(param, value);
    const url = new URL(window.location.href);
    url.search = deps.params.toString();
    replaceEntryUrl(url);
  };
  const settings = createGameSettingsRuntime({
    initial: {
      ...deps.stored,
      soundEnabled: initialSoundEnabled,
      language: localeParam(deps.params),
    },
    pinnedUiScale: deps.pinnedUiScale,
    effectiveUiScaleFor: (factor) =>
      deps.pinnedUiScale ?? uiScaleFor(displayViewOf(deps.screen.width, deps.screen.height), factor),
    persist: (patch) => {
      patchStoredSettings(patch);
    },
    setUiScaleFactor: viewport.setUiScaleFactor,
    setSoundEnabled: (enabled) => {
      syncCarriedParam('sound', enabled ? null : 'off');
      deps.sound?.setEnabled(enabled);
    },
    setVolumes: (volumes) => deps.sound?.setVolumes(volumes),
    setSoundInBackground: (play) => deps.sound?.setPlayInBackground(play),
    setMonoSound: (mono) => deps.sound?.setMono(mono),
    setJinglesEnabled: (on) => deps.sound?.setJinglesEnabled(on),
    setUnitResponses: (mode) => deps.sound?.setUnitResponses(mode),
    setMusicSource: (source) => deps.sound?.setMusicSource(source),
    setLanguage: (language) => {
      syncCarriedParam('lang', language === defaultLocale() ? null : language);
    },
    setKeyBindings: deps.setKeyBindings,
    setCameraInputSettings: deps.camera.setInputSettings,
    setDebugToolsEnabled: deps.setDebugToolsEnabled,
    setSelectionStyle: deps.setSelectionStyle,
    setHoverOutline: deps.setHoverOutline,
    setCursorHints: deps.controls.setCursorHints,
    setGroupNumbersShown: deps.setGroupNumbersShown,
    setGraphicsEnhancements: deps.setGraphicsEnhancements,
    setDistantDetail: deps.setDistantDetail,
    setMinimapFrame: deps.minimap.setFrame,
    setWeatherEnabled: deps.setWeatherEnabled,
    setDayNightShown: deps.setDayNightShown,
    setBloodEnabled: deps.setBloodEnabled,
    setBonesFade: deps.setBonesFade,
    setEquipmentEffects: deps.setEquipmentEffects,
    setFpsCounterShown: deps.setFpsCounterShown,
    setFpsLimit: deps.setFpsLimit,
    ...(sound !== null ? { previewBus: (bus) => sound.previewBus(bus) } : {}),
  });

  return {
    settings,
    syncViewport: (nowMs) =>
      viewport.sync(deps.screen.width, deps.screen.height, window.screen.height, nowMs),
    dispose: hudScale.dispose,
  };
}
