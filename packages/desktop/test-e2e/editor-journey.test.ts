import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication } from 'playwright';
import { test } from 'vitest';
import { editorJourney, JOURNEY_LANGUAGE, journeyMaps } from '../../app/test-e2e/editor-journey/journey.js';
import { launchShell, START_URL, unexpectedConsoleError } from './launch.js';

const MENU = `${START_URL}&lang=${JOURNEY_LANGUAGE}&sound=off&fullscreen=off`;
/** Booting the editor, a match and the editor again on a loaded machine. */
const JOURNEY_TIMEOUT_MS = 900_000;
/** One step of the page waits this long for what it expects. */
const STEP_TIMEOUT_MS = 60_000;
/** A map's file is written in seconds; a loaded machine takes longer. */
const FILE_TIMEOUT_MS = 120_000;

/** What the shell's map store lists of a map. */
interface StoredRecord {
  readonly mapId: string;
  readonly suffixes: readonly string[];
}

for (const map of journeyMaps().maps) {
  test(`takes a copy of ${map} from the menu through a save, a match and its file in the shell`, {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const profile = await mkdtemp(join(tmpdir(), 'on-desktop-journey-'));
    const chosen = join(profile, 'chosen');
    await mkdir(chosen);
    let desktop: ElectronApplication | undefined;
    const errors: string[] = [];
    try {
      desktop = await launchShell(profile, { ON_ORIGINAL_GAME_CHECK: '0' });
      const shell = desktop;
      const page = await shell.firstWindow();
      page.setDefaultTimeout(STEP_TIMEOUT_MS);
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => {
        if (unexpectedConsoleError(message)) errors.push(message.text());
      });
      let written = 0;
      await editorJourney({
        page,
        menu: MENU,
        map,
        scratch: profile,
        stored: async (mapId) => {
          const records = (await page.evaluate(
            async () => (await window.desktop?.maps?.list()) ?? [],
          )) as readonly StoredRecord[];
          return [...(records.find((record) => record.mapId === mapId)?.suffixes ?? [])];
        },
        // Playwright cannot drive the native dialogs, so the main process answers them: a file or folder.
        files: {
          async save(press) {
            written += 1;
            const name = `map-${written}.zip`;
            await shell.evaluate(
              ({ dialog }, filePath) => {
                dialog.showSaveDialog = (async () => ({
                  canceled: false,
                  filePath,
                })) as typeof dialog.showSaveDialog;
              },
              join(chosen, name),
            );
            await press();
            await page
              .locator('.editor-library .editor-toast', { hasText: name })
              .waitFor({ timeout: FILE_TIMEOUT_MS });
            return new Uint8Array(await readFile(join(chosen, name)));
          },
          async open(press, path) {
            await shell.evaluate(({ dialog }, filePath) => {
              dialog.showOpenDialog = (async () => ({
                canceled: false,
                filePaths: [filePath],
              })) as typeof dialog.showOpenDialog;
            }, path);
            await press();
          },
        },
      });
      assert.equal(shell.windows().length, 1, 'the journey stays in one window');
      assert.deepEqual(errors, []);
    } finally {
      await desktop?.close();
      await rm(profile, { recursive: true, force: true });
    }
  });
}
