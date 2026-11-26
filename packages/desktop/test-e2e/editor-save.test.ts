import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { installedMapsRoot } from '../src/paths.js';
import { launchShell, START_URL } from './launch.js';

const MAP = 'magiczny_las';
const PAGE = `${START_URL}&lang=eng&sound=off&fullscreen=off`;
/** The height the test raises one cell to, the highest the editor writes. */
const RAISED_TO = 250;
const TITLE = 'Saved on the desktop';
const OPEN_TIMEOUT_MS = 120_000;

interface StoredRecord {
  readonly mapId: string;
  readonly source: string;
  readonly revision: string;
  readonly suffixes: readonly string[];
}

test('saves a copy of a game map through the shell, opens it again after a relaunch and plays it', {
  timeout: 360_000,
}, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'on-desktop-editor-save-'));
  let desktop: ElectronApplication | undefined;
  const errors: string[] = [];
  async function editor(map: string): Promise<Page> {
    desktop = await launchShell(profile, { ON_ORIGINAL_GAME_CHECK: '0' });
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(`${PAGE}&editor=${map}`);
    await page.waitForFunction(
      () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    return page;
  }
  const records = (page: Page): Promise<StoredRecord[]> =>
    page.evaluate(async () => ((await window.desktop?.maps?.list()) ?? []) as StoredRecord[]);
  /** Renames the map and raises its middle cell; answers the cell. */
  const edit = (page: Page, title: string, height: number) =>
    page.evaluate(
      ({ title, height }) => {
        const { model } = window.__opennorthlandEditor ?? {};
        if (model === undefined) throw new Error('No editor');
        model.setMeta({ ...model.meta, title: { ...model.meta.title, [model.meta.language]: title } }, [
          'texts',
        ]);
        const { width, height: rows } = model.main.terrain;
        const col = Math.floor(width / 2);
        const row = Math.floor(rows / 2);
        const stroke = model.editTerrain(null);
        stroke.set('elevation', row * width + col, height);
        stroke.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
        return { col, row };
      },
      { title, height },
    );
  const saved = (page: Page) =>
    page.waitForFunction(() => {
      const saver = window.__opennorthlandEditor?.saver;
      return saver?.status === 'saved' && saver.stored ? saver.mapId : false;
    });
  try {
    let page = await editor(MAP);
    assert.deepEqual(await records(page), [], 'a fresh profile holds no map');
    await edit(page, TITLE, RAISED_TO);
    // The first Ctrl+S of a copy says what the save does; the second stores it.
    await page.keyboard.press('Control+s');
    await page.locator('.editor-savestate').waitFor();
    assert.deepEqual(await records(page), [], 'nothing is stored before the author was told');
    await page.keyboard.press('Control+s');
    const mapId = String(await (await saved(page)).jsonValue());
    const [first, ...others] = await records(page);
    assert.equal(others.length, 0);
    assert.equal(first?.mapId, mapId);
    assert.equal(first?.source, 'editor');
    assert.notEqual(mapId, MAP, 'the copy has an id of its own');
    assert.match(page.url(), new RegExp(`editor=${mapId}`), 'the copy takes its own address');
    await desktop?.close();

    // The copy survives the relaunch, opens as the stored map, and a later save keeps its other files.
    page = await editor(mapId);
    const reopened = await page.evaluate(() => {
      const editor = window.__opennorthlandEditor;
      if (editor === undefined) throw new Error('No editor');
      const { model, saver } = editor;
      return { stored: saver.stored, title: model.meta.title[model.meta.language] };
    });
    assert.deepEqual(reopened, { stored: true, title: TITLE });
    const cell = await edit(page, `${TITLE} twice`, RAISED_TO);
    await page.keyboard.press('Control+s');
    await saved(page);
    const [second] = await records(page);
    assert.equal(second?.mapId, mapId);
    assert.notEqual(second?.revision, first?.revision);
    assert.deepEqual([...(second?.suffixes ?? [])].sort(), [...(first?.suffixes ?? [])].sort());
    const root = installedMapsRoot(profile);
    const manifest = JSON.parse(await readFile(join(root, 'installed.json'), 'utf8')) as {
      maps: { mapId: string; folder: string }[];
    };
    assert.deepEqual(
      manifest.maps.map((map) => map.mapId),
      [mapId],
    );
    assert.deepEqual(await readdir(join(root, 'files')), [manifest.maps[0]?.folder]);

    // The game plays the saved documents: the raised cell stands above its surroundings.
    await page.goto(`${PAGE}&map=${mapId}&intro=off&player=0&seed=1`);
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
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
