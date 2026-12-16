import {
  BUS_PREVIEWS,
  MUSIC_SOURCES,
  type MusicSource,
  type SoundBus,
  UNIT_RESPONSE_MODES,
  type UnitResponses,
  VOLUME_CHANNELS,
  VOLUME_MAX,
  type VolumeChannel,
} from '@open-northland/audio';
import { SOUND_QUALITIES, type SoundQuality } from '@open-northland/data';
import { LOCALE_CODES, type Locale, messages } from '@open-northland/i18n';
import { recommendedSettings } from '../graphics/startup.js';
import {
  defaultDisplayMode,
  enterFullscreen,
  isFullscreen,
  leaveFullscreen,
  onFullscreenChange,
} from '../platform/fullscreen.js';
import { desktopOriginalGame } from '../platform/original-game-check.js';
import {
  readOnlyValue,
  segControl,
  settingRow,
  settingsHeading,
  sliderControl,
  togglePill,
} from './controls.js';
import { createControlsTab } from './controls-tab.js';
import { createSettingsDisplayMode, type DisplayMode } from './display-mode.js';
import { graphicsSettingsRows } from './graphics-tab.js';
import { type MenuSettings, SCROLL_SPEED_MAX, SCROLL_SPEED_MIN } from './store.js';

export type SettingsTab = 'graphics' | 'audio' | 'gameplay' | 'controls';

export interface SettingsMemory {
  tab: SettingsTab;
}

export interface SettingsPageStore {
  current(): MenuSettings;
  update(patch: Partial<MenuSettings>): Promise<boolean>;
  readonly pinnedUiScale: number | null;
  effectiveUiScaleFor(factor: number): number;
  /** True when boot-owned graphics and language are being edited from a running game. */
  readonly bootOwnedChangesDeferred?: boolean;
  /** The page edits a running game's settings, which adds the choices only a game has: its music. */
  readonly inGame?: boolean;
  /** Play the clip that previews a bus's slider; absent, the sliders have no test button. */
  readonly previewBus?: (bus: SoundBus) => void;
}

export interface SettingsPageHandle {
  readonly el: HTMLElement;
  render(): void;
  suspend(): void;
  dispose(): void;
}

const SETTINGS_TABS: readonly SettingsTab[] = ['graphics', 'audio', 'gameplay', 'controls'];
const LANGUAGE_CHOICES: readonly Locale[] = LOCALE_CODES;
const SCROLL_SPEED_STEP = 0.05;
const VOLUME_MIN = 0;
const VOLUME_STEP = 1;

export function initialSettingsMemory(): SettingsMemory {
  return { tab: 'graphics' };
}

/** What a page shown outside the game leaves out: whole tabs, and rows by the key their control's
 *  focus is kept by (`data-settings-focus`, a segment's without its index), with the line that says
 *  why at the top, read at each render so it follows the language. */
export interface SettingsSubset {
  readonly tabs: readonly SettingsTab[];
  readonly hiddenRows: ReadonlySet<string>;
  /** The settings the rows shown write, the only ones „Przywróć domyślne” sets back. */
  readonly restores: ReadonlySet<keyof MenuSettings>;
  readonly note: () => string;
}

/** What „Przywróć domyślne” writes of `defaults`: all of them, or those `subset` shows. */
function restoredOf(
  defaults: Partial<MenuSettings>,
  subset: SettingsSubset | undefined,
): Partial<MenuSettings> {
  if (subset === undefined) return defaults;
  const restored: Partial<MenuSettings> = {};
  for (const key of subset.restores)
    if (defaults[key] !== undefined) Object.assign(restored, { [key]: defaults[key] });
  return restored;
}

/** Whether `row` holds a control `subset` leaves out. */
function leftOut(row: HTMLElement, subset: SettingsSubset): boolean {
  const key = row.querySelector<HTMLElement>('[data-settings-focus]')?.dataset.settingsFocus;
  return key !== undefined && subset.hiddenRows.has(key.split(':')[0] ?? key);
}

/** `rows` without those `subset` leaves out, and without a heading left over no row. */
function subsetRows(rows: readonly HTMLElement[], subset: SettingsSubset | undefined): HTMLElement[] {
  if (subset === undefined) return [...rows];
  const kept = rows.filter((row) => !leftOut(row, subset));
  const isHeading = (row: HTMLElement | undefined): boolean => row?.tagName === 'H3';
  return kept.filter(
    (row, at) => !isHeading(row) || (kept[at + 1] !== undefined && !isHeading(kept[at + 1])),
  );
}

export function createSettingsPage(opts: {
  readonly settings: SettingsPageStore;
  readonly memory: SettingsMemory;
  readonly signal: AbortSignal;
  readonly onLanguageChange?: () => void;
  /** False while the host keeps the page mounted but hidden; viewport changes then skip re-rendering. */
  readonly visible?: () => boolean;
  readonly hud?: boolean;
  readonly confirmRestore?: () => Promise<boolean>;
  /** What the page leaves out where it is shown outside the game; absent, it shows every setting. */
  readonly subset?: SettingsSubset;
}): SettingsPageHandle {
  const root = document.createElement('div');
  root.className = 'main-menu__settings-page';
  if (opts.hud === true) root.classList.add('on-settings');
  const scope = new AbortController();
  if (opts.signal.aborted) scope.abort();
  else
    opts.signal.addEventListener('abort', () => scope.abort(), {
      once: true,
      signal: scope.signal,
    });

  let renderPanel = (): void => undefined;
  let controls: ReturnType<typeof createControlsTab> | null = null;
  // The shell answers asynchronously; the row shows the stored label until the path arrives.
  let originalGamePath: string | null = null;
  void desktopOriginalGame()
    ?.status()
    .then((status) => {
      originalGamePath = status.path;
      if (root.isConnected && opts.memory.tab === 'gameplay') renderPanel();
    })
    .catch(() => undefined);
  let renderVersion = 0;
  let uiScaleCommit = 0;

  const focusKeyOf = (element: Element | null): string | null =>
    element instanceof HTMLElement ? (element.dataset.settingsFocus ?? null) : null;
  const restoreFocus = (key: string | null): void => {
    if (key === null) return;
    const target = [...root.querySelectorAll<HTMLElement>('[data-settings-focus]')].find(
      (element) => element.dataset.settingsFocus === key,
    );
    target?.focus();
  };
  const markSegment = (root: HTMLElement, prefix: string): void => {
    for (const [index, button] of [...root.querySelectorAll<HTMLButtonElement>('button')].entries()) {
      button.dataset.settingsFocus = `${prefix}:${index}`;
    }
  };
  const liveDisplayMode = (): DisplayMode => (isFullscreen() ? 'fullscreen' : 'window');
  const displayMode = createSettingsDisplayMode({
    current: liveDisplayMode,
    enter: enterFullscreen,
    leave: leaveFullscreen,
    commit: (mode) => opts.settings.update({ displayMode: mode }),
    onSettled: () => {
      if (root.isConnected && opts.memory.tab === 'graphics') render();
    },
  });
  const render = (): void => {
    const focusedKey = focusKeyOf(document.activeElement);
    controls?.disarm();
    renderVersion++;
    const copy = messages().mainMenu;
    const text = copy.settings;

    const nav = document.createElement('nav');
    nav.className = 'main-menu__settings-nav';
    nav.setAttribute('aria-label', copy.screenTitles.settings);
    const panel = document.createElement('div');
    panel.className = 'main-menu__settings-panel';
    const status = document.createElement('p');
    status.className = 'main-menu__settings-status';
    status.setAttribute('role', 'status');

    const tabButtons = new Map<SettingsTab, HTMLButtonElement>();
    const paintTabs = (): void => {
      for (const [id, button] of tabButtons) {
        button.classList.toggle('is-active', id === opts.memory.tab);
        button.setAttribute('aria-pressed', String(id === opts.memory.tab));
      }
    };
    for (const tab of opts.subset?.tabs ?? SETTINGS_TABS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'main-menu__settings-tab';
      button.dataset.settingsFocus = `tab:${tab}`;
      button.textContent = text.tabs[tab];
      button.addEventListener('click', () => {
        opts.memory.tab = tab;
        paintTabs();
        renderPanel();
      });
      tabButtons.set(tab, button);
      nav.append(button);
    }

    const applyUiScale = async (value: number): Promise<void> => {
      const commit = ++uiScaleCommit;
      const startedRenderVersion = renderVersion;
      status.textContent = '';
      const applied = await opts.settings.update({ uiScaleFactor: value });
      if (commit !== uiScaleCommit) return;
      if (applied) {
        if (renderVersion !== startedRenderVersion) render();
        return;
      }
      render();
      const liveStatus = root.querySelector<HTMLElement>('.main-menu__settings-status');
      if (liveStatus !== null) liveStatus.textContent = messages().mainMenu.settings.uiScaleApplyFailed;
    };

    const graphicsRows = (): HTMLElement[] =>
      graphicsSettingsRows(
        opts.settings,
        liveDisplayMode,
        (mode) => displayMode.request(mode),
        applyUiScale,
        markSegment,
      );

    const audioRows = (): HTMLElement[] => {
      const settings = opts.settings.current();
      const sound = togglePill(settings.soundEnabled, (enabled) => {
        void opts.settings.update({ soundEnabled: enabled });
      });
      sound.setAttribute('aria-label', text.soundEnabled);
      sound.dataset.settingsFocus = 'sound-enabled';
      const volumeRow = (channel: VolumeChannel): HTMLDivElement => {
        const label = text.volumes[channel];
        const control = sliderControl(label, {
          min: VOLUME_MIN,
          max: VOLUME_MAX,
          step: VOLUME_STEP,
          value: settings.volumes[channel],
          format: (position) => `${position}%`,
          onCommit: (position) => {
            // Patch from the live settings, so a second slider moved in one render keeps the first.
            const volumes = { ...opts.settings.current().volumes, [channel]: position };
            void opts.settings.update({ volumes });
          },
          live: true,
        });
        const input = control.querySelector<HTMLInputElement>('input');
        if (input !== null) input.dataset.settingsFocus = `${channel}-volume`;
        const tip = channel === 'master' || channel === 'music' ? undefined : text.volumeTips[channel];
        const preview = opts.settings.previewBus;
        if (preview !== undefined) control.append(previewButton(channel, label, preview));
        return settingRow(label, control, tip === undefined ? undefined : { tip });
      };
      // A bus without a clip keeps an invisible button, so every slider ends at the same place.
      const previewButton = (
        channel: VolumeChannel,
        label: string,
        preview: (bus: SoundBus) => void,
      ): HTMLButtonElement => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'main-menu__ghost main-menu__settings-test';
        button.textContent = text.volumeTest;
        if (channel === 'master' || BUS_PREVIEWS[channel] === undefined) {
          button.classList.add('is-placeholder');
          button.tabIndex = -1;
          button.setAttribute('aria-hidden', 'true');
          return button;
        }
        button.setAttribute('aria-label', `${text.volumeTest}: ${label}`);
        button.dataset.settingsFocus = `${channel}-test`;
        button.addEventListener('click', () => preview(channel));
        return button;
      };
      const choice = (
        key: 'soundInBackground' | 'monoSound' | 'jinglesEnabled',
        focus: string,
        tip: string,
      ): HTMLDivElement => {
        const toggle = togglePill(settings[key], (on) => {
          void opts.settings.update({ [key]: on });
        });
        toggle.setAttribute('aria-label', text[key]);
        toggle.dataset.settingsFocus = focus;
        return settingRow(text[key], toggle, { tip });
      };
      const responses = segControl<UnitResponses>(
        UNIT_RESPONSE_MODES.map((mode) => ({ id: mode, label: text.unitResponseModes[mode] })),
        settings.unitResponses,
        (unitResponses) => {
          void opts.settings.update({ unitResponses });
          responses.setActive(unitResponses);
        },
      );
      markSegment(responses.root, 'unit-responses');
      const musicRow = (): HTMLDivElement => {
        const music = segControl<MusicSource>(
          MUSIC_SOURCES.map((source) => ({ id: source, label: text.musicSources[source] })),
          settings.musicSource,
          (musicSource) => {
            void opts.settings.update({ musicSource });
            music.setActive(musicSource);
          },
        );
        markSegment(music.root, 'music-source');
        return settingRow(text.musicSource, music.root, { tip: text.musicSourceTip });
      };
      const quality = segControl<SoundQuality>(
        SOUND_QUALITIES.map((id) => ({ id, label: text.soundQualities[id] })),
        settings.soundQuality,
        (soundQuality) => {
          void opts.settings.update({ soundQuality });
          quality.setActive(soundQuality);
        },
      );
      markSegment(quality.root, 'sound-quality');
      // The engine fetches its banks once, so a game already running keeps the ones it started with.
      const qualityTip =
        opts.settings.bootOwnedChangesDeferred === true
          ? `${text.soundQualityTip} ${text.nextGameTip}`
          : text.soundQualityTip;
      return [
        settingRow(text.soundEnabled, sound),
        choice('soundInBackground', 'sound-in-background', text.soundInBackgroundTip),
        choice('monoSound', 'mono-sound', text.monoSoundTip),
        choice('jinglesEnabled', 'jingles', text.jinglesEnabledTip),
        settingRow(text.unitResponses, responses.root, { tip: text.unitResponsesTip }),
        ...(opts.settings.inGame === true ? [musicRow()] : []),
        settingRow(text.soundQuality, quality.root, { tip: qualityTip }),
        settingsHeading(text.volumeHeading),
        ...VOLUME_CHANNELS.map(volumeRow),
      ];
    };

    const gameplayRows = (): HTMLElement[] => {
      const settings = opts.settings.current();
      const language = segControl(
        LANGUAGE_CHOICES.map((locale) => ({ id: locale, label: text.languageNames[locale] })),
        settings.language,
        (locale) => {
          if (locale === opts.settings.current().language) return;
          void opts.settings.update({ language: locale }).then((applied) => {
            if (!applied) return;
            opts.onLanguageChange?.();
            if (root.isConnected) render();
          });
        },
      );
      markSegment(language.root, 'language');
      const mapTextTranslation = togglePill(settings.mapTextTranslation, (on) => {
        void opts.settings.update({ mapTextTranslation: on });
      });
      mapTextTranslation.setAttribute('aria-label', text.mapTextTranslation);
      mapTextTranslation.dataset.settingsFocus = 'map-text-translation';
      const scrollSpeed = (
        label: string,
        value: number,
        patch: (value: number) => Partial<MenuSettings>,
        focusKey: string,
      ): HTMLDivElement => {
        const control = sliderControl(label, {
          min: SCROLL_SPEED_MIN,
          max: SCROLL_SPEED_MAX,
          step: SCROLL_SPEED_STEP,
          value,
          onCommit: (next) => {
            void opts.settings.update(patch(next));
          },
          live: true,
        });
        const input = control.querySelector<HTMLInputElement>('input');
        if (input !== null) input.dataset.settingsFocus = focusKey;
        return control;
      };
      const edgeScroll = togglePill(settings.edgeScrollEnabled, (edgeScrollEnabled) => {
        void opts.settings.update({ edgeScrollEnabled });
      });
      edgeScroll.setAttribute('aria-label', text.edgeScroll);
      edgeScroll.dataset.settingsFocus = 'edge-scroll';
      const invertDragScroll = togglePill(settings.invertDragScroll, (enabled) => {
        void opts.settings.update({ invertDragScroll: enabled });
      });
      invertDragScroll.setAttribute('aria-label', text.invertDragScroll);
      invertDragScroll.dataset.settingsFocus = 'invert-drag-scroll';
      const noticeToggle = (
        key: 'noticeNewSoldier' | 'noticeAdultMan' | 'noticeAdultWoman',
        focus: string,
      ): HTMLDivElement => {
        const toggle = togglePill(settings[key], (on) => {
          void opts.settings.update({ [key]: on });
        });
        toggle.setAttribute('aria-label', text[key]);
        toggle.dataset.settingsFocus = focus;
        return settingRow(text[key], toggle, { tip: text[`${key}Tip`] });
      };
      const debugTools = togglePill(settings.debugToolsEnabled, (enabled) => {
        void opts.settings.update({ debugToolsEnabled: enabled });
      });
      debugTools.setAttribute('aria-label', text.debugTools);
      debugTools.dataset.settingsFocus = 'debug-tools';
      const autoReports = togglePill(settings.autoErrorReports, (enabled) => {
        void opts.settings.update({ autoErrorReports: enabled });
      });
      autoReports.setAttribute('aria-label', text.autoReports);
      autoReports.dataset.settingsFocus = 'auto-reports';
      return [
        settingRow(
          text.language,
          language.root,
          opts.settings.bootOwnedChangesDeferred === true ? { tip: text.nextGameTip } : undefined,
        ),
        settingRow(text.mapTextTranslation, mapTextTranslation, { tip: text.mapTextTranslationTip }),
        settingsHeading(text.cameraHeading),
        settingRow(
          text.keyboardScrollSpeed,
          scrollSpeed(
            text.keyboardScrollSpeed,
            settings.keyboardScrollSpeed,
            (keyboardScrollSpeed) => ({ keyboardScrollSpeed }),
            'keyboard-scroll-speed',
          ),
        ),
        settingRow(
          text.edgeScrollSpeed,
          scrollSpeed(
            text.edgeScrollSpeed,
            settings.edgeScrollSpeed,
            (edgeScrollSpeed) => ({ edgeScrollSpeed }),
            'edge-scroll-speed',
          ),
        ),
        settingRow(text.edgeScroll, edgeScroll),
        settingRow(
          text.dragScrollSpeed,
          scrollSpeed(
            text.dragScrollSpeed,
            settings.dragScrollSpeed,
            (dragScrollSpeed) => ({ dragScrollSpeed }),
            'drag-scroll-speed',
          ),
        ),
        settingRow(text.invertDragScroll, invertDragScroll, { tip: text.invertDragScrollTip }),
        settingsHeading(text.noticesHeading),
        noticeToggle('noticeNewSoldier', 'notice-new-soldier'),
        noticeToggle('noticeAdultMan', 'notice-adult-man'),
        noticeToggle('noticeAdultWoman', 'notice-adult-woman'),
        settingsHeading(text.debugHeading),
        settingRow(text.debugTools, debugTools, { tip: text.debugToolsTip }),
        settingRow(text.autoReports, autoReports, { tip: text.autoReportsTip }),
        settingRow(
          text.originalGame,
          readOnlyValue(
            originalGamePath ??
              settings.originalGameFolder ??
              settings.originalGameLabel ??
              text.originalGameUnknown,
          ),
          { tip: text.originalGameTip },
        ),
      ];
    };

    controls = createControlsTab({
      current: opts.settings.current,
      update: opts.settings.update,
      settingRow,
      repaintPanel: (focusKey) => {
        renderPanel();
        restoreFocus(focusKey ?? null);
      },
    });
    const rowsFor: Record<SettingsTab, () => HTMLElement[]> = {
      graphics: graphicsRows,
      audio: audioRows,
      gameplay: gameplayRows,
      controls: controls.rows,
    };
    renderPanel = (): void => {
      controls?.disarm();
      const rows = subsetRows(rowsFor[opts.memory.tab](), opts.subset);
      if (opts.hud === true) {
        for (const row of rows) {
          const tip = row.dataset.tip;
          if (tip === undefined) continue;
          row.classList.remove('main-menu__tip-host');
          for (const host of row.querySelectorAll('.main-menu__tip-host')) {
            host.classList.remove('main-menu__tip-host');
          }
          for (const control of row.querySelectorAll('button, input')) {
            const description = control.getAttribute('data-tip') ?? tip;
            // A choice whose tip is its own name would be read out twice.
            if (description !== control.getAttribute('aria-label')) {
              control.setAttribute('aria-description', description);
            }
          }
        }
      }
      panel.replaceChildren(...rows);
      panel.scrollTop = 0;
    };
    paintTabs();
    renderPanel();

    const body = document.createElement('div');
    body.className = 'main-menu__settings-body';
    body.append(nav, panel);

    const foot = document.createElement('div');
    foot.className = 'main-menu__settings-foot';
    const autosave = document.createElement('span');
    autosave.className = 'main-menu__settings-autosave';
    autosave.textContent = text.autosaveNote;
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'main-menu__ghost';
    restore.dataset.settingsFocus = 'restore';
    restore.textContent = text.restoreDefaults;
    restore.addEventListener('click', async () => {
      if (opts.confirmRestore !== undefined && !(await opts.confirmRestore())) return;
      if (scope.signal.aborted) return;
      const displayReset =
        opts.subset === undefined || opts.subset.restores.has('displayMode')
          ? displayMode.reserve(defaultDisplayMode())
          : { apply: () => undefined, cancel: () => undefined };
      const before = opts.settings.current();
      const beforeUiScaleCommit = uiScaleCommit;
      restore.disabled = true;
      // The original-game check is a record of the player's install, and the match presets are the
      // player's own, not preferences to reset.
      const {
        displayMode: _displayMode,
        originalGameVerified: _verified,
        originalGameLabel: _label,
        originalGameFolder: _folder,
        rulePresets: _presets,
        ...defaults
      } = await recommendedSettings();
      restore.disabled = false;
      if (
        scope.signal.aborted ||
        opts.settings.current() !== before ||
        uiScaleCommit !== beforeUiScaleCommit
      ) {
        displayReset.cancel();
        return;
      }
      void opts.settings.update(restoredOf(defaults, opts.subset)).then((applied) => {
        if (!applied) {
          displayReset.cancel();
          render();
          const liveStatus = root.querySelector<HTMLElement>('.main-menu__settings-status');
          if (liveStatus !== null) liveStatus.textContent = messages().mainMenu.settings.restoreFailed;
          return;
        }
        displayReset.apply();
        opts.onLanguageChange?.();
        if (root.isConnected) render();
      });
    });
    foot.append(status, autosave, restore);
    const subset = opts.subset;
    if (subset === undefined) root.replaceChildren(body, foot);
    else {
      const note = document.createElement('p');
      note.className = 'main-menu__settings-subset';
      note.textContent = subset.note();
      root.replaceChildren(note, body, foot);
    }
    restoreFocus(focusedKey);
  };

  const onViewportChange = (): void => {
    if (!root.isConnected || opts.visible?.() === false) return;
    if (opts.memory.tab === 'graphics') render();
  };
  onFullscreenChange(onViewportChange, scope.signal);
  window.addEventListener('resize', onViewportChange, { signal: scope.signal });
  scope.signal.addEventListener('abort', () => controls?.disarm());

  render();
  return { el: root, render, suspend: () => controls?.disarm(), dispose: () => scope.abort() };
}
