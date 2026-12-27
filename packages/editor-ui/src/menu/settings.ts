import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import type { SettingsPageStore, SettingsSubset } from '@open-northland/client-shell/settings/page';
import {
  type MenuSettings,
  patchStoredSettings,
  readStoredSettings,
} from '@open-northland/client-shell/settings/store';
import { installOriginalTribeNames } from '@open-northland/content/gui/original-names';
import { installPersonalNames } from '@open-northland/content/gui/personal-names';
import { currentLocale, defaultLocale, type Locale, setActiveLocale } from '@open-northland/i18n';
import type { WorldEnhancements } from '@open-northland/render';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import type { CameraInputSettings } from '@open-northland/world-view/camera/index';
import { ENHANCEMENT_KEYS, enhancementsOf } from '@open-northland/world-view/graphics/enhancements';
import { loadEditorMessages } from '../i18n/index.js';

/** The address's language, which a reload of the editor keeps and the content's own strings are read
 *  in. */
export const LANGUAGE_PARAM = 'lang';

/** What the editor's view takes at once of the game's settings. */
export interface EditorSettingsTargets {
  /** The interface scale of the editor's plane. */
  readonly uiScale: (scale: number) => Promise<void>;
  /** The graphics the map's renderer draws with; `weather` and `distantDetail` included. */
  readonly enhancements: (next: WorldEnhancements) => void;
  readonly weather: (shown: boolean) => void;
  readonly distantDetail: (full: boolean) => void;
  /** Once per change of any of the renderer's graphics above, which a drawing no view shows misses. */
  readonly graphicsChanged: () => void;
  readonly camera: (settings: CameraInputSettings) => void;
}

/**
 * The settings the editor's view takes the moment they change: the interface scale, the graphics the
 * renderer switches live, the camera's scrolling, and those the whole page answers by itself, as the
 * display mode, or every view of the game follows, as the colour filters. Every other one the view takes
 * when it is built anew.
 */
const TAKEN_AT_ONCE: ReadonlySet<keyof MenuSettings> = new Set<keyof MenuSettings>([
  ...ENHANCEMENT_KEYS,
  'uiScaleFactor',
  'weather',
  'distantDetail',
  'keyboardScrollSpeed',
  'edgeScrollSpeed',
  'edgeScrollEnabled',
  'displayMode',
  'cursorConfine',
  'teamColorStrength',
  'colorBlindFilter',
  'autoErrorReports',
]);

/** The settings the editor's rows write, which its „Przywróć domyślne” sets back and no other. */
const EDITOR_RESTORES: ReadonlySet<keyof MenuSettings> = new Set<keyof MenuSettings>([
  'uiScaleFactor',
  'displayMode',
  'renderScale',
  'fpsLimit',
  'postFxEnabled',
  'occlusionFill',
  'occlusionOutline',
  'spriteSmoothing',
  'enhancedSampling',
  'pixelArtScaler',
  'minimapFrame',
  'softShadows',
  'enhancedWater',
  'environmentMotion',
  'groundedBuildings',
  'distantDetail',
  'weather',
  'dayNight',
  'teamColorStrength',
  'colorBlindFilter',
  'cursorConfine',
  'cursorTheme',
  'cursorSize',
  'language',
  'keyboardScrollSpeed',
  'edgeScrollSpeed',
  'edgeScrollEnabled',
  'autoErrorReports',
]);

/**
 * What the game's settings page leaves out in the editor: the sound, which the editor plays outside the
 * game's mixer, the game's keys, the machine translation of a map's texts, which the editor shows as
 * the author wrote them, and the rows of a match alone: its units' selection and hints, the camera's
 * drag the editor grabs by, its notices and debug tools. The main menu's scale is set in the menu.
 */
export function editorSettingsSubset(note: () => string): SettingsSubset {
  return {
    tabs: ['graphics', 'gameplay'],
    hiddenRows: new Set([
      'menu-scale',
      'integer-scaling',
      'selection-style',
      'hoverOutline',
      'cursorHints',
      'groupNumbers',
      'fpsCounter',
      'buildingDamage',
      'blood',
      'bonesFade',
      'equipmentEffects',
      'drag-scroll-speed',
      'invert-drag-scroll',
      'notice-new-soldier',
      'notice-adult-man',
      'notice-adult-woman',
      'debug-tools',
      'map-text-translation',
    ]),
    restores: EDITOR_RESTORES,
    note,
  };
}

/** The game's stored settings as the editor's page reads and writes them, and whether the view must be
 *  built anew to show what changed since it was built. */
export interface EditorSettings {
  readonly store: SettingsPageStore;
  /** What of the page the editor leaves out, its note in the language last chosen. */
  readonly subset: SettingsSubset;
  /** Whether a setting the view takes only when built anew changed since the last call, which clears
   *  it. */
  takeRebuild(): boolean;
}

/**
 * The game's settings for the editor's page: written to the store the game reads, each taken by the view
 * at once where it can be, the language with its names and the address it reloads at, and the rest
 * remembered for the view built anew.
 */
export function createEditorSettings(targets: EditorSettingsTargets, note: string): EditorSettings {
  let current: MenuSettings = { ...readStoredSettings(), language: currentLocale() };
  let rebuild = false;
  let shownNote = note;
  const language = async (next: Locale): Promise<void> => {
    setActiveLocale(next);
    const [words] = await Promise.all([
      loadEditorMessages(next),
      installOriginalTribeNames(next),
      installPersonalNames(next),
    ]);
    shownNote = words.shell.menu.settingsNote;
    const url = new URL(window.location.href);
    if (next === defaultLocale()) url.searchParams.delete(LANGUAGE_PARAM);
    else url.searchParams.set(LANGUAGE_PARAM, next);
    replaceEntryUrl(url);
  };
  const store: SettingsPageStore = {
    current: () => current,
    pinnedUiScale: null,
    effectiveUiScaleFor: (factor) => uiScaleFor(displayViewOf(window.innerWidth, window.innerHeight), factor),
    async update(patch) {
      current = { ...current, ...patch };
      patchStoredSettings(patch);
      const keys = Object.keys(patch) as (keyof MenuSettings)[];
      if (keys.some((key) => !TAKEN_AT_ONCE.has(key))) rebuild = true;
      if (patch.language !== undefined) await language(patch.language);
      if (patch.uiScaleFactor !== undefined)
        await targets.uiScale(store.effectiveUiScaleFor(patch.uiScaleFactor));
      const enhancements = ENHANCEMENT_KEYS.some((key) => patch[key] !== undefined);
      if (enhancements) targets.enhancements(enhancementsOf(current));
      if (patch.weather !== undefined) targets.weather(patch.weather);
      if (patch.distantDetail !== undefined) targets.distantDetail(patch.distantDetail);
      if (enhancements || patch.weather !== undefined || patch.distantDetail !== undefined)
        targets.graphicsChanged();
      if (
        patch.keyboardScrollSpeed !== undefined ||
        patch.edgeScrollSpeed !== undefined ||
        patch.edgeScrollEnabled !== undefined
      )
        targets.camera({ ...current, integerScaling: false });
      return true;
    },
  };
  return {
    store,
    subset: editorSettingsSubset(() => shownNote),
    takeRebuild() {
      const taken = rebuild;
      rebuild = false;
      return taken;
    },
  };
}
