import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { apiAddresses, apiBases } from '@open-northland/platform/api-address';
import { app, type BrowserWindow, Menu, net, safeStorage, screen, shell } from 'electron';
import { landingPage } from './account/landing.js';
import { ACCOUNT_FILE, createSessionFile } from './account/session-file.js';
import { createShellAccount } from './account/shell-account.js';
import { applicationMenuTemplate } from './application-menu.js';
import { cursorConfineWanted } from './cursor/confine.js';
import { loadCursorHold } from './cursor/hold.js';
import { EDITOR_AGENT_CALL_CHANNEL } from './editor-agent/channels.js';
import { createEditorAgent } from './editor-agent/server.js';
import { EDITOR_AGENT_SETTINGS_FILE } from './editor-agent/settings.js';
import { createFaultStore } from './faults/store.js';
import { recordProcessFaults } from './faults/watch.js';
import { describeGpuInfo } from './gpu-info.js';
import { moveOlderInstalledStore } from './maps/store-move.js';
import { installCandidates } from './original-game/candidates.js';
import {
  detectInstall,
  hostCandidateEnvironment,
  ORIGINAL_GAME_DIR_ENV,
  originalGameCheckWanted,
  recognizeFolder,
} from './original-game/detect.js';
import { type OriginalGameRecord, rememberDetectedInstall } from './original-game/gate.js';
import {
  ORIGINAL_GAME_STATE_FILE,
  readOriginalGameState,
  writeOriginalGameState,
} from './original-game/state.js';
import { CONTENT_DIR_ENV, faultsRoot, resolveShellRoots } from './paths.js';
import { API_URL_ENV, externalPageUrl, initialGameUrl, SITE_URL_ENV } from './protocol/routing.js';
import { GAME_URL, handleAppProtocol, registerAppScheme } from './protocol/scheme.js';
import { createWindow } from './window/create.js';
import { shellLocaleFor } from './window/leave-prompt.js';
import { WINDOW_STATE_FILE } from './window/state.js';

/** The web app's 512 px icon, from `packages/app/public`, which the Claude Desktop extension shows. */
const APP_ICON_FILE = 'icon-512.png';

// scripts/bundle.mjs emits main.cjs into dist/.
const packageRoot = resolve(__dirname, '..');
const roots = resolveShellRoots({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  repoRoot: resolve(packageRoot, '../..'),
  contentDirOverride: process.env[CONTENT_DIR_ENV],
});

// A dual-GPU laptop otherwise runs the GPU process on the adapter Windows assigns, usually the
// integrated one; a single-GPU machine is unaffected. Whether it took effect shows in the startup GPU
// line and the FPS counter's adapter name (unconfirmed on a dual-GPU Windows machine).
app.commandLine.appendSwitch('force_high_performance_gpu');

// Chromium blocks WebGL for a page's host for two minutes after two lost contexts, and a canvas that
// finds itself blocked never restores. One Direct3D driver reset can cost both, leaving the game black.
// Chromium's GPU process crash limit still ends a loop of resets.
app.disableDomainBlockingFor3DAPIs();

// One window per profile: a second instance would share the IndexedDB the saves live in.
if (app.requestSingleInstanceLock()) {
  registerAppScheme();
  const faults = createFaultStore(faultsRoot(app.getPath('userData')), homedir());
  recordProcessFaults(faults);

  let mainWindow: BrowserWindow | undefined;
  const showGame = (): void => {
    if (mainWindow === undefined || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  };
  app.on('second-instance', showGame);

  void app.whenReady().then(async () => {
    const menu = applicationMenuTemplate(process.platform, app.isPackaged);
    Menu.setApplicationMenu(menu === null ? null : Menu.buildFromTemplate([...menu]));
    const userData = app.getPath('userData');
    await moveOlderInstalledStore(userData);
    handleAppProtocol(roots);
    const originalGamePath = join(userData, ORIGINAL_GAME_STATE_FILE);
    const originalGame: OriginalGameRecord = {
      required: originalGameCheckWanted(app.isPackaged, process.env),
      readState: () => readOriginalGameState(originalGamePath),
      writeState: (state) => writeOriginalGameState(originalGamePath, state),
      recognize: recognizeFolder,
    };
    await rememberDetectedInstall(originalGame, () =>
      detectInstall(process.env[ORIGINAL_GAME_DIR_ENV], () => installCandidates(hostCandidateEnvironment())),
    );
    const editorAgent = createEditorAgent({
      settingsPath: join(userData, EDITOR_AGENT_SETTINGS_FILE),
      env: process.env,
      bundleDir: __dirname,
      iconPath: join(roots.appRoot, APP_ICON_FILE),
      version: app.getVersion(),
      send: (call) => {
        const page = mainWindow?.webContents;
        if (page === undefined || page.isDestroyed()) return false;
        page.send(EDITOR_AGENT_CALL_CHANNEL, call);
        return true;
      },
    });
    const account = createShellAccount({
      servers: apiAddresses(apiBases(process.env[API_URL_ENV])),
      file: createSessionFile(join(userData, ACCOUNT_FILE), safeStorage),
      fetch: (url, init) => net.fetch(url, init),
      async openBrowser(url) {
        const page = externalPageUrl(url);
        if (page === null) throw new Error('the server named no web page to sign in on');
        await shell.openExternal(page);
      },
      showGame() {
        // The browser has the keyboard, and macOS gives it up only to an app that insists.
        app.focus({ steal: true });
        showGame();
      },
      landing: (landing) =>
        landingPage(landing, shellLocaleFor(mainWindow?.webContents.getURL() ?? '', app.getLocale())),
      report: (problem, error) =>
        console.error(`${problem}:`, error instanceof Error ? error.message : error),
    });
    // The quit waits for the server to answer its calls under way and let its port go. The other
    // `will-quit` listeners have run by then, and a second quit would not end the app, so it exits.
    app.on('will-quit', (event) => {
      event.preventDefault();
      void editorAgent.lifetime.close().finally(() => app.exit());
    });
    mainWindow = createWindow({
      statePath: join(userData, WINDOW_STATE_FILE),
      userData,
      startUrl: initialGameUrl(GAME_URL, process.env[API_URL_ENV], process.env[SITE_URL_ENV]),
      originalGame,
      faults,
      cursorHold: cursorConfineWanted(app.isPackaged, process.env)
        ? await loadCursorHold(process.platform, () => screen.getCursorScreenPoint())
        : null,
      editorAgent,
      account,
    });
    app.getGPUInfo('basic').then(
      (info) => console.info(describeGpuInfo(info)),
      () => console.info(describeGpuInfo(null)),
    );
  });
} else {
  app.quit();
}

// Quits on macOS too: a single-window game shell has nothing to reopen from the Dock.
app.on('window-all-closed', () => app.quit());
