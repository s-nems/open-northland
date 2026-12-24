import { access } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  screen,
  shell,
} from 'electron';
import { serveAccount } from '../account/serve.js';
import { CURSOR_CONFINE_AVAILABLE_CHANNEL, SET_CURSOR_CONFINE_CHANNEL } from '../cursor/channels.js';
import { type CursorHold, createCursorConfine, parseConfineMode, rectWithin } from '../cursor/confine.js';
import {
  EDITOR_AGENT_CHANGED_CHANNEL,
  EDITOR_AGENT_EDITOR_OPEN_CHANNEL,
  EDITOR_AGENT_REPLY_CHANNEL,
  EDITOR_AGENT_REVEAL_BUNDLE_CHANNEL,
  EDITOR_AGENT_SAVE_BUNDLE_CHANNEL,
  EDITOR_AGENT_SERVE_CHANNEL,
  EDITOR_AGENT_SET_ENABLED_CHANNEL,
  EDITOR_AGENT_STATUS_CHANNEL,
} from '../editor-agent/channels.js';
import {
  CLAUDE_BUNDLE_EXTENSION,
  CLAUDE_BUNDLE_NAME,
  type ClaudeBundleSave,
  createClaudeBundleSaver,
} from '../editor-agent/claude-desktop/bundle.js';
import type { EditorAgent } from '../editor-agent/server.js';
import type { FaultStore } from '../faults/store.js';
import { watchWindowFaults } from '../faults/watch.js';
import {
  CANCEL_LOCAL_MAP_PICK_CHANNEL,
  COMMIT_MAPS_CHANNEL,
  DROP_LOCAL_MAP_CHANNEL,
  LIST_MAP_VERSIONS_CHANNEL,
  LIST_MAPS_CHANNEL,
  MAP_CLOSED_CHANNEL,
  MAPS_PORT_CHANNEL,
  PICK_LOCAL_MAP_CHANNEL,
  PUT_MAP_VERSION_CHANNEL,
  READ_MAP_CHANNEL,
  READ_MAP_FILE_CHANNEL,
  READ_MAP_SOURCE_CHANNEL,
  READ_MAP_VERSION_CHANNEL,
  REMOVE_MAP_VERSION_CHANNEL,
  SAVE_MAP_FILE_CHANNEL,
  SCAN_MAPS_FOLDER_CHANNEL,
  SHOW_MAPS_FOLDER_CHANNEL,
  SHOW_UNREADABLE_MAPS_CHANNEL,
  UNPACK_MAP_CHANNEL,
  UNREADABLE_MAPS_CHANNEL,
} from '../maps/channels.js';
import { createShellMapStores } from '../maps/combined.js';
import { createLocalMapPicker } from '../maps/local-input.js';
import { createMapFileSaver, writeWhole } from '../maps/map-file.js';
import { serveMapPort } from '../maps/port.js';
import { ORIGINAL_GAME_STATUS_CHANNEL, PICK_ORIGINAL_GAME_CHANNEL } from '../original-game/channels.js';
import {
  folderPickProperties,
  type OriginalGamePick,
  type OriginalGameRecord,
  originalGameStatus,
  pickOriginalGame,
} from '../original-game/gate.js';
import { externalPageUrl, isAppUrl } from '../protocol/routing.js';
import { isFullscreenChord, isGameSender, maximizedAfter, setFullScreen } from './control.js';
import {
  FULLSCREEN_CHANGED_CHANNEL,
  IS_FULLSCREEN_CHANNEL,
  SET_FULLSCREEN_CHANNEL,
} from './fullscreen-channels.js';
import { leavePromptFor } from './leave-prompt.js';
import {
  placeWindow,
  readWindowState,
  startupWindowState,
  WINDOW_STATE_VERSION,
  writeWindowState,
} from './state.js';

/** Button order of the leave dialog; staying is the default and what Escape picks. */
const LEAVE_BUTTON = 0;
const STAY_BUTTON = 1;

export interface WindowSetup {
  readonly statePath: string;
  /** Electron's `userData`, the profile the map stores keep their folders in. */
  readonly userData: string;
  /** The first page, the game URL with any override the environment set. */
  readonly startUrl: string;
  readonly originalGame: OriginalGameRecord;
  readonly faults: FaultStore;
  /** Null where the shell cannot or should not hold the cursor inside the window. */
  readonly cursorHold: CursorHold | null;
  /** The editor agent, whose server's calls the page serves and whose switch the page sets. */
  readonly editorAgent: EditorAgent;
  readonly account: DesktopAccount;
}

export function createWindow({
  statePath,
  userData,
  startUrl,
  originalGame,
  faults,
  cursorHold,
  editorAgent,
  account,
}: WindowSetup): BrowserWindow {
  const state = startupWindowState(
    readWindowState(statePath),
    app.isPackaged || process.env.ON_DESKTOP_RESTORE_WINDOW === '1',
  );
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const win = new BrowserWindow({
    ...placeWindow(state.bounds, workAreas, screen.getPrimaryDisplay().workArea),
    show: false,
    backgroundColor: '#1d1a15',
    webPreferences: {
      // scripts/bundle.mjs emits preload.cjs beside main.cjs.
      preload: join(__dirname, 'preload.cjs'),
      // The session advances on animation frames even while the game is minimized.
      backgroundThrottling: false,
      // Electron 43 defaults, pinned so a future option edit can't silently regress them.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  let revealed = false;
  // A page that fails to load never becomes ready to show, and the window must not stay hidden.
  const reveal = (): void => {
    if (revealed) return;
    revealed = true;
    if (state.maximized) win.maximize();
    win.show();
    if (state.fullscreen) win.setFullScreen(true);
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-fail-load', reveal);
  let maximized = state.maximized;
  win.on('maximize', () => {
    maximized = maximizedAfter(maximized, 'maximize', win.isFullScreen());
  });
  win.on('unmaximize', () => {
    maximized = maximizedAfter(maximized, 'unmaximize', win.isFullScreen());
  });
  win.on('close', () => {
    try {
      writeWindowState(statePath, {
        version: WINDOW_STATE_VERSION,
        fullscreen: win.isFullScreen(),
        maximized,
        bounds: win.getNormalBounds(),
      });
    } catch {
      // Best effort: a missing or damaged file reopens the first-run window.
    }
  });

  const fromGame = (event: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    isGameSender(event.sender === win.webContents, event.senderFrame?.url);
  ipcMain.on(IS_FULLSCREEN_CHANNEL, (event) => {
    event.returnValue = fromGame(event) && win.isFullScreen();
  });
  ipcMain.handle(SET_FULLSCREEN_CHANNEL, (event, active: unknown) => {
    if (!fromGame(event) || typeof active !== 'boolean') return undefined;
    return setFullScreen(win, active);
  });
  ipcMain.on(CURSOR_CONFINE_AVAILABLE_CHANNEL, (event) => {
    event.returnValue = fromGame(event) && cursorHold !== null;
  });
  if (cursorHold !== null) {
    const confine = createCursorConfine(
      {
        isFocused: () => win.isFocused(),
        isFullScreen: () => win.isFullScreen(),
        holdRect: () => {
          const bounds = win.getBounds();
          const display = screen.getDisplayMatching(bounds);
          // A maximized window's frame reaches past its work area, over the taskbar and the next display.
          const held = win.isFullScreen()
            ? rectWithin(bounds, display.bounds)
            : win.isMaximized()
              ? rectWithin(bounds, display.workArea)
              : bounds;
          // Windows clips in physical pixels; macOS cursor calls take the points Electron reports.
          return process.platform === 'win32' ? screen.dipToScreenRect(win, held) : held;
        },
      },
      cursorHold,
    );
    ipcMain.handle(SET_CURSOR_CONFINE_CHANNEL, (event, value: unknown) => {
      const mode = parseConfineMode(value);
      if (fromGame(event) && mode !== null) confine.setMode(mode);
    });
    win.on('focus', confine.sync);
    win.on('blur', confine.sync);
    win.on('enter-full-screen', confine.sync);
    win.on('leave-full-screen', confine.sync);
    win.on('will-move', confine.frameDragStarted);
    win.on('will-resize', confine.frameDragStarted);
    win.on('closed', confine.dispose);
  }
  ipcMain.handle(ORIGINAL_GAME_STATUS_CHANNEL, (event) =>
    fromGame(event) ? originalGameStatus(originalGame) : undefined,
  );
  // One dialog at a time: a second invoke while it is open shares its answer.
  let picking: Promise<OriginalGamePick> | null = null;
  ipcMain.handle(PICK_ORIGINAL_GAME_CHANNEL, (event) => {
    if (!fromGame(event)) return undefined;
    picking ??= pickOriginalGame(originalGame, async () => {
      const picked = await dialog.showOpenDialog(win, {
        properties: folderPickProperties(process.platform),
      });
      return picked.canceled ? undefined : picked.filePaths[0];
    }).finally(() => {
      picking = null;
    });
    return picking;
  });
  const { maps, versions, authors } = createShellMapStores(userData, (path) => shell.trashItem(path));
  const localPicker = createLocalMapPicker(async (kind) => {
    const selected = await dialog.showOpenDialog(win, {
      properties: kind === 'folder' ? ['openDirectory', 'dontAddToRecent'] : ['openFile', 'dontAddToRecent'],
      ...(kind === 'folder'
        ? {}
        : { filters: [{ name: 'Maps', extensions: ['zip', 'rar', 'c2m', 'exe', 'dat'] }] }),
    });
    return selected.canceled ? undefined : selected.filePaths[0];
  });
  win.on('closed', () => localPicker.cancel());
  ipcMain.handle(DROP_LOCAL_MAP_CHANNEL, (event, path: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return localPicker.drop(path);
  });
  ipcMain.handle(PICK_LOCAL_MAP_CHANNEL, (event, kind: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return localPicker.pick(kind);
  });
  const saveMapFile = createMapFileSaver(async (name) => {
    const chosen = await dialog.showSaveDialog(win, {
      defaultPath: name,
      // The dialog keeps the ending the page offered, a map's or a fragment's.
      filters: [{ name: 'Maps', extensions: [extname(name).slice(1)] }],
      properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent'],
    });
    return chosen.canceled ? undefined : chosen.filePath;
  });
  ipcMain.handle(SAVE_MAP_FILE_CHANNEL, (event, name: unknown, bytes: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return saveMapFile(name, bytes);
  });
  ipcMain.handle(CANCEL_LOCAL_MAP_PICK_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    localPicker.cancel();
  });
  ipcMain.handle(READ_MAP_SOURCE_CHANNEL, (event, entryId: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.readSource(entryId);
  });
  ipcMain.handle(LIST_MAPS_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.list();
  });
  ipcMain.handle(READ_MAP_CHANNEL, (event, mapId: unknown, part: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.readMap(mapId, part);
  });
  ipcMain.handle(READ_MAP_FILE_CHANNEL, (event, mapId: unknown, suffix: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.readFile(mapId, suffix);
  });
  ipcMain.handle(COMMIT_MAPS_CHANNEL, (event, drop: unknown, put: unknown, sources: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.commit(drop, put, sources);
  });
  ipcMain.handle(LIST_MAP_VERSIONS_CHANNEL, (event, mapId: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return versions.listVersions(mapId);
  });
  ipcMain.handle(
    PUT_MAP_VERSION_CHANNEL,
    (event, mapId: unknown, kind: unknown, zip: unknown, madeAt: unknown) => {
      if (!fromGame(event)) throw new Error('Refused');
      return versions.putVersion(mapId, kind, zip, madeAt);
    },
  );
  ipcMain.handle(READ_MAP_VERSION_CHANNEL, (event, mapId: unknown, name: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return versions.readVersion(mapId, name);
  });
  ipcMain.handle(REMOVE_MAP_VERSION_CHANNEL, (event, mapId: unknown, name: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return versions.removeVersion(mapId, name);
  });
  ipcMain.handle(UNREADABLE_MAPS_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    return maps.unreadableCopies();
  });
  ipcMain.handle(SHOW_UNREADABLE_MAPS_CHANNEL, async (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    const failure = await shell.openPath(maps.folder);
    if (failure !== '') throw new Error(failure);
  });
  ipcMain.handle(SHOW_MAPS_FOLDER_CHANNEL, async (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    const failure = await shell.openPath(await authors.shownFolder());
    if (failure !== '') throw new Error(failure);
  });
  ipcMain.handle(SCAN_MAPS_FOLDER_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    return authors.rescan();
  });
  ipcMain.handle(UNPACK_MAP_CHANNEL, (event, mapId: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return authors.unpack(mapId);
  });
  ipcMain.handle(MAP_CLOSED_CHANNEL, (event, mapId: unknown) => {
    if (!fromGame(event)) throw new Error('Refused');
    return authors.renameAfterTitle(mapId);
  });
  ipcMain.on(MAPS_PORT_CHANNEL, (event) => {
    const [port] = event.ports;
    if (fromGame(event) && port !== undefined) serveMapPort(port, { maps, versions });
  });
  serveAccount(ipcMain, fromGame, account);
  const { bridge, lifetime } = editorAgent;
  ipcMain.handle(EDITOR_AGENT_STATUS_CHANNEL, (event) => (fromGame(event) ? lifetime.status() : undefined));
  ipcMain.handle(EDITOR_AGENT_SET_ENABLED_CHANNEL, (event, on: unknown) =>
    fromGame(event) && typeof on === 'boolean' ? lifetime.setEnabled(on) : undefined,
  );
  const stopTelling = lifetime.subscribe((status) => {
    if (!win.webContents.isDestroyed()) win.webContents.send(EDITOR_AGENT_CHANGED_CHANNEL, status);
  });
  win.on('closed', stopTelling);
  ipcMain.on(EDITOR_AGENT_SERVE_CHANNEL, (event) => {
    if (fromGame(event)) bridge.serve();
  });
  ipcMain.on(EDITOR_AGENT_EDITOR_OPEN_CHANNEL, (event, open: unknown) => {
    if (fromGame(event) && typeof open === 'boolean') void lifetime.setEditorOpen(open);
  });
  const claudeBundle = createClaudeBundleSaver({
    show: async () => {
      const chosen = await dialog.showSaveDialog(win, {
        defaultPath: CLAUDE_BUNDLE_NAME,
        filters: [{ name: 'Claude Desktop extension', extensions: [CLAUDE_BUNDLE_EXTENSION] }],
        properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent'],
      });
      return chosen.canceled ? undefined : chosen.filePath;
    },
    build: () => editorAgent.claudeBundle(),
    write: writeWhole,
    report: (error) =>
      console.error(
        'The Claude Desktop extension was not saved:',
        error instanceof Error ? error.message : error,
      ),
    exists: (path) =>
      access(path).then(
        () => true,
        () => false,
      ),
    reveal: (path) => shell.showItemInFolder(path),
  });
  // One dialog at a time: a second press while it is open shares its answer.
  let savingBundle: Promise<ClaudeBundleSave> | null = null;
  ipcMain.handle(EDITOR_AGENT_SAVE_BUNDLE_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    savingBundle ??= claudeBundle.save().finally(() => {
      savingBundle = null;
    });
    return savingBundle;
  });
  ipcMain.handle(EDITOR_AGENT_REVEAL_BUNDLE_CHANNEL, (event) => {
    if (!fromGame(event)) throw new Error('Refused');
    return claudeBundle.reveal();
  });
  ipcMain.on(EDITOR_AGENT_REPLY_CHANNEL, (event, message: unknown) => {
    if (fromGame(event)) bridge.reply(message);
  });
  // The page that took a call, and its editor, are gone once the main frame commits another document
  // (`did-navigate`) or an error page (`did-fail-load`, which Electron does not emit for an aborted load),
  // it crashes or the window closes. A navigation that `will-navigate` cancels, one answered with no
  // content and one within the page keep the document, which would not announce itself again.
  const pageGone = (): void => {
    bridge.pageGone();
    void lifetime.setEditorOpen(false);
    void account.cancelOutside();
  };
  win.webContents.on('did-navigate', pageGone);
  win.webContents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
    if (isMainFrame) pageGone();
  });
  win.webContents.on('render-process-gone', pageGone);
  win.webContents.on('destroyed', pageGone);
  watchWindowFaults(win, { store: faults, startUrl, fromGame });
  win.on('enter-full-screen', () => win.webContents.send(FULLSCREEN_CHANGED_CHANNEL, true));
  win.on('leave-full-screen', () => win.webContents.send(FULLSCREEN_CHANGED_CHANNEL, false));
  win.webContents.on('before-input-event', (event, input) => {
    if (!isFullscreenChord(input)) return;
    event.preventDefault();
    win.setFullScreen(!win.isFullScreen());
  });

  // The page holds its document while a game runs (`beforeunload`); a shell has no prompt of its own
  // for that, so closing or quitting asks here. Letting the handler through keeps the window open.
  win.webContents.on('will-prevent-unload', (event) => {
    const prompt = leavePromptFor(win.webContents.getURL(), app.getLocale());
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      title: prompt.title,
      message: prompt.message,
      buttons: [prompt.leave, prompt.stay],
      defaultId: STAY_BUTTON,
      cancelId: STAY_BUTTON,
    });
    if (choice === LEAVE_BUTTON) event.preventDefault();
  });

  // A catalogue page link opens in the system browser; the game window never opens another one.
  win.webContents.setWindowOpenHandler(({ url }) => {
    const page = externalPageUrl(url);
    if (page !== null) void shell.openExternal(page);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, target) => {
    if (!isAppUrl(target)) event.preventDefault();
  });
  void win.loadURL(startUrl);
  return win;
}
