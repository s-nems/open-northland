import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EDITOR_DOCUMENT_SUFFIX } from '@open-northland/data/map-format';
import { unzipSync } from 'fflate';
import type { Page } from 'playwright';

/**
 * An author's whole way with a map of the game, in the editor's Polish words, which the browser's gate
 * run and the desktop shell's run take alike: the menu's „Edytor map”, „Kopia mapy z gry” of a small
 * map, a stroke of ground and a raised cell, the first save, the page loaded again and the map opened
 * from „Moje mapy”, „Zagraj” from Skrypty into the lobby with the keyboard on its start, a running match
 * that shows the raised cell, keeps a reload and saves a game, the pause menu's way back to Skrypty with
 * the edits, no history and the notice that says so, the card's „Zagraj” asking the same question,
 * the map's file holding exactly its files and read back in as a new map with equal documents, and
 * once the map changed again, the menu's „Wczytaj grę” refusing the game saved before.
 */

/** The map the journey copies: a small skirmish with a person's seat. */
export const JOURNEY_MAP = 'piracka_utopia_1_0';
/** The interface's language the journey reads, whatever the machine runs in. */
export const JOURNEY_LANGUAGE = 'pol';
/** A map, a menu and a match open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** The stage „Zagraj” is pressed on, which the way back opens again, and its tab's place. */
const STAGE = 'rules';
const STAGE_TAB = 3;
/** The palette places of the grounds tried in turn until a stroke changes the ground. */
const GROUND_TRIES = [5, 12, 0];
/** How far the stroke drags across the middle of the view, in screen px. */
const STROKE_PX = { x: 90, y: 30 };
const STROKE_STEPS = 6;
/** The height the journey raises the middle cell to, the highest the editor writes, and how many cells
 *  away each way the match's ground is compared with it. */
const RAISED_TO = 250;
const AROUND_CELLS = 8;
/** Ticks the match must run past the first one read before the journey calls it running. */
const RUNNING_TICKS = 20;
const TICK_POLL_MS = 250;
/** Esc presses for the pause menu: the first may close the opening briefing. */
const MENU_TRIES = 6;
/** How long a press waits for the pause menu before the next one, ample on a loaded machine. */
const MENU_SHOWS_MS = 5_000;
/** The slot the match is saved into before the map changes again, and what „Wczytaj grę” says of it
 *  then. */
const SAVE_NAME = 'Przed zmianą';
const MAP_CHANGED = 'Mapa zmieniła się od czasu tego zapisu, więc nie da się go wczytać.';
/** What the editor says as it opens the saved map on the way back from the match. */
const RETURNED = 'Historia cofania zaczyna się od nowa';
/** Cells right of the raised one the map is raised at after the game was saved. */
const LATER_CELL_STEP = 2;

/** How a run hands the journey a map's file and takes one from it: the browser's download and file
 *  chooser, or the shell's dialogs. */
export interface JourneyFiles {
  /** Presses `press`, which hands a map's file over, and answers its bytes. */
  save(press: () => Promise<void>): Promise<Uint8Array>;
  /** Presses `press`, which asks for a map's file, and answers it with the file at `path`. */
  open(press: () => Promise<void>, path: string): Promise<void>;
}

export interface JourneyRun {
  readonly page: Page;
  /** The menu's address, with the run's own parameters. */
  readonly menu: string;
  readonly files: JourneyFiles;
  /** The suffixes of the files the run's library holds of map `mapId`. */
  readonly stored: (mapId: string) => Promise<readonly string[]>;
  /** A folder of the run's own, where the journey keeps the map's file between its save and load. */
  readonly scratch: string;
}

const editorOpen = (): boolean =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

/** A hash of the main map's ground materials, which a stroke of ground changes. */
const groundHash = (): number => {
  const values = window.__opennorthlandEditor?.model.main.terrain.lanes.materials ?? [];
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + (values[at] ?? 0)) | 0;
  return hash;
};

/** What the editor shows: the map, what it copies, its save state, its address, stage and history. */
const shown = () => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined) throw new Error('no editor');
  const { model, saver, history } = editor;
  const search = new URLSearchParams(window.location.search);
  return {
    mapId: saver.mapId,
    copyOf: model.meta.origin.copyOf?.map ?? null,
    title: model.meta.title[model.meta.language] ?? null,
    stored: saver.stored,
    unsaved: saver.unsaved,
    saved: saver.status === 'saved',
    address: search.get('editor'),
    stage: search.get('stage'),
    tab: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
    history: history.nextUndo !== null || history.nextRedo !== null,
  };
};

/** The main map's middle cell. */
const middleCell = (): { col: number; row: number } => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  if (terrain === undefined) throw new Error('no editor');
  return { col: Math.floor(terrain.width / 2), row: Math.floor(terrain.height / 2) };
};

/** Raises the main map's cell `(col, row)` to `height` as one step of the history; whether it changed. */
const raiseCell = ({ col, row, height }: { col: number; row: number; height: number }): boolean => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined) throw new Error('no editor');
  const { model, history } = editor;
  const edit = model.editTerrain(null);
  edit.set('elevation', row * model.main.terrain.width + col, height);
  const raised = edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  if (raised !== null) history.record(raised);
  return raised !== null;
};

/** Whether the keyboard is on the page's body. */
const keyboardOnBody = (): boolean => document.activeElement === document.body;

/** The editor's height of the main map's cell `(col, row)`. */
const heightAt = ({ col, row }: { col: number; row: number }): number | undefined => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  return terrain?.lanes.elevation[row * terrain.width + col];
};

const opens = (page: Page, check: () => unknown) =>
  page.waitForFunction(check, null, { timeout: OPEN_TIMEOUT_MS });

/** Settings the app reads before the menu: the original game marked found and no automatic reports,
 *  so a run neither meets the folder check nor files a report of its own. */
export const JOURNEY_SETTINGS = { originalGameVerified: true, autoErrorReports: false } as const;

export async function editorJourney({ page, menu, files, stored, scratch }: JourneyRun): Promise<void> {
  // The menu's „Edytor map”, then „Wszystkie mapy z gry” and the small map's „Otwórz kopię”.
  await page.goto(menu);
  await page.getByRole('button', { name: 'Edytor map' }).click({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.editor-first').waitFor({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.editor-first__go', { hasText: 'Wszystkie mapy z gry' }).click();
  await page.locator(`dialog .editor-first__maps button[data-map-id="${JOURNEY_MAP}"]`).click();
  await opens(page, editorOpen);
  const copy = await page.evaluate(shown);
  assert.equal(copy.copyOf, JOURNEY_MAP, 'the game map opens as a copy');
  assert.equal(copy.stored, false, 'the copy is not stored before its first save');

  // A stroke of ground over the middle of the view, then the first Ctrl+S.
  const before = await page.evaluate(groundHash);
  const view = await page.locator('.editor-view').boundingBox();
  assert.ok(view !== null, 'the map shows');
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  await page.keyboard.press('b');
  for (const place of GROUND_TRIES) {
    await page.locator('.editor-palette__groups .editor-swatch').nth(place).click();
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + STROKE_PX.x, centre.y + STROKE_PX.y, { steps: STROKE_STEPS });
    await page.mouse.up();
    if ((await page.evaluate(groundHash)) !== before) break;
  }
  const stroked = await page.evaluate(groundHash);
  assert.notEqual(stroked, before, 'the stroke changes the ground');
  // A height the match is read for, written through the editor's own model as one step.
  const cell = await page.evaluate(middleCell);
  assert.ok(
    await page.evaluate(raiseCell, { ...cell, height: RAISED_TO }),
    'the middle cell takes the height',
  );
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => {
    const saver = window.__opennorthlandEditor?.saver;
    return saver?.stored === true && saver.status === 'saved';
  });
  const { mapId } = await page.evaluate(shown);
  assert.notEqual(mapId, JOURNEY_MAP, 'the copy is stored under an id of its own');

  // The page loaded again: „Moje mapy” opens over the first screen and its card opens the map.
  const card = (id: string) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
  await page.goto(`${editorAddress(menu, '')}`);
  await card(mapId).getByRole('button', { name: 'Otwórz' }).click({ timeout: OPEN_TIMEOUT_MS });
  await opens(page, editorOpen);
  const reopened = await page.evaluate(shown);
  assert.equal(reopened.mapId, mapId, '„Moje mapy” opens the stored copy');
  assert.equal(await page.evaluate(groundHash), stroked, 'the stored copy holds the stroke');
  assert.equal(await page.evaluate(heightAt, cell), RAISED_TO, 'the stored copy holds the height');

  // „Zagraj” from Skrypty saves the copy, explains the match and its way back, and opens the lobby.
  await page.locator('.editor-stages__tab').nth(STAGE_TAB).click();
  await page.locator('.editor-top__play').click();
  const asked = page.locator('dialog[open]');
  await asked.waitFor();
  const said = (await asked.textContent()) ?? '';
  assert.ok(
    said.includes('Zagraj na tej mapie') && said.includes('„Wróć do edytora”'),
    `„Zagraj” explains the match start and the way back (${said.slice(0, 200)})`,
  );
  await asked.getByRole('button', { name: 'Zapisz i zagraj' }).click();
  const lobby = page.locator('.main-menu__lobby');
  await lobby.waitFor({ timeout: OPEN_TIMEOUT_MS });
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no dialog of the editor stays over the lobby');
  assert.ok(
    await page.evaluate(() => document.activeElement?.classList.contains('main-menu__lobby-start') === true),
    'the lobby opened from the editor gives the keyboard to its start',
  );
  assert.ok(reopened.title !== null, 'the copy has a title');
  assert.ok(
    ((await page.locator('.main-menu__lobby-side').textContent()) ?? '').includes(reopened.title),
    'the lobby shows the copy',
  );

  // The match runs on the saved copy, and a reload of it keeps the way back.
  await page.locator('.main-menu__lobby-start').click();
  await runs(page);
  const lifts = await page.evaluate(
    ({ col, row, around }) => {
      const field = window.__opennorthland?.renderer.elevationField();
      return field === undefined ? null : [field.liftAt(col, row), field.liftAt(col + around, row + around)];
    },
    { ...cell, around: AROUND_CELLS },
  );
  assert.ok(
    lifts !== null && (lifts[0] ?? 0) > (lifts[1] ?? 0),
    `the match shows the raised cell (${lifts})`,
  );
  await page.reload();
  await runs(page);
  const menuOpen = page.locator('.on-system-menu');
  // Each Esc is pressed only once the one before had its time to show the menu: a press while a slow
  // machine still opens it would close it again.
  for (let tries = 0; tries < MENU_TRIES && !(await menuOpen.isVisible()); tries++) {
    await page.keyboard.press('Escape');
    await menuOpen.waitFor({ state: 'visible', timeout: MENU_SHOWS_MS }).catch(() => undefined);
  }
  // A game saved now, which the menu refuses once the map changes again.
  await page.getByRole('button', { name: 'Zapisz grę' }).click();
  const saves = page.locator('.on-saves--save');
  await saves.locator('#on-saves-name').fill(SAVE_NAME);
  await saves.locator('.on-saves__save').click();
  // The list keeps a game's saves folded under its head, so the slot's row is there but not shown.
  await saves
    .locator('.on-saves__row .on-saves__name', { hasText: SAVE_NAME })
    .waitFor({ state: 'attached', timeout: OPEN_TIMEOUT_MS });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Wróć do edytora' }).click();
  await opens(page, editorOpen);
  const back = await page.evaluate(shown);
  assert.deepEqual(
    {
      mapId: back.mapId,
      address: back.address,
      stage: back.stage,
      onStage: back.tab?.includes('Skrypty') === true,
      stored: back.stored,
      unsaved: back.unsaved,
      history: back.history,
    },
    { mapId, address: mapId, stage: STAGE, onStage: true, stored: true, unsaved: false, history: false },
    'the way back opens the saved copy on the stage it left, with no history',
  );
  assert.equal(await page.evaluate(groundHash), stroked, 'the way back opens the copy with the stroke');
  assert.equal(await page.evaluate(heightAt, cell), RAISED_TO, 'the way back opens the copy with its height');
  await page.locator('.editor-toast', { hasText: RETURNED }).waitFor();
  assert.equal(
    await page.evaluate(keyboardOnBody),
    false,
    'the keyboard stays off the body after the way back',
  );

  // The open map's card in „Moje mapy” asks the same question.
  await page.locator('.editor-top__library').click();
  await card(mapId).getByRole('button', { name: 'Zagraj' }).click();
  await page.locator('dialog[open]', { hasText: 'Zagraj na tej mapie' }).waitFor();
  await page.locator('dialog[open]').getByRole('button', { name: 'Anuluj' }).click();
  assert.equal(
    await page.evaluate(keyboardOnBody),
    false,
    "the keyboard stays off the body as the card's question closes",
  );

  // The map's file read in comes in as a new map with the same documents and files. The card's question
  // asked from under „Moje mapy”, which opens again.
  await page.locator('.editor-top__library').click();
  const written = await files.save(() =>
    card(mapId).getByRole('button', { name: 'Zapisz do pliku' }).click(),
  );
  assert.deepEqual(
    zipNames(written),
    (await stored(mapId)).map((suffix) => `${mapId}${suffix}`).sort(),
    'the file holds exactly the files the library holds of the map',
  );
  const path = join(scratch, `${JOURNEY_MAP}.zip`);
  await writeFile(path, written);
  const listed = await page.locator('.editor-library .editor-card').count();
  await files.open(() => page.locator('.editor-library__load').click(), path);
  await page.locator('.editor-library .editor-card').nth(listed).waitFor({ timeout: OPEN_TIMEOUT_MS });
  const ids = await page
    .locator('.editor-library .editor-card')
    .evaluateAll((cards) => cards.map((element) => element.getAttribute('data-map-id')));
  const readIn = ids.find((id) => id !== null && id !== mapId);
  assert.ok(readIn !== undefined && readIn !== null, 'the file comes in as a map of its own');
  const again = await files.save(() => card(readIn).getByRole('button', { name: 'Zapisz do pliku' }).click());
  assert.deepEqual(
    zipNames(again),
    (await stored(readIn)).map((suffix) => `${readIn}${suffix}`).sort(),
    'the file of the map read in holds exactly its files',
  );
  assert.deepEqual(
    mapFiles(again, readIn),
    mapFiles(written, mapId),
    'the map read in holds equal documents',
  );

  // The map changes after the game was saved: „Wczytaj grę” refuses that save and says why.
  await page.keyboard.press('Escape');
  const later = { col: cell.col + LATER_CELL_STEP, row: cell.row, height: RAISED_TO };
  assert.ok(await page.evaluate(raiseCell, later), 'the map takes an edit after the match');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.__opennorthlandEditor?.saver.status === 'saved');
  await page.goto(menu);
  await page.getByRole('button', { name: 'Wczytaj grę' }).click({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.main-menu__screen .on-saves__row').first().waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Wczytaj', exact: true }).click();
  await page.locator('.on-saves__status', { hasText: MAP_CHANGED }).waitFor();
  assert.equal(
    new URL(page.url()).searchParams.has('map'),
    false,
    'the refused save leaves the menu as it is',
  );
}

/** The names of the files a zip holds, sorted. */
const zipNames = (zip: Uint8Array): string[] => Object.keys(unzipSync(zip)).sort();

/** The editor's address on the first screen, or on `mapId`, with the menu's parameters. */
function editorAddress(menu: string, mapId: string): string {
  const url = new URL(menu);
  url.searchParams.set('editor', mapId);
  return url.toString();
}

/** Waits until the match took the menu's place, its address naming the map, and its world has run a
 *  few ticks: the match boots behind the menu, its world running before the menu leaves. */
async function runs(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      new URLSearchParams(window.location.search).has('map') &&
      document.querySelector('.main-menu__lobby') === null &&
      document.querySelector('.boot-card') === null &&
      window.__opennorthland !== undefined,
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  const read = () =>
    page.evaluate(async () => {
      const perf = await window.__opennorthland?.perf();
      return { tick: perf?.tick ?? 0, paused: perf?.paused ?? true };
    });
  const tick = async () => (await read()).tick;
  // The map's opening briefing holds the match until the player closes it.
  if ((await read()).paused) await page.keyboard.press('Escape');
  const least = (await tick()) + RUNNING_TICKS;
  const until = Date.now() + OPEN_TIMEOUT_MS;
  while ((await tick()) < least) {
    assert.ok(Date.now() < until, `the match does not run ${RUNNING_TICKS} ticks`);
    await page.waitForTimeout(TICK_POLL_MS);
  }
}

/** A map's zip by the suffix of each file, the documents without what names the map they belong to:
 *  its header's map or the editor document's `map`, and its meta document's identity, title and
 *  origin, which a map read in takes of its own. */
function mapFiles(zip: Uint8Array, mapId: string): Record<string, string> {
  const decoder = new TextDecoder();
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    const suffix = name.slice(mapId.length);
    if (!name.startsWith(mapId) || !suffix.endsWith('.json')) {
      out[suffix] = Buffer.from(bytes).toString('base64');
      continue;
    }
    const {
      identity: _identity,
      title: _title,
      origin: _origin,
      ...rest
    } = JSON.parse(decoder.decode(bytes));
    // The editor's document names its map outside a header, and a map read in keeps it under its id.
    out[suffix] = JSON.stringify(
      suffix === EDITOR_DOCUMENT_SUFFIX
        ? { ...rest, map: '' }
        : { ...rest, header: { ...rest.header, map: '' } },
    );
  }
  return out;
}
