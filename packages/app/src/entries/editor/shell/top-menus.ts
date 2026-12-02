import type { SubMapId } from '@open-northland/data/map-format';
import { detailModeOf } from '../../../view/graphics/enhancements.js';
import { applyWhenWarmed } from '../../../view/graphics/shader-warmup.js';
import { fillHelp } from '../help/help.js';
import { createLibrary, type Library, type LibraryDeps } from '../library/view.js';
import { createEditorMenu, type EditorMenu } from '../menu/menu.js';
import { createEditorSettings } from '../menu/settings.js';
import { createScopeSwitch, type ScopeSwitch } from '../sub-maps/switch.js';
import type { EditorShellDeps } from './index.js';
import { createPopover, type Popover } from './popover.js';
import type { SaveState } from './save-state.js';
import type { TopBar } from './top-bar.js';
import type { ViewBar } from './view-bar/bar.js';

export interface TopMenusDeps
  extends Pick<
    EditorShellDeps,
    | 'root'
    | 'words'
    | 'renderer'
    | 'camera'
    | 'model'
    | 'saver'
    | 'copyStamp'
    | 'library'
    | 'dialogs'
    | 'onOpen'
    | 'onNew'
    | 'onSettings'
  > {
  /** The main map or the sub-map the view shows, which the scope switch marks. */
  readonly shown: SubMapId | null;
  readonly top: TopBar;
  readonly frame: HTMLElement;
  /** The save state, whose popover is one of the shell's and whose question comes before another map. */
  readonly save: Pick<SaveState, 'popover' | 'leaveAfterAsking'>;
  /** The view bar, whose list of every layer is one of the shell's popovers. */
  readonly viewBar: Pick<ViewBar, 'list' | 'more'>;
  /** „Zagraj” on the open map. */
  readonly play: () => void;
  readonly exportOpenMap: LibraryDeps['exportOpenMap'];
  /** The way out to the game's menu, which asks first about work no save holds. */
  readonly leave: () => void;
  /** Shows the main map or sub-map `subMap` in place of the one shown. */
  readonly showScope: (subMap: SubMapId | null) => void;
  /** „Dodaj mapę podrzędną”. */
  readonly addSubMap: () => void;
  /** The keys of the clean and the see-through view, as the help names them. */
  readonly cleanKey: string;
  readonly seeThroughKey: string;
}

/** The top bar's menus: „Moje mapy”, the help, the editor's menu with the game's settings and the scope
 *  switch; and the shell's popovers, one open at a time. */
export interface TopMenus {
  readonly popovers: readonly Popover[];
  readonly library: Pick<Library, 'shown'>;
  readonly menu: Pick<EditorMenu, 'open' | 'openSettings' | 'isOpen'>;
  readonly scopeSwitch: Pick<ScopeSwitch, 'nameOf'>;
  /** Opens or closes `popover`, closing the others. */
  toggle(popover: Popover): void;
  closePopovers(): void;
  toggleHelp(): void;
  /** „Moje mapy” over the map, which stays open and keeps its history under it. */
  showLibrary(): void;
  dispose(): void;
}

export function createTopMenus(deps: TopMenusDeps): TopMenus {
  const { root, words, top, save } = deps;
  const shell = words.shell;
  const library = createLibrary({
    ...deps.library,
    words,
    scale: () => root.currentScale(),
    openMapId: () => deps.saver.mapId,
    copyStamp: deps.copyStamp,
    open: (mapId) => save.leaveAfterAsking(() => deps.onOpen(mapId)),
    exportOpenMap: deps.exportOpenMap,
    play: (mapId) =>
      mapId === deps.saver.mapId ? deps.play() : save.leaveAfterAsking(() => deps.onOpen(mapId, true)),
    // Another map takes this one's place only after the question a map with unsaved work asks.
    start: {
      newMap: () => deps.dialogs.newMap((request) => save.leaveAfterAsking(() => deps.onNew(request))),
      copyGameMap: () => deps.dialogs.gameMaps((mapId) => save.leaveAfterAsking(() => deps.onOpen(mapId))),
    },
    leave: deps.leave,
    closeLabel: words.library.close,
    closed: () => top.library.focus({ preventScroll: true }),
  });
  const showLibrary = (): void => {
    closePopovers();
    library.show();
  };
  const help = createPopover(deps.frame, top.help, 'editor-help', shell.help);
  fillHelp(help.body, words, deps.cleanKey, deps.seeThroughKey);
  const toggleHelp = (): void => toggle(help);
  // The game's settings as the editor takes them: at once where the view can, else as it is built anew,
  // which the settings page's closing asks for.
  const settings = createEditorSettings(
    {
      uiScale: (scale) => root.setUiScale(scale),
      enhancements: applyWhenWarmed((next) => deps.renderer.setGraphicsEnhancements(next)),
      weather: applyWhenWarmed(
        (shown: boolean) => deps.renderer.setWeatherEnabled(shown),
        (shown) => shown,
      ),
      distantDetail: (full) => deps.renderer.setDetailMode(detailModeOf(full)),
      camera: (input) => deps.camera.setInputSettings(input),
    },
    shell.menu.settingsNote,
  );
  const menu = createEditorMenu({
    words: shell.menu,
    hud: root,
    settings: settings.store,
    subset: settings.subset,
    settingsLeft() {
      if (!settings.takeRebuild()) return;
      // After the task that closed the page, which the view built anew takes up where the menu stood.
      const landing = menu.isOpen() ? { kind: 'menu' as const } : null;
      queueMicrotask(() => deps.onSettings(landing));
    },
    help: () => toggleHelp(),
    leave: deps.leave,
    holdMap: (held) => deps.camera.setSuspended(held),
    home: () => top.menu,
  });
  top.menu.addEventListener('click', () => {
    closePopovers();
    menu.open();
  });
  const scopeSwitch = createScopeSwitch(deps.frame, top.scope, {
    words,
    model: deps.model,
    shown: deps.shown,
    choose: (subMap) => deps.showScope(subMap),
    add: () => deps.addSubMap(),
  });
  const popovers: readonly Popover[] = [save.popover, help, scopeSwitch.popover, deps.viewBar.list];
  top.library.addEventListener('click', showLibrary);
  deps.viewBar.more.addEventListener('click', () => toggle(deps.viewBar.list));
  top.help.addEventListener('click', toggleHelp);
  top.scope.addEventListener('click', () => toggle(scopeSwitch.popover));
  const toggle = (popover: Popover): void => {
    for (const other of popovers) if (other !== popover) other.close();
    popover.toggle();
  };
  function closePopovers(): void {
    for (const popover of popovers) popover.close();
  }
  return {
    popovers,
    library,
    menu,
    scopeSwitch,
    toggle,
    closePopovers,
    toggleHelp,
    showLibrary,
    dispose() {
      library.dispose();
      help.dispose();
      menu.dispose();
      scopeSwitch.dispose();
    },
  };
}
