import { messages } from '@open-northland/i18n';
import { PIXEL_ART_SCALERS, type PixelArtScaler, SELECTION_STYLES } from '@open-northland/render';
import {
  UI_SCALE_FACTOR_MAX,
  UI_SCALE_FACTOR_MIN,
  UI_SCALE_FACTOR_STEP,
} from '@open-northland/ui/layout/ui-scale';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { teamColourStrengthControl } from '../accessibility/team-colour-control.js';
import { MINIMAP_FRAME_IMAGES, MINIMAP_FRAMES, type MinimapFrame } from '../minimap/frames.js';
import { cursorConfineAvailable } from '../page/cursor-confine.js';
import { segControl, settingRow, settingsHeading, sliderControl } from './controls.js';
import { cursorSettingsRows } from './cursor-rows.js';
import type { DisplayMode } from './display-mode.js';
import type { SettingsPageStore } from './page.js';
import { choiceSegments, markSegment, markSlider, switchRow } from './rows.js';
import {
  COLOR_BLIND_FILTERS,
  type ColorBlindFilter,
  CURSOR_CONFINES,
  type FpsLimit,
  type MenuSettings,
  RENDER_SCALE_MAX,
  RENDER_SCALE_MIN,
} from './store.js';

type FpsChoice = 'fps30' | 'fps60' | 'screen';
const RENDER_SCALE_STEP = 0.25;

/** The art filter's choices: `off` is the enhancement disabled, the others name its scaler. */
export type FilterChoice = PixelArtScaler | 'off';
const FILTER_CHOICES: readonly FilterChoice[] = ['off', ...PIXEL_ART_SCALERS];

/** The choice a stored pair shows as. */
export const filterChoiceOf = (
  settings: Pick<MenuSettings, 'enhancedSampling' | 'pixelArtScaler'>,
): FilterChoice => (settings.enhancedSampling ? settings.pixelArtScaler : 'off');

/** The patch a choice writes. `off` leaves the stored scaler alone, so turning the filter back on
 *  returns the player's own choice instead of the default. */
export const filterPatchFor = (choice: FilterChoice): Partial<MenuSettings> =>
  choice === 'off' ? { enhancedSampling: false } : { enhancedSampling: true, pixelArtScaler: choice };
const fpsChoiceOf = (limit: FpsLimit): FpsChoice =>
  limit === 30 ? 'fps30' : limit === 60 ? 'fps60' : 'screen';
const fpsLimitOf = (choice: FpsChoice): FpsLimit =>
  choice === 'fps30' ? 30 : choice === 'fps60' ? 60 : null;

export function graphicsSettingsRows(
  store: SettingsPageStore,
  liveDisplayMode: () => DisplayMode,
  requestDisplayMode: (mode: DisplayMode) => void,
  applyUiScale: (value: number) => Promise<void>,
): HTMLElement[] {
  const text = messages().mainMenu.settings;
  const deferredTip = (tip: string): string =>
    store.bootOwnedChangesDeferred === true ? `${tip} ${text.nextGameTip}` : tip;
  // The same signal, read the other way: only the in-game page has a world for a change to reach now.
  const liveTip = (tip: string): string =>
    store.bootOwnedChangesDeferred === true ? `${tip} ${text.liveTip}` : tip;
  const settings = store.current();
  const displaySeg = segControl<DisplayMode>(
    [
      { id: 'fullscreen', label: text.displayFullscreen },
      { id: 'window', label: text.displayWindow },
    ],
    liveDisplayMode(),
    (mode) => {
      requestDisplayMode(mode);
    },
  );
  markSegment(displaySeg.root, 'display');
  const menuScale = sliderControl(text.menuScale, {
    min: UI_SCALE_FACTOR_MIN,
    max: UI_SCALE_FACTOR_MAX,
    step: UI_SCALE_FACTOR_STEP,
    value: settings.menuScaleFactor,
    onCommit: (value) => {
      void store.update({ menuScaleFactor: value });
    },
  });
  markSlider(menuScale, 'menu-scale');
  const uiScale = sliderControl(text.uiScale, {
    min: UI_SCALE_FACTOR_MIN,
    max: UI_SCALE_FACTOR_MAX,
    step: UI_SCALE_FACTOR_STEP,
    value: settings.uiScaleFactor,
    disabled: store.pinnedUiScale !== null,
    onCommit: (value) => {
      void applyUiScale(value);
    },
    format: (value) =>
      store.pinnedUiScale === null
        ? `${Math.round(value * 100)}% (×${store.effectiveUiScaleFor(value).toFixed(2)})`
        : `×${store.pinnedUiScale.toFixed(2)}`,
  });
  markSlider(uiScale, 'ui-scale');
  const renderScale = sliderControl(text.renderScale, {
    min: RENDER_SCALE_MIN,
    max: RENDER_SCALE_MAX,
    step: RENDER_SCALE_STEP,
    value: settings.renderScale,
    onCommit: (value) => {
      void store.update({ renderScale: value });
    },
  });
  markSlider(renderScale, 'render-scale');
  const fpsSeg = segControl<FpsChoice>(
    [
      { id: 'fps30', label: '30 FPS' },
      { id: 'fps60', label: '60 FPS' },
      { id: 'screen', label: text.fpsLimitScreen },
    ],
    fpsChoiceOf(settings.fpsLimit),
    (choice) => {
      void store.update({ fpsLimit: fpsLimitOf(choice) });
      fpsSeg.setActive(choice);
    },
  );
  markSegment(fpsSeg.root, 'fps');
  const filterLabels: Readonly<Record<FilterChoice, string>> = {
    off: text.pixelArtFilterOff,
    xbr: text.pixelArtFilterXbr,
    xbrz: text.pixelArtFilterXbrz,
    superxbr: text.pixelArtFilterSuperXbr,
    mmpx: text.pixelArtFilterMmpx,
  };
  const filterTips: Readonly<Record<FilterChoice, string>> = {
    off: text.pixelArtFilterOffTip,
    xbr: text.pixelArtFilterXbrTip,
    xbrz: text.pixelArtFilterXbrzTip,
    superxbr: text.pixelArtFilterSuperXbrTip,
    mmpx: text.pixelArtFilterMmpxTip,
  };
  const filter = segControl<FilterChoice>(
    FILTER_CHOICES.map((id) => ({ id, label: filterLabels[id], tip: filterTips[id] })),
    filterChoiceOf(settings),
    (choice) => {
      void store.update(filterPatchFor(choice));
      filter.setActive(choice);
    },
  );
  markSegment(filter.root, 'pixel-art-filter');
  const selectionStyle = choiceSegments(
    store,
    'selectionStyle',
    SELECTION_STYLES.map((id) => ({ id, label: text.selectionStyles[id] })),
    'selection-style',
  );
  selectionStyle.classList.add('main-menu__selection-styles');
  const minimapFrame = dropdownControl<MinimapFrame>({
    label: text.minimapFrame,
    className: 'main-menu__dropdown',
    entries: MINIMAP_FRAMES.map((id) => ({
      id,
      label: text.minimapFrames[id],
      image: MINIMAP_FRAME_IMAGES[id],
    })),
    active: settings.minimapFrame,
    onPick: (frame) => {
      void store.update({ minimapFrame: frame });
      minimapFrame.setActive(frame);
    },
  });
  minimapFrame.root.classList.add('main-menu__minimap-frames');
  const enhancementToggles = (
    [
      'softShadows',
      'enhancedWater',
      'environmentMotion',
      'groundedBuildings',
      'buildingDamage',
      'distantDetail',
      'weather',
      'dayNight',
      'blood',
      'bonesFade',
      'equipmentEffects',
    ] as const
  ).map((key) => switchRow(store, key, { label: text[key], focus: key, tip: liveTip(text[`${key}Tip`]) }));
  const teamColours = teamColourStrengthControl(
    text.teamColorStrength,
    settings.teamColorStrength,
    (value) => {
      void store.update({ teamColorStrength: value });
    },
  );
  const colorBlindLabels: Readonly<Record<ColorBlindFilter, string>> = {
    off: text.colorBlindFilterOff,
    deuteranopia: text.colorBlindFilterDeuteranopia,
    protanopia: text.colorBlindFilterProtanopia,
    tritanopia: text.colorBlindFilterTritanopia,
  };
  const colorBlindFilter = dropdownControl<ColorBlindFilter>({
    label: text.colorBlindFilter,
    className: 'main-menu__dropdown',
    entries: COLOR_BLIND_FILTERS.map((id) => ({ id, label: colorBlindLabels[id] })),
    active: settings.colorBlindFilter,
    onPick: (choice) => {
      void store.update({ colorBlindFilter: choice });
      colorBlindFilter.setActive(choice);
    },
  });
  const cursorConfine = choiceSegments(
    store,
    'cursorConfine',
    CURSOR_CONFINES.map((id) => ({ id, label: text.cursorConfineModes[id] })),
    'cursor-confine',
  );
  return [
    settingsHeading(text.displayHeading),
    settingRow(text.displayMode, displaySeg.root),
    ...(cursorConfineAvailable()
      ? [settingRow(text.cursorConfine, cursorConfine, { tip: text.cursorConfineTip })]
      : []),
    ...(store.inGame === true ? [] : [settingRow(text.menuScale, menuScale, { tip: text.menuScaleTip })]),
    settingRow(text.uiScale, uiScale, {
      tip: store.pinnedUiScale === null ? text.uiScaleTip : text.uiScalePinnedTip,
    }),
    settingRow(text.renderScale, renderScale, { tip: deferredTip(text.renderScaleTip) }),
    switchRow(store, 'integerScaling', {
      label: text.integerScaling,
      focus: 'integer-scaling',
      tip: text.integerScalingTip,
    }),
    settingRow(text.fpsLimit, fpsSeg.root, { tip: liveTip(text.fpsLimitTip) }),
    ...cursorSettingsRows(store),
    settingsHeading(text.interfaceHeading),
    settingRow(text.selectionStyle, selectionStyle, { tip: text.selectionStyleTip }),
    switchRow(store, 'hoverOutline', {
      label: text.hoverOutline,
      focus: 'hoverOutline',
      tip: liveTip(text.hoverOutlineTip),
    }),
    switchRow(store, 'cursorHints', {
      label: text.cursorHints,
      focus: 'cursorHints',
      tip: liveTip(text.cursorHintsTip),
    }),
    switchRow(store, 'groupNumbers', {
      label: text.groupNumbers,
      focus: 'groupNumbers',
      tip: liveTip(text.groupNumbersTip),
    }),
    settingRow(text.minimapFrame, minimapFrame.root, { tip: text.minimapFrameTip }),
    switchRow(store, 'fpsCounter', {
      label: text.fpsCounter,
      focus: 'fpsCounter',
      tip: liveTip(text.fpsCounterTip),
    }),
    settingsHeading(text.worldHeading),
    settingRow(text.pixelArtFilter, filter.root, { tip: liveTip(text.pixelArtFilterTip) }),
    ...enhancementToggles,
    switchRow(store, 'spriteSmoothing', {
      label: text.spriteSmoothing,
      focus: 'sprite-smoothing',
      tip: deferredTip(text.spriteSmoothingTip),
    }),
    switchRow(store, 'postFxEnabled', {
      label: text.postFx,
      focus: 'post-fx',
      tip: deferredTip(text.postFxTip),
    }),
    switchRow(store, 'occlusionFill', {
      label: text.occlusionFill,
      focus: 'occlusionFill',
      tip: liveTip(text.occlusionFillTip),
    }),
    switchRow(store, 'occlusionOutline', {
      label: text.occlusionOutline,
      focus: 'occlusionOutline',
      tip: liveTip(text.occlusionOutlineTip),
    }),
    settingsHeading(text.accessibilityHeading),
    settingRow(text.teamColorStrength, teamColours, { tip: liveTip(text.teamColorStrengthTip) }),
    settingRow(text.colorBlindFilter, colorBlindFilter.root, { tip: liveTip(text.colorBlindFilterTip) }),
  ];
}
