// The editor smoke's map in the old game's format: a folder of one synthetic map, built in the page
// from the importer's test support and written to a temporary folder, goes in from the first screen's
// „Wczytaj folder” and opens in the editor with „Mapa wczytana”.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { editorReady } from './page.mjs';

/** A conversion of a small map takes a second; a loaded machine takes far longer. */
const LOAD_TIMEOUT_MS = 180_000;
const SUPPORT = resolve(import.meta.dirname, '../../../packages/map-import/test/support/maps.ts');
const MAP_NAME = 'Dolina';
const CONVERTED = 'dialog.editor-dialog[aria-label="Mapa wczytana"]';

/** The files of one plaintext map, each path's bytes as numbers. Runs in the page. */
async function syntheticMap({ support, name }) {
  const maps = await import(support);
  return Object.fromEntries(
    Object.entries(maps.plaintextMap(name)).map(([path, data]) => [
      path,
      Array.from(typeof data === 'string' ? new TextEncoder().encode(data) : data),
    ]),
  );
}

/** From the first screen the page shows, the folder of one old-format map opens in the editor as a map
 *  the library holds. */
export async function openOriginalFolder(page) {
  const folder = await mkdtemp(join(tmpdir(), 'editor-smoke-original-'));
  try {
    const files = await page.evaluate(syntheticMap, { support: `/@fs${SUPPORT}`, name: MAP_NAME });
    for (const [path, bytes] of Object.entries(files)) {
      const at = join(folder, MAP_NAME, path);
      await mkdir(dirname(at), { recursive: true });
      await writeFile(at, Uint8Array.from(bytes));
    }
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.editor-first__foot .editor-library__folder').click(),
    ]);
    await chooser.setFiles(join(folder, MAP_NAME));
    await page.waitForFunction(
      (converted) => window.__opennorthlandEditor !== undefined && document.querySelector(converted) !== null,
      CONVERTED,
      { timeout: LOAD_TIMEOUT_MS },
    );
    await page.waitForFunction(editorReady, null, { timeout: LOAD_TIMEOUT_MS });
    assert.ok(
      await page.evaluate(() => window.__opennorthlandEditor.saver.stored),
      'the converted map is the one the library holds',
    );
    await page.locator(CONVERTED).locator('.editor-dialog__foot .on-button--primary').click();
    await page.locator(CONVERTED).waitFor({ state: 'detached' });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
