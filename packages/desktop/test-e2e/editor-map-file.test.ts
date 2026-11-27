import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { launchShell, START_URL } from './launch.js';

const MAP = 'magiczny_las';
const PAGE = `${START_URL}&lang=eng&sound=off&fullscreen=off`;
const OPEN_TIMEOUT_MS = 120_000;

interface StoredRecord {
  readonly mapId: string;
  readonly source: string;
}

test('saves a map to a file through the shell’s save dialog and reads it back as a copy through its open dialog', {
  timeout: 360_000,
}, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'on-desktop-map-file-'));
  const file = join(profile, 'chosen', 'Magic forest.zip');
  let desktop: ElectronApplication | undefined;
  const errors: string[] = [];
  const records = (page: Page): Promise<StoredRecord[]> =>
    page.evaluate(async () => ((await window.desktop?.maps?.list()) ?? []) as StoredRecord[]);
  try {
    desktop = await launchShell(profile, { ON_ORIGINAL_GAME_CHECK: '0' });
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(`${PAGE}&editor=${MAP}`);
    await page.waitForFunction(
      () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    // The copy goes into the library first, so its card offers its file.
    await page.keyboard.press('Control+s');
    const mapId = String(
      await (
        await page.waitForFunction(() => {
          const saver = window.__opennorthlandEditor?.saver;
          return saver?.status === 'saved' && saver.stored ? saver.mapId : false;
        })
      ).jsonValue(),
    );

    // Playwright cannot drive the native dialogs, so the main process answers them.
    await mkdir(dirname(file), { recursive: true });
    await desktop.evaluate(({ dialog }, chosen) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: chosen,
      })) as typeof dialog.showSaveDialog;
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [chosen],
      })) as typeof dialog.showOpenDialog;
    }, file);
    await page.locator('.editor-top__library').click();
    const card = (id: string) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
    await card(mapId).getByRole('button', { name: 'Save to file' }).click();
    await page
      .locator('.editor-library .editor-toast', { hasText: 'Saved the file "Magic forest.zip".' })
      .waitFor();
    const names = Object.keys(unzipSync(new Uint8Array(await readFile(file))));
    assert.ok(names.includes(`${mapId}.meta.json`), 'the file holds the map’s meta document');
    assert.ok(
      names.every((name) => name.startsWith(`${mapId}.`)),
      'the file holds nothing but the map’s own files',
    );

    await page.locator('.editor-library__load').click();
    await page.locator('.editor-library .editor-toast', { hasText: 'Loaded the map as' }).waitFor({
      timeout: OPEN_TIMEOUT_MS,
    });
    const stored = await records(page);
    const copies = stored.filter((record) => record.source === 'editor');
    assert.equal(copies.length, 2, 'the library holds the map and the copy read from its file');
    const copyId = copies.find((record) => record.mapId !== mapId)?.mapId;
    assert.ok(copyId !== undefined);
    await card(copyId).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
