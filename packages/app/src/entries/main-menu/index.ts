import { apiBaseUrl, listedMapSources } from '../../content/map-source/index.js';
import { diag } from '../../diag/index.js';
import { messages } from '../../i18n/index.js';
import { type LaunchEntry, swapToEntry } from '../../launch.js';
import { abandonNetworkHandover } from '../../net/handover.js';
import { BRAND_LOGO_STACKED, BRAND_LOGO_STACKED_SIZE } from '../../view/boot/brand-art.js';
import { editorEntry, editorReturnOf } from '../../view/editor-address.js';
import { warmGraphicsInBackground } from '../../view/graphics/shader-warmup.js';
import { touchOnlyDevice } from '../../view/platform/device-notice.js';
import { bindDisplayMode } from '../../view/platform/fullscreen.js';
import { servedByBrowser } from '../../view/platform/host.js';
import { originalGameCheckOwed } from '../../view/platform/original-game-check.js';
import { clearPendingLoad } from '../../view/runtime/save-load/pending-store.js';
import { initialSettingsMemory } from '../../view/settings/page.js';
import type { MenuSettings } from '../../view/settings/store.js';
import { targetSearch } from '../../view/target-search.js';
import { startBackdropRotation } from './backdrops.js';
import { catalogueScreen } from './catalogue/screen.js';
import { initialCatalogueMemory } from './catalogue/view.js';
import { creditsScreen } from './credits.js';
import { mountFullscreenPrompt } from './fullscreen-prompt.js';
import { knowledgeScreen } from './knowledge.js';
import { lobbyScreen } from './lobby/index.js';
import type { RosterState } from './lobby/roster-state.js';
import { initialMapSelectMemory, lobbyItemOf, type MapSelectItem } from './map-select/model.js';
import { mapSelectScreen } from './map-select/screen.js';
import {
  backTarget,
  deepLinkScreen,
  type MainNavItem,
  type MenuScreen,
  type MountedScreen,
  mainNavFor,
  moveFocus,
  VERSION_LINE,
} from './model.js';
import { startMenuMusic } from './music.js';
import { networkScreen } from './network/index.js';
import type { MenuNews } from './news/model.js';
import { mountNewsPanel } from './news/panel.js';
import { loadMenuNews } from './news/source.js';
import { originalGameGateScreen } from './original-game/gate-screen.js';
import { loadScreen } from './saves/load-screen.js';
import { replaysScreen } from './saves/replays-screen.js';
import { settingsScreen } from './settings/screen.js';
import { adoptStoredSettings, menuSettings, onSettingsChange, updateSettings } from './settings/state.js';

/** Grade layers above the scene, bottom to top; the scene layer itself is built as the backdrop host. */
const OVERLAY_LAYERS = ['tint', 'shade', 'aurora-dusk', 'aurora-blue'] as const;

function navButton(
  item: MainNavItem,
  open: (screen: MenuScreen) => void,
  launch: LaunchEntry,
): HTMLButtonElement {
  const copy = messages().mainMenu;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'main-menu__nav-item';
  button.dataset.navId = item.id;
  const label = document.createElement('span');
  label.textContent = copy.items[item.id];
  button.append(label);
  if (item.kind === 'exit') {
    // Quits without confirmation.
    button.addEventListener('click', () => window.close());
  } else if (item.kind === 'launch') {
    button.addEventListener('click', () => launch(targetSearch(item.entry)));
  } else {
    button.addEventListener('click', () => open(item.id));
  }
  return button;
}

function mainScreen(
  open: (screen: MenuScreen) => void,
  launch: LaunchEntry,
  news: Promise<MenuNews>,
): MountedScreen {
  const copy = messages().mainMenu;
  const screen = document.createElement('div');
  screen.className = 'main-menu__main';
  const home = document.createElement('div');
  home.className = 'main-menu__home';

  const brand = document.createElement('div');
  brand.className = 'main-menu__brand';
  const eyebrow = document.createElement('div');
  eyebrow.className = 'main-menu__eyebrow';
  eyebrow.textContent = copy.eyebrow;
  const logo = document.createElement('h1');
  logo.className = 'main-menu__logo';
  const logoArt = document.createElement('img');
  logoArt.src = BRAND_LOGO_STACKED;
  logoArt.alt = 'Open Northland';
  logoArt.width = BRAND_LOGO_STACKED_SIZE.width;
  logoArt.height = BRAND_LOGO_STACKED_SIZE.height;
  logoArt.decoding = 'async';
  logo.append(logoArt);
  const version = document.createElement('div');
  version.className = 'main-menu__version';
  version.textContent = VERSION_LINE;
  brand.append(eyebrow, logo, version);

  const nav = document.createElement('nav');
  nav.className = 'main-menu__nav';
  for (const item of mainNavFor(servedByBrowser(), touchOnlyDevice()))
    nav.append(navButton(item, open, launch));

  home.append(brand, nav);
  screen.append(home);
  return { element: screen, dispose: mountNewsPanel(screen, news) };
}

export async function renderMainMenu(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<void> {
  // Runs before anything reads the locale or the URL.
  const tribeNames = adoptStoredSettings(params);
  // The graphics programs compile while the player is in the menu, so a map opens without that wait.
  warmGraphicsInBackground();
  // Asked before the first screen; the desktop answers over IPC.
  const gateOwed = originalGameCheckOwed(menuSettings());
  await tribeNames;
  // Owns the handlers this module binds outside `root`, so `closeMenu` releases them in one step.
  const scope = new AbortController();
  // Fetched once per menu: every return to the main screen rebuilds it from this answer.
  const news = loadMenuNews(scope.signal);
  // A graphics change in the settings warms its programs before a map needs them.
  onSettingsChange(warmGraphicsInBackground, scope.signal);
  // Through the menu's own writer, so the settings session it caches stays in step with the store.
  bindDisplayMode(
    params,
    (displayMode) => {
      void updateSettings({ displayMode });
    },
    scope.signal,
  );
  const root = document.createElement('main');
  root.className = 'main-menu';
  // The scene layer hosts the opening still and the rotating ones above it. The menu draws no GL, so
  // the shared canvas stays hidden.
  const sceneLayer = document.createElement('div');
  sceneLayer.className = 'main-menu__scene';
  canvas.hidden = true;
  root.append(sceneLayer);
  for (const layer of OVERLAY_LAYERS) {
    const element = document.createElement('div');
    element.className = `main-menu__${layer}`;
    root.append(element);
  }
  const content = document.createElement('div');
  content.className = 'main-menu__content';
  root.append(content);
  document.body.append(root);
  const applyUiFactor = (settings: MenuSettings): void => {
    root.style.setProperty('--ui-factor', String(settings.uiScaleFactor));
  };
  applyUiFactor(menuSettings());
  onSettingsChange(applyUiFactor, scope.signal);
  void startBackdropRotation(sceneLayer, scope.signal);
  const sound = startMenuMusic(scope.signal);
  const fullscreenPrompt = mountFullscreenPrompt(root, params, scope.signal);
  let disposeScreen = (): void => undefined;
  let screenEscape: (() => boolean) | undefined;

  const closeMenu = (): void => {
    disposeScreen();
    scope.abort();
    root.remove();
    canvas.hidden = false;
  };
  // Set from the click, not from the handover: the entry's module has to download first, and the
  // screens must not start another game or walk back to a different map in the meantime.
  let launching = false;
  const launch: LaunchEntry = (search) => {
    if (launching) return;
    launching = true;
    root.classList.add('is-launching');
    void swapToEntry(search, closeMenu).catch((err: unknown) => {
      // A load that failed before the handover leaves the menu on screen, and it takes input again.
      if (root.isConnected) {
        launching = false;
        root.classList.remove('is-launching');
      }
      // Save bytes the load screen staged for this entry: no boot will claim them now.
      void clearPendingLoad();
      // Likewise a network game's connection, which goes back to the screen that staged it.
      abandonNetworkHandover(err);
      throw err; // installCrashCapture's unhandledrejection hook owns the reporting
    });
  };

  // The way back to the editor a menu opened by „Zagraj” carries, which its lobby's start keeps.
  const editorReturn = editorReturnOf(params);
  let screen: MenuScreen = 'main';
  // Screen state that outlives the screens themselves, so a round trip keeps the filter and seats.
  const mapSelectMemory = initialMapSelectMemory('free');
  const catalogueMemory = initialCatalogueMemory();
  const settingsMemory = initialSettingsMemory();
  const rosters = new Map<string, RosterState>();
  let lobbyMap: MapSelectItem | null = null;
  const openLobby = (item: MapSelectItem): void => {
    lobbyMap = item;
    show('lobby');
  };
  /** The catalogue opens from the main menu and from New Game; back and Esc return to that screen. */
  let catalogueBack: MenuScreen = 'main';
  const backOf = (current: MenuScreen): MenuScreen | null =>
    current === 'catalogue' ? catalogueBack : backTarget(current);
  const screenFor = (next: MenuScreen): MountedScreen => {
    switch (next) {
      case 'main':
        return mainScreen(show, launch, news);
      case 'newGame':
        return mapSelectScreen(show, mapSelectMemory, openLobby, launch, sound.silenceMusic);
      case 'catalogue':
        return catalogueScreen(show, catalogueBack, catalogueMemory, openLobby, (mapId) =>
          launch(targetSearch(editorEntry(mapId))),
        );
      case 'multiplayer':
        return networkScreen(show, launch, params, sound);
      case 'load':
        return loadScreen(show, launch);
      case 'replays':
        return replaysScreen(show, launch);
      case 'lobby':
        // Only `openLobby` leads here, with its map already set.
        return lobbyMap === null
          ? screenFor('newGame')
          : lobbyScreen(lobbyMap, show, rosters, launch, editorReturn);
      case 'settings':
        return settingsScreen(show, settingsMemory, scope.signal, fullscreenPrompt.relabel, sound);
      case 'credits':
        return { element: creditsScreen(show) };
      case 'knowledge':
        return knowledgeScreen(show);
    }
  };
  const show = (next: MenuScreen): void => {
    if (launching) return;
    disposeScreen();
    disposeScreen = (): void => undefined;
    if (next === 'catalogue') catalogueBack = screen === 'newGame' ? 'newGame' : 'main';
    screen = next;
    // The log of a freeze in the menu then says which screen was up, and since when.
    diag.info(
      'menu',
      'screen',
      next === 'lobby' && lobbyMap !== null ? { screen: next, map: lobbyMap.id } : { screen: next },
    );
    root.classList.toggle('is-sub', next !== 'main');
    const mounted = screenFor(next);
    if (mounted.dispose !== undefined) disposeScreen = mounted.dispose;
    screenEscape = mounted.escape;
    content.replaceChildren(mounted.element);
    content.classList.remove('is-entering');
    void content.offsetWidth; // reflow so the crossfade animation restarts
    content.classList.add('is-entering');
    // `replaceChildren` drops focus to <body>; the back link takes it so Esc and Enter keep working.
    // The main screen stays unfocused until an arrow key.
    if (next !== 'main') content.querySelector<HTMLButtonElement>('.main-menu__back')?.focus();
    // The prompt sits outside `content`, so a language change reaches it only from here.
    fullscreenPrompt.relabel();
  };
  const deepLink = deepLinkScreen(params.get('menu'));
  mapSelectMemory.content = deepLink.content;
  // „Zagraj” of the editor opens the lobby on its map; the lobby's way back lists every map, the edited
  // one selected.
  if (editorReturn !== null) {
    mapSelectMemory.filter = 'all';
    mapSelectMemory.selectedId = editorReturn.mapId;
  }
  const openFirst = (): void => {
    if (editorReturn === null) {
      show(deepLink.screen);
      return;
    }
    const mapId = editorReturn.mapId;
    void listedMapSources()
      .catch(() => [])
      .then((sources) => {
        const item = lobbyItemOf(sources, mapId, apiBaseUrl());
        // A map New Game would not start shows there, its row saying why.
        if (item === null) {
          show('newGame');
          return;
        }
        openLobby(item);
        // The author came to play: the keyboard starts on the start, not on the way back.
        const start = content.querySelector<HTMLButtonElement>('.main-menu__lobby-start');
        if (start !== null && !start.disabled) start.focus();
      });
  };
  if (await gateOwed) {
    // The gate stands in for the first screen and darkens like a sub-screen; passing it opens the menu.
    root.classList.add('is-sub');
    content.replaceChildren(originalGameGateScreen(updateSettings, openFirst));
  } else {
    openFirst();
  }

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // Esc inside a non-empty text field is the field's own clear; only an empty field lets it
      // bubble up into back-navigation.
      const field = event.target;
      if (
        field instanceof HTMLInputElement &&
        (field.type === 'search' || field.type === 'text') &&
        field.value !== ''
      )
        return;
      if (screenEscape?.() === true) return;
      const target = backOf(screen);
      if (target !== null) show(target);
      return;
    }
    if (screen !== 'main' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const buttons = [...content.querySelectorAll<HTMLButtonElement>('.main-menu__nav-item')];
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const active = document.activeElement;
    const focused = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1;
    // With nothing focused yet, Down enters at the first interactive item, Up at the last.
    const from = focused >= 0 ? focused : delta === 1 ? -1 : 0;
    buttons[moveFocus(buttons, from, delta)]?.focus();
  };
  window.addEventListener('keydown', onKeydown, { signal: scope.signal });
}
