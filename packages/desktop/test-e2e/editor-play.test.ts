import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { launchShell, START_URL } from './launch.js';

const MAP = 'magiczny_las';
const PAGE = `${START_URL}&lang=eng&sound=off&fullscreen=off`;
/** The stage „Zagraj” is pressed on, which the way back opens again. */
const STAGE = 'rules';
/** The height the test raises one cell to, the highest the editor writes. */
const RAISED_TO = 250;
const OPEN_TIMEOUT_MS = 120_000;
/** Esc presses for the pause menu: the first may close the opening briefing. */
const MENU_TRIES = 6;
const MENU_TRY_MS = 1_500;

const editorOpen = (): boolean =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

test('plays an edited copy from the editor through the shell and comes back to the stage it left', {
  timeout: 360_000,
}, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'on-desktop-editor-play-'));
  let desktop: ElectronApplication | undefined;
  const errors: string[] = [];
  try {
    desktop = await launchShell(profile, { ON_ORIGINAL_GAME_CHECK: '0' });
    const page: Page = await desktop.firstWindow();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(`${PAGE}&editor=${MAP}&stage=${STAGE}`);
    await page.waitForFunction(editorOpen, null, { timeout: OPEN_TIMEOUT_MS });
    const cell = await page.evaluate((height) => {
      const { model, history } = window.__opennorthlandEditor ?? {};
      if (model === undefined || history === undefined) throw new Error('No editor');
      const { width, height: rows } = model.main.terrain;
      const col = Math.floor(width / 2);
      const row = Math.floor(rows / 2);
      const stroke = model.editTerrain(null);
      stroke.set('elevation', row * width + col, height);
      const raised = stroke.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
      if (raised !== null) history.record(raised);
      return { col, row };
    }, RAISED_TO);

    // „Zagraj” saves the copy through the shell and opens the menu's lobby on it.
    await page.locator('.editor-top__play').click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Save and play' }).click();
    await page.locator('.main-menu__lobby').waitFor({ timeout: OPEN_TIMEOUT_MS });
    const records = await page.evaluate(async () => (await window.desktop?.maps?.list()) ?? []);
    assert.equal(records.length, 1, 'the shell holds the saved copy');
    assert.equal(desktop.windows().length, 1, 'the lobby opens in the same window');
    await page.locator('.main-menu__lobby-start').click();
    const lifts = await page.waitForFunction(
      ({ col, row }) => {
        const game = window.__opennorthland;
        if (game === undefined || document.querySelector('.boot-card') !== null) return false;
        const field = game.renderer.elevationField();
        return [field.liftAt(col, row), field.liftAt(col + 8, row + 8)];
      },
      cell,
      { timeout: OPEN_TIMEOUT_MS },
    );
    const [raised, around] = (await lifts.jsonValue()) as [number, number];
    assert.ok(raised > around, `the match shows the raised cell (${raised} over ${around})`);
    assert.equal(desktop.windows().length, 1, 'the match plays in the same window');

    // The pause menu leads back to the editor, on the saved copy and the stage it left.
    const menu = page.locator('.on-system-menu');
    for (let tries = 0; tries < MENU_TRIES && !(await menu.isVisible()); tries++) {
      await page.waitForTimeout(MENU_TRY_MS);
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: 'Back to the editor' }).click();
    await page.waitForFunction(editorOpen, null, { timeout: OPEN_TIMEOUT_MS });
    const back = await page.evaluate(({ col, row }) => {
      const { model, saver } = window.__opennorthlandEditor ?? {};
      if (model === undefined || saver === undefined) throw new Error('No editor');
      const search = new URLSearchParams(window.location.search);
      return {
        mapId: search.get('editor') === saver.mapId,
        stage: search.get('stage'),
        stored: saver.stored,
        raised: model.main.terrain.lanes.elevation[row * model.main.terrain.width + col],
      };
    }, cell);
    assert.deepEqual(back, { mapId: true, stage: STAGE, stored: true, raised: RAISED_TO });
    assert.equal(desktop.windows().length, 1, 'the round trip stays in one window');
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
