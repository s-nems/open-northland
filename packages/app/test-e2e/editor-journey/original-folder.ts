import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Page } from 'playwright';
import { plaintextMap } from '../../../map-import/test/support/maps.js';
import type { JourneyFiles } from './journey.js';
import { editorOpen, OPEN_TIMEOUT_MS, opens, shown } from './page.js';

/** The synthetic map in the old game's format, by the name its texts give it. */
const MAP_NAME = 'Dolina';
const CONVERTED = 'dialog.editor-dialog[aria-label="Mapa wczytana"]';

/** From the first screen, „Wczytaj folder” takes a folder of one old-format map, written under
 *  `scratch`, and the editor opens it as a map the library holds, saying „Mapa wczytana”. */
export async function openOriginalFolder(page: Page, files: JourneyFiles, scratch: string): Promise<void> {
  const folder = join(await mkdtemp(join(scratch, 'original-')), MAP_NAME);
  for (const [path, data] of Object.entries(plaintextMap(MAP_NAME))) {
    const at = join(folder, path);
    await mkdir(dirname(at), { recursive: true });
    await writeFile(at, data);
  }
  await files.open(() => page.locator('.editor-first__foot .editor-library__folder').click(), folder);
  await page.locator(CONVERTED).waitFor({ timeout: OPEN_TIMEOUT_MS });
  await opens(page, editorOpen);
  assert.ok((await page.evaluate(shown)).stored, 'the converted map is the one the library holds');
  await page.locator(CONVERTED).locator('.editor-dialog__foot .on-button--primary').click();
  await page.locator(CONVERTED).waitFor({ state: 'detached' });
}
