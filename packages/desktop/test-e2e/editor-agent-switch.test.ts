import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { EDITOR_AGENT_SETTINGS_FILE, EDITOR_AGENT_SETTINGS_VERSION } from '../src/editor-agent/settings.js';
import { DEFAULT_AGENT_PORT, EDITOR_AGENT_PORT_ENV } from '../src/editor-agent/switch.js';
import { ORIGINAL_GAME_CHECK_ENV } from '../src/original-game/detect.js';
import { launchShell, MENU, openProfile, unexpectedConsoleError } from './launch.js';

const MAP = 'magiczny_las';
const OPEN_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 300_000;
const LEGACY = '2025-11-25';
const BUTTON = '.editor-top__agent';
const SWITCH = '.editor-agent__panel input[role="switch"]';
const MENU_ITEM = '[data-nav-id="newGame"]';
const EDITOR_MENU = '.editor-top__menu';
const LEAVE = '.on-system-menu__quit';
const POLL_MS = 100;

/** A port nothing listens on now, which the run names as the server's first port. */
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

/** The tools the server lists, or null when nothing answers at `port`. */
async function listedTools(port: number): Promise<readonly string[] | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-protocol-version': LEGACY },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const body = (await response.json()) as { result?: { tools?: { name: string }[] } };
    return body.result?.tools?.map((tool) => tool.name) ?? [];
  } catch {
    return null;
  }
}

/** Polls `check` until it holds, for up to `STEP_TIMEOUT_MS`. */
async function until(what: string, check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** The shell on `profile` at the main menu, its errors gathered into `errors`. */
async function launchToMenu(
  profile: string,
  port: number,
  errors: string[],
): Promise<{ desktop: ElectronApplication; page: Page }> {
  const desktop = await launchShell(profile, {
    [ORIGINAL_GAME_CHECK_ENV]: '0',
    [EDITOR_AGENT_PORT_ENV]: String(port),
  });
  const page = await desktop.firstWindow();
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (unexpectedConsoleError(message)) errors.push(message.text());
  });
  await page.goto(MENU);
  await page.locator(MENU_ITEM).waitFor({ timeout: OPEN_TIMEOUT_MS });
  return { desktop, page };
}

async function openMap(page: Page): Promise<void> {
  await page.goto(`${MENU}&editor=${MAP}&stage=rules`);
  await page.waitForFunction(
    () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
}

/** Leaves the editor for the main menu by its own menu, inside the same document. */
async function leaveToMenu(page: Page): Promise<void> {
  await page.locator(EDITOR_MENU).click();
  await page.locator(LEAVE).click();
  await page.locator(MENU_ITEM).waitFor({ timeout: OPEN_TIMEOUT_MS });
}

test("the editor's AI switch serves only while a map is open in the editor and is remembered across a launch", {
  timeout: TEST_TIMEOUT_MS,
}, async () => {
  const profile = await openProfile('northland-desktop-agent-switch-');
  const port = await freePort();
  const errors: string[] = [];
  const closed = async (): Promise<boolean> => (await listedTools(port)) === null;
  let desktop: ElectronApplication | undefined;
  try {
    const first = await launchToMenu(profile, port, errors);
    desktop = first.desktop;
    await openMap(first.page);
    // A fresh profile starts off, its port closed; the button names its state.
    await first.page.locator(`${BUTTON}[data-state="off"]`).waitFor();
    assert.match((await first.page.locator(BUTTON).getAttribute('aria-label')) ?? '', /: off$/);
    assert.ok(await closed());

    await first.page.locator(BUTTON).click();
    await first.page.locator(SWITCH).click();
    await first.page.locator(`${BUTTON}[data-state="on"]`).waitFor();
    assert.ok(await first.page.locator(SWITCH).isChecked());
    const address = `http://127.0.0.1:${port}/mcp`;
    await first.page.locator('.editor-agent__text', { hasText: address }).first().waitFor();
    assert.ok((await listedTools(port))?.includes('apply_edits'), 'the server lists the tools once on');
    await first.page.locator(BUTTON).click();

    await leaveToMenu(first.page);
    await until('leaving the editor closes the port', closed);
    await openMap(first.page);
    await first.page.locator(`${BUTTON}[data-state="on"]`).waitFor();
    assert.ok(
      (await listedTools(port))?.includes('read_script'),
      'a map opened again serves without touching the switch',
    );

    await desktop.close();
    desktop = undefined;
    assert.ok(await closed(), 'the quit lets the port go');

    const second = await launchToMenu(profile, port, errors);
    desktop = second.desktop;
    const status = await second.page.evaluate(() => window.desktop?.editorAgent?.status());
    assert.deepEqual({ enabled: status?.enabled, port: status?.port }, { enabled: true, port: null });
    assert.ok(await closed(), 'a remembered switch starts nothing in the menu');
    await openMap(second.page);
    await second.page.locator(`${BUTTON}[data-state="on"]`).waitFor();
    assert.ok(
      (await listedTools(port))?.includes('get_map_overview'),
      'a remembered switch serves once the editor opens a map',
    );

    await second.page.locator(BUTTON).click();
    await second.page.locator(SWITCH).click();
    await second.page.locator(`${BUTTON}[data-state="off"]`).waitFor();
    assert.ok(await closed(), 'switched off, the port is closed');
    // The player's choice is remembered; the port the environment named is not.
    const saved = JSON.parse(await readFile(join(profile, EDITOR_AGENT_SETTINGS_FILE), 'utf8'));
    assert.deepEqual(saved, {
      version: EDITOR_AGENT_SETTINGS_VERSION,
      enabled: false,
      port: DEFAULT_AGENT_PORT,
    });
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
