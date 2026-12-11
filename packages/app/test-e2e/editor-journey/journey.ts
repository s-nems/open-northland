import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import type { Locale } from '../../src/i18n/index.js';
import {
  checkOpened,
  heightAt,
  leavingAsks,
  middleCell,
  openStages,
  paintGround,
  placeTree,
  raiseCell,
  raiseGround,
  rebuildViews,
} from './edits.js';
import { fileRoundTrip } from './map-file.js';
import { openPauseMenu, runs } from './match.js';
import { openOriginalFolder } from './original-folder.js';
import { editorOpen, mapDigest, OPEN_TIMEOUT_MS, openStage, opens, STAGE_TABS, shown } from './page.js';
import { nameFirstVersion } from './versions.js';

/** An author's whole way with a map of the game in the editor's Polish words, which the browser's
 *  gate run and the desktop shell's run take alike. */

/** The map the journey copies unless `ON_JOURNEY_MAPS` names others: a small skirmish with a person's
 *  seat. */
export const JOURNEY_MAP = 'piracka_utopia_1_0';
/** A comma list of game maps, each copied by a journey of its own. */
const JOURNEY_MAPS_ENV = 'ON_JOURNEY_MAPS';
/** The interface's language the journey reads, whatever the machine runs in. */
export const JOURNEY_LANGUAGE = 'pol' satisfies Locale;
/** The stage „Zagraj” is pressed on, which the way back opens again. */
const PLAY_STAGE = 'rules';
/** The height the journey raises the middle cell to, the highest the editor writes, and how many cells
 *  away each way the match's ground is compared with it. */
const RAISED_TO = 250;
const AROUND_CELLS = 8;
/** The slot the match is saved into before the map changes again, and what „Wczytaj grę” says of it
 *  then. */
const SAVE_NAME = 'Przed zmianą';
const MAP_CHANGED = 'Mapa zmieniła się od czasu tego zapisu, więc nie da się go wczytać.';
/** What the editor says as it opens the saved map on the way back from the match. */
const RETURNED = 'Historia cofania zaczyna się od nowa';
/** Cells right of the raised one the map is raised at after the game was saved. */
const LATER_CELL_STEP = 2;

/** The game maps `ON_JOURNEY_MAPS` names, or the journey's own map when it names none. */
export function journeyMaps(value = process.env[JOURNEY_MAPS_ENV]): { maps: string[]; chosen: boolean } {
  const maps = (value ?? '').split(',').filter((map) => map !== '');
  return maps.length === 0 ? { maps: [JOURNEY_MAP], chosen: false } : { maps, chosen: true };
}

/** How a run hands the journey a map's file and takes one from it: the browser's download and file
 *  chooser, or the shell's dialogs. */
export interface JourneyFiles {
  /** Presses `press`, which hands a map's file over, and answers its bytes. */
  save(press: () => Promise<void>): Promise<Uint8Array>;
  /** Presses `press`, which asks for a map's file or folder, and answers it with the one at `path`. */
  open(press: () => Promise<void>, path: string): Promise<void>;
}

export interface JourneyRun {
  readonly page: Page;
  /** The menu's address, with the run's own parameters. */
  readonly menu: string;
  /** The game map the journey copies. */
  readonly map: string;
  readonly files: JourneyFiles;
  /** The suffixes of the files the run's library holds of map `mapId`. */
  readonly stored: (mapId: string) => Promise<readonly string[]>;
  /** A folder of the run's own, where the journey keeps the files it hands the editor. */
  readonly scratch: string;
}

/** Whether the keyboard is on the page's body. Runs in the page. */
const keyboardOnBody = (): boolean => document.activeElement === document.body;

/** The editor's first screen, with the menu's parameters. */
function firstScreen(menu: string): string {
  const url = new URL(menu);
  url.searchParams.set('editor', '');
  return url.toString();
}

export async function editorJourney(run: JourneyRun): Promise<void> {
  const { page, menu, map, files, scratch } = run;
  // The menu's „Edytor map”, then „Wszystkie mapy z gry” and the map's „Otwórz kopię”.
  await page.goto(menu);
  await page.getByRole('button', { name: 'Edytor map' }).click({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.editor-first').waitFor({ timeout: OPEN_TIMEOUT_MS });
  await page.locator('.editor-first__go', { hasText: 'Wszystkie mapy z gry' }).click();
  await page.locator(`dialog .editor-first__maps button[data-map-id="${map}"]`).click();
  await opens(page, editorOpen);
  const copy = await page.evaluate(shown);
  assert.equal(copy.copyOf, map, 'the game map opens as a copy');
  assert.equal(copy.stored, false, 'the copy is not stored before its first save');

  // The copy as an author meets it: drawn, under the pointer, every stage, edits that show and undo.
  await checkOpened(page);
  await openStages(page);
  await raiseGround(page);
  await placeTree(page, JOURNEY_LANGUAGE);
  await rebuildViews(page);
  await paintGround(page);
  // A height the match is read for, written through the editor's own model as one step.
  const cell = await page.evaluate(middleCell);
  assert.ok(
    await page.evaluate(raiseCell, { ...cell, height: RAISED_TO }),
    'the middle cell takes the height',
  );
  await leavingAsks(page);

  // The first Ctrl+S stores the copy under its own address, which a reload opens as saved.
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => {
    const saver = window.__opennorthlandEditor?.saver;
    return saver?.stored === true && saver.status === 'saved';
  });
  const saved = await page.evaluate(shown);
  const { mapId } = saved;
  assert.notEqual(mapId, map, 'the copy is stored under an id of its own');
  assert.equal(saved.address, mapId, 'the saved map takes its own address');
  const digest = await page.evaluate(mapDigest);
  await page.reload();
  await opens(page, editorOpen);
  const reloaded = await page.evaluate(shown);
  assert.deepEqual(
    { mapId: reloaded.mapId, stored: reloaded.stored },
    { mapId, stored: true },
    'the reload opens the stored copy',
  );
  assert.deepEqual(await page.evaluate(mapDigest), digest, 'the reloaded copy is as saved');
  await nameFirstVersion(page);

  // The first screen, „Moje mapy” open over it, closed for „Wczytaj folder” and a map in the old
  // game's format.
  const card = (id: string) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
  await page.goto(firstScreen(menu));
  await card(mapId).waitFor({ timeout: OPEN_TIMEOUT_MS });
  await page.keyboard.press('Escape');
  await page.locator('dialog.editor-library[open]').waitFor({ state: 'detached' });
  await openOriginalFolder(page, files, scratch);

  // The page loaded again: „Moje mapy” opens over the first screen and its card opens the copy.
  await page.goto(firstScreen(menu));
  await card(mapId).getByRole('button', { name: 'Otwórz' }).click({ timeout: OPEN_TIMEOUT_MS });
  await opens(page, editorOpen);
  const reopened = await page.evaluate(shown);
  assert.equal(reopened.mapId, mapId, '„Moje mapy” opens the stored copy');
  assert.deepEqual(await page.evaluate(mapDigest), digest, 'the stored copy holds its edits');
  assert.equal(await page.evaluate(heightAt, cell), RAISED_TO, 'the stored copy holds the height');

  // „Zagraj” from Skrypty saves the copy, explains the match and its way back, and opens the lobby.
  await openStage(page, STAGE_TABS.rules);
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
  await openPauseMenu(page);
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
  // Whether the loading card still covered the view when the notice of the way back was raised.
  const returned = page.waitForFunction(
    (text) =>
      [...document.querySelectorAll('.editor-toast')].some((toast) => toast.textContent?.includes(text))
        ? { underCard: document.querySelector('.boot-card') !== null }
        : false,
    RETURNED,
    { timeout: OPEN_TIMEOUT_MS },
  );
  await page.getByRole('button', { name: 'Wróć do edytora' }).click();
  await opens(page, editorOpen);
  assert.deepEqual(
    await (await returned).jsonValue(),
    { underCard: false },
    'the way back says the history starts anew once the view shows, not under the loading card',
  );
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
    { mapId, address: mapId, stage: PLAY_STAGE, onStage: true, stored: true, unsaved: false, history: false },
    'the way back opens the saved copy on the stage it left, with no history',
  );
  assert.deepEqual(await page.evaluate(mapDigest), digest, 'the way back opens the copy as saved');
  assert.equal(await page.evaluate(heightAt, cell), RAISED_TO, 'the way back opens the copy with its height');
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

  // The card's question closed „Moje mapy” under it, which opens again for the map's file.
  await fileRoundTrip(run, mapId);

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
