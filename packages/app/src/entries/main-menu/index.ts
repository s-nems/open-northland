import { editorReturnOf } from '@open-northland/client-shell/address/editor-address';
import { mountMenuBackdrop } from '@open-northland/client-shell/boot/menu-backdrop';
import { bindDisplayMode } from '@open-northland/client-shell/page/fullscreen';
import { originalGameCheckOwed } from '@open-northland/client-shell/page/original-game-check';
import { initialSettingsMemory } from '@open-northland/client-shell/settings/page';
import type { MenuSettings } from '@open-northland/client-shell/settings/store';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { apiBaseUrl, listedMapSources } from '@open-northland/content/map-source/index';
import {
  lobbyItemOf,
  type MapSelectItem,
  mapCategory,
  mapSourceItem,
} from '@open-northland/content/map-source/listing';
import { diag } from '@open-northland/platform/log';
import { RANKED_MATCH_PARAM } from '@open-northland/platform/url-params';
import { warmGraphicsInBackground } from '@open-northland/world-view/graphics/shader-warmup';
import { type LaunchEntry, swapToEntry } from '../../launch.js';
import { abandonNetworkHandover } from '../../net/handover.js';
import { clearPendingLoad } from '../../view/runtime/save-load/pending-store.js';
import { catalogueScreen } from './catalogue/screen.js';
import { initialCatalogueMemory } from './catalogue/view.js';
import { creditsScreen } from './credits.js';
import { holdsText } from './dom.js';
import { homeScreen } from './home/screen.js';
import { walkByArrow } from './home/walk.js';
import { knowledgeScreen } from './knowledge.js';
import { lobbyScreen } from './lobby/index.js';
import { initialLobbyMemory } from './lobby/model.js';
import { initialMapSelectMemory } from './map-select/model.js';
import { mapSelectScreen } from './map-select/screen.js';
import { backTarget, deepLinkScreen, type MenuScreen, type MountedScreen } from './model.js';
import { startMenuMusic } from './music.js';
import { networkScreen } from './network/index.js';
import { reloadedPlace } from './network/reload.js';
import { loadMenuNews } from './news/source.js';
import { originalGameGateScreen } from './original-game/gate-screen.js';
import { openMatchInRanking, openRanking } from './ranked/index.js';
import { loadScreen } from './saves/load-screen.js';
import { replaysScreen } from './saves/replays-screen.js';
import { settingsScreen } from './settings/screen.js';
import { adoptStoredSettings, menuSettings, onSettingsChange, updateSettings } from './settings/state.js';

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
  // The menu draws no GL, so the shared canvas stays hidden.
  canvas.hidden = true;
  mountMenuBackdrop(root, scope.signal);
  const content = document.createElement('div');
  content.className = 'main-menu__content';
  root.append(content);
  document.body.append(root);
  const applyUiFactor = (settings: MenuSettings): void => {
    root.style.setProperty('--ui-factor', String(settings.menuScaleFactor));
  };
  applyUiFactor(menuSettings());
  onSettingsChange(applyUiFactor, scope.signal);
  const sound = startMenuMusic(scope.signal);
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
  const launch: LaunchEntry = (search, onFailed) => {
    if (launching) return;
    launching = true;
    root.classList.add('is-launching');
    void swapToEntry(search, closeMenu).catch((err: unknown) => {
      // A load that failed before the handover leaves the menu on screen, and it takes input again.
      if (root.isConnected) {
        launching = false;
        root.classList.remove('is-launching');
        onFailed?.();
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
  const lobbies = initialLobbyMemory();
  let lobbyMap: MapSelectItem | null = null;
  /** New Game shows the tab of `item` with it selected and nothing filtering it out, for the way back from a
   *  lobby opened elsewhere. */
  const showInNewGame = (item: MapSelectItem): void => {
    const filter = mapCategory(item);
    mapSelectMemory.content = null;
    mapSelectMemory.filter = filter;
    mapSelectMemory.query = '';
    mapSelectMemory.facets = { ...mapSelectMemory.facets, [filter]: {} };
    mapSelectMemory.selectedId = item.id;
  };
  const openLobby = (item: MapSelectItem): void => {
    if (screen !== 'newGame') showInNewGame(item);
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
        return homeScreen({ open: show, launch, news, params });
      case 'newGame':
        return mapSelectScreen({
          open: show,
          memory: mapSelectMemory,
          lobbies,
          openLobby,
          launch,
          silenceMusic: sound.silenceMusic,
          back: editorReturn,
        });
      case 'catalogue':
        return catalogueScreen(show, catalogueBack, catalogueMemory, openLobby, (entry) =>
          launch(targetSearch(entry)),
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
          : lobbyScreen(lobbyMap, show, lobbies, launch, editorReturn);
      case 'settings':
        return settingsScreen(show, settingsMemory, scope.signal, sound);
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
  };
  const deepLink = deepLinkScreen(params.get('menu'));
  mapSelectMemory.content = deepLink.content;
  const openFirst = (): void => {
    if (editorReturn === null) {
      // A player whose page reloaded on a multiplayer server goes back there.
      const reloaded = reloadedPlace();
      show(reloaded === null ? deepLink.screen : 'multiplayer');
      const match = params.get(RANKED_MATCH_PARAM);
      if (params.get('menu') === 'ranking') openRanking({ launch });
      else if (match !== null && reloaded === null) openMatchInRanking(match, { launch });
      return;
    }
    const mapId = editorReturn.mapId;
    void listedMapSources()
      .catch(() => [])
      .then((sources) => {
        const item = lobbyItemOf(sources, mapId, apiBaseUrl());
        // A map New Game would not start shows there, its row saying why.
        if (item === null) {
          const source = sources.find(({ entry }) => entry.id === mapId);
          if (source !== undefined) showInNewGame(mapSourceItem(source, apiBaseUrl()));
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
    // A modal dialog over the screen owns the keys, its closing Escape too.
    if (document.querySelector('dialog[open]') !== null) return;
    if (event.key === 'Escape') {
      if (launching || holdsText(event.target) || screenEscape?.() === true) return;
      const target = backOf(screen);
      if (target !== null) show(target);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (screen === 'main' && walkByArrow(content, event.key)) event.preventDefault();
  };
  window.addEventListener('keydown', onKeydown, { signal: scope.signal });
}
