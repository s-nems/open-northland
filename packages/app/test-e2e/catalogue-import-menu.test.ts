import { type Browser, chromium, type Page } from 'playwright';
import type { ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startAppDevServer } from './dev-server.js';
import { BROWSER_ARGS, PAST_THE_GATE, seedSettings } from './settings.js';

/** The map catalogue's import panel, in Chromium over the app's dev server: a mouse press moves focus
 *  between its choices, which only a real browser orders against the panel's own focus handling. */

const MENU_QUERY = '?lang=eng&sound=off&fullscreen=off';
/** A cold dev server transforms the whole menu on the first load. */
const SCREEN_TIMEOUT_MS = 90_000;
/** A picker opens in the click's own task, or not at all. */
const PICKER_TIMEOUT_MS = 3_000;

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
let origin = '';

beforeAll(async () => {
  ({ server, origin } = await startAppDevServer());
  // The headless shell never takes the keyboard from a page, so the window switch needs the full build.
  browser = await chromium.launch({ channel: 'chromium', args: BROWSER_ARGS });
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** The menu's page with the import panel open and the file choice focused. */
async function openImportPanel(): Promise<Page> {
  if (browser === undefined) throw new Error('the browser did not launch');
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await seedSettings(context, PAST_THE_GATE);
  const page = await context.newPage();
  await page.goto(`${origin}/${MENU_QUERY}`, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Map catalogue' }).first().click({ timeout: SCREEN_TIMEOUT_MS });
  await page.getByRole('button', { name: 'Load map…' }).click({ timeout: SCREEN_TIMEOUT_MS });
  return page;
}

it('opens the folder picker from the panel that focused the file choice', async () => {
  const page = await openImportPanel();
  const chooser = page.waitForEvent('filechooser', { timeout: PICKER_TIMEOUT_MS }).catch(() => null);
  await page.getByRole('button', { name: 'Load folder', exact: true }).click();
  const picker = await chooser;
  const folderPicker = await picker
    ?.element()
    .evaluate((input) => input instanceof HTMLInputElement && input.webkitdirectory);
  expect(folderPicker).toBe(true);
  await page.context().close();
});

it('keeps the panel open while another window has the keyboard', async () => {
  const page = await openImportPanel();
  // Playwright keeps every page focused unless told otherwise.
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  await (await page.context().newPage()).bringToFront();
  await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
  expect(await page.getByRole('button', { name: 'Load folder', exact: true }).isVisible()).toBe(true);
  await page.context().close();
});

it('leaves Escape to a modal dialog over the screen', async () => {
  const page = await openImportPanel();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    dialog.showModal();
  });
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  expect(await page.getByRole('button', { name: 'Load map…' }).isVisible()).toBe(true);
  await page.context().close();
});
