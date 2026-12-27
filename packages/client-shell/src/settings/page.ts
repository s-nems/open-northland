import type { SoundBus } from '@open-northland/audio';
import { type Locale, messages } from '@open-northland/i18n';
import { recommendedSettings } from '../graphics/startup.js';
import {
  defaultDisplayMode,
  enterFullscreen,
  isFullscreen,
  leaveFullscreen,
  onFullscreenChange,
} from '../page/fullscreen.js';
import { desktopOriginalGame } from '../page/original-game-check.js';
import { audioSettingsRows } from './audio-tab.js';
import { createControlsTab } from './controls-tab.js';
import { createSettingsDisplayMode, type DisplayMode } from './display-mode.js';
import { gameplaySettingsRows } from './gameplay-tab.js';
import { graphicsSettingsRows } from './graphics-tab.js';
import type { MenuSettings } from './store.js';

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
  /** The page edits a running game's settings: it adds the choice only a game has, its music, and leaves
   *  out the main menu's scale. */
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

/** What „Przywróć domyślne” writes of `defaults`: those `subset` shows, or all of them, in a game without
 *  the menu's scale, which has no row there. */
function restoredOf(
  defaults: Partial<MenuSettings>,
  subset: SettingsSubset | undefined,
  inGame: boolean,
): Partial<MenuSettings> {
  if (subset === undefined) {
    const { menuScaleFactor: _, ...game } = defaults;
    return inGame ? game : defaults;
  }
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
      graphicsSettingsRows(opts.settings, liveDisplayMode, (mode) => displayMode.request(mode), applyUiScale);

    const pickLanguage = (locale: Locale): void => {
      if (locale === opts.settings.current().language) return;
      void opts.settings.update({ language: locale }).then((applied) => {
        if (!applied) return;
        opts.onLanguageChange?.();
        if (root.isConnected) render();
      });
    };

    controls = createControlsTab({
      current: opts.settings.current,
      update: opts.settings.update,
      repaintPanel: (focusKey) => {
        renderPanel();
        restoreFocus(focusKey ?? null);
      },
    });
    const rowsFor: Record<SettingsTab, () => HTMLElement[]> = {
      graphics: graphicsRows,
      audio: () => audioSettingsRows(opts.settings),
      gameplay: () => gameplaySettingsRows(opts.settings, pickLanguage, originalGamePath),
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
      void opts.settings
        .update(restoredOf(defaults, opts.subset, opts.settings.inGame === true))
        .then((applied) => {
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
