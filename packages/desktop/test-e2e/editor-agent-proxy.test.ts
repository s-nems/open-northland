import assert from 'node:assert/strict';
import { type ChildProcessWithoutNullStreams, execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { strFromU8, unzipSync } from 'fflate';
import type { ElectronApplication } from 'playwright';
import { expect, test } from 'vitest';
import { CLAUDE_BUNDLE_NAME } from '../src/editor-agent/claude-desktop/bundle.js';
import { EDITOR_AGENT_PROFILE_ENV } from '../src/editor-agent/claude-desktop/proxy.js';
import { EDITOR_AGENT_SETTINGS_FILE, EDITOR_AGENT_SETTINGS_VERSION } from '../src/editor-agent/settings.js';
import { ORIGINAL_GAME_CHECK_ENV } from '../src/original-game/detect.js';
import { launchShell, MENU, openProfile, unexpectedConsoleError } from './launch.js';

const MAP = 'magiczny_las';
const OPEN_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 300_000;
const LEGACY = '2025-11-25';
const BUTTON = '.editor-top__agent';
const SAVE = '.editor-agent__save';

/** A port nothing listens on now, which the profile names as the server's. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });

type Json = Record<string, unknown>;

/** The proxy at `entry` as Claude Desktop runs it, on `profile`; answers come back by request id. */
function startProxy(entry: string, profile: string) {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [entry], {
    env: { ...process.env, [EDITOR_AGENT_PROFILE_ENV]: profile },
  });
  const waiting = new Map<number, (answer: Json) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const answer = JSON.parse(line) as Json;
    if (typeof answer.id === 'number') waiting.get(answer.id)?.(answer);
  });
  return {
    child,
    ask: (message: Json & { id: number }): Promise<Json> =>
      new Promise((resolve) => {
        waiting.set(message.id, resolve);
        child.stdin.write(`${JSON.stringify(message)}\n`);
      }),
  };
}

const callText = (answer: Json): string =>
  ((answer.result as { content?: { text?: string }[] } | undefined)?.content?.[0]?.text ?? '').trim();

test('the Claude Desktop extension the editor saves runs a proxy that reaches the open map', {
  timeout: TEST_TIMEOUT_MS,
}, async () => {
  const profile = await openProfile('northland-desktop-agent-proxy-');
  const port = await freePort();
  await writeFile(
    join(profile, EDITOR_AGENT_SETTINGS_FILE),
    JSON.stringify({ version: EDITOR_AGENT_SETTINGS_VERSION, enabled: true, port }),
  );
  const saved = join(profile, 'saved', CLAUDE_BUNDLE_NAME);
  const unpacked = join(profile, 'unpacked');
  const errors: string[] = [];
  let desktop: ElectronApplication | undefined;
  let proxy: ReturnType<typeof startProxy> | undefined;
  try {
    desktop = await launchShell(profile, { [ORIGINAL_GAME_CHECK_ENV]: '0' });
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (unexpectedConsoleError(message)) errors.push(message.text());
    });
    await page.goto(`${MENU}&editor=${MAP}&stage=rules`);
    await page.waitForFunction(
      () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );

    await mkdir(dirname(saved), { recursive: true });
    await desktop.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
    }, saved);
    await page.locator(`${BUTTON}[data-state="on"]`).click();
    await page.locator(SAVE).click();
    await page.locator('.editor-agent__saved', { hasText: CLAUDE_BUNDLE_NAME }).waitFor();
    // The page asks to see the file; only the shell knows where it is.
    await desktop.evaluate(({ shell }) => {
      const shown: string[] = [];
      Object.assign(globalThis, { shownInFolder: shown });
      shell.showItemInFolder = (path) => {
        shown.push(path);
      };
    });
    await page.locator('.editor-agent__reveal').click();
    const shell = desktop;
    await expect.poll(() => shell.evaluate(() => Reflect.get(globalThis, 'shownInFolder'))).toEqual([saved]);

    // The system's unzip reads every entry back whole (Windows ships none).
    if (process.platform !== 'win32') execFileSync('unzip', ['-tq', saved]);
    const files = unzipSync(await readFile(saved));
    const manifestBytes = files['manifest.json'];
    assert.ok(manifestBytes !== undefined, 'the bundle carries its manifest');
    const manifest = JSON.parse(strFromU8(manifestBytes));
    for (const [name, bytes] of Object.entries(files)) {
      await mkdir(dirname(join(unpacked, name)), { recursive: true });
      await writeFile(join(unpacked, name), bytes);
    }
    proxy = startProxy(join(unpacked, manifest.server.entry_point), profile);
    const opened = await proxy.ask({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: 'e2e', version: '1' } },
    });
    assert.deepEqual((opened.result as Json).serverInfo, { name: manifest.name, version: manifest.version });
    const overview = await proxy.ask({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'get_map_overview', arguments: {} },
    });
    assert.equal((overview.result as Json).isError, false);
    assert.match(callText(overview), /^map ".+" \| scope main/);

    // Leaving the editor stops the server, and the proxy says how to bring it back.
    await page.goto(MENU);
    await page.locator('[data-nav-id="newGame"]').waitFor({ timeout: OPEN_TIMEOUT_MS });
    const stopped = await proxy.ask({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_map_overview', arguments: {} },
    });
    assert.equal((stopped.result as Json).isError, true);
    assert.match(callText(stopped), /^gameNotRunning /);
    assert.deepEqual(errors, []);
  } finally {
    proxy?.child.kill();
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
