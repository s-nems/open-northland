// „Zagraj”'s part of the editor pass, in a browser context of its own:
// a draft lists why the game refuses it and starts nothing; an edited copy saves, the menu's lobby
// shows it, the match plays the edit, a reload of the match keeps the way back, and „Wróć do edytora”
// in the pause menu opens the saved map on the stage the author left, with the edit and no history.
// A library card's „Zagraj” on the open map asks the same question. A game saved in the match before
// the author edits the map again is refused by the menu's „Wczytaj grę”, which says the map changed.
// The copy leaves the library at the end, so the next run starts as this one did.
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, PASS_LOCALE, STEP_TIMEOUT_MS } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** The stage the pass plays from, which the way back must open again, and its tab's place. */
const STAGE = 'rules';
const STAGE_INDEX = 3;
/** The height the pass raises one cell to, the highest the editor writes. */
const RAISED_TO = 250;
/** A map, a menu and a match open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** Esc presses the pass tries for the pause menu: the first may close the opening briefing. */
const MENU_TRIES = 6;
const MENU_TRY_MS = 1_500;
/** The slot the match is saved into before the author edits the map again. */
const SAVE_NAME = 'Przed zmianą';
/** What „Wczytaj grę” says of a save taken before its map changed. */
const MAP_CHANGED = 'Mapa zmieniła się od czasu tego zapisu, więc nie da się go wczytać.';
/** Cells right of the raised one the pass raises after the save. */
const LATER_CELL_STEP = 2;

const editorOpen = () =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

const matchOpen = () => window.__opennorthland !== undefined && document.querySelector('.boot-card') === null;

/** Takes every unit off the map as one step: a person's seat without a unit is a refusal. */
const emptyUnits = () => {
  const { model, history } = window.__opennorthlandEditor;
  const before = model.main.script;
  const after = { ...before, units: [] };
  model.setDocument(null, 'script', after, ['units']);
  history.record({
    stage: 'objects',
    subMap: null,
    name: { key: 'objects.steps.erase', params: { count: before.units.length } },
    bytes: 0,
    apply: () => model.setDocument(null, 'script', after, ['units']),
    revert: () => model.setDocument(null, 'script', before, ['units']),
  });
};

/** Renames the map and raises its middle cell, each a step; answers the title and the cell. */
const editMap = ({ suffix, height }) => {
  const { model, history } = window.__opennorthlandEditor;
  const language = model.meta.language;
  const title = `${model.meta.title[language] ?? Object.values(model.meta.title)[0]}${suffix}`;
  const before = model.meta;
  const after = { ...before, title: { ...before.title, [language]: title } };
  model.setMeta(after, ['texts']);
  history.record({
    stage: 'texts',
    subMap: null,
    name: { key: 'texts.steps.mapName', params: {} },
    bytes: 0,
    apply: () => model.setMeta(after, ['texts']),
    revert: () => model.setMeta(before, ['texts']),
  });
  const { width, height: rows } = model.main.terrain;
  const col = Math.floor(width / 2);
  const row = Math.floor(rows / 2);
  const edit = model.editTerrain(null);
  edit.set('elevation', row * width + col, height);
  const raised = edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  if (raised !== null) history.record(raised);
  return { title, col, row, height };
};

/** Raises one cell more as a step of its own, the map's edit after the match was saved. */
const raiseCell = ({ col, row, height }) => {
  const { model, history } = window.__opennorthlandEditor;
  const edit = model.editTerrain(null);
  edit.set('elevation', row * model.main.terrain.width + col, height);
  const raised = edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  if (raised !== null) history.record(raised);
  return raised !== null;
};

/** What the editor shows after the way back: its address, stage, save state, the edit and history. */
const reopened = ({ col, row }) => {
  const { model, saver, history } = window.__opennorthlandEditor;
  const search = new URLSearchParams(window.location.search);
  return {
    editor: search.get('editor'),
    stage: search.get('stage'),
    tab: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
    stored: saver.stored,
    unsaved: saver.unsaved,
    title: model.meta.title[model.meta.language] ?? null,
    raised: model.main.terrain.lanes.elevation[row * model.main.terrain.width + col],
    history: history.nextUndo !== null || history.nextRedo !== null,
    said: [...document.querySelectorAll('.editor-toast')].some((toast) =>
      toast.textContent?.includes('Historia cofania zaczyna się od nowa'),
    ),
  };
};

const libraryCount = (database) =>
  new Promise((resolve) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => resolve(-1);
    opening.onsuccess = () => {
      const db = opening.result;
      if (!db.objectStoreNames.contains('records')) {
        db.close();
        resolve(0);
        return;
      }
      const counting = db.transaction('records').objectStore('records').count();
      counting.onsuccess = () => {
        db.close();
        resolve(counting.result);
      };
      counting.onerror = () => resolve(-1);
    };
  });

const dropLibrary = (database) =>
  new Promise((resolve) => {
    const deleting = indexedDB.deleteDatabase(database);
    deleting.onsuccess = () => resolve(true);
    deleting.onerror = () => resolve(false);
    deleting.onblocked = () => resolve(false);
  });

const opens = (page, check, arg) =>
  page.waitForFunction(check, arg, { timeout: OPEN_TIMEOUT_MS }).then(
    () => true,
    () => false,
  );

/** Saves the running match from its open pause menu into slot `name` and comes back to the menu;
 *  whether the slot was written. */
async function saveMatch(page, name) {
  await page.getByRole('button', { name: 'Zapisz grę' }).click();
  const saves = page.locator('.on-saves--save');
  await saves.locator('#on-saves-name').fill(name);
  await saves.locator('.on-saves__save').click();
  // The list keeps a game's saves folded under its head, so the slot's row is there but not shown.
  const written = await saves
    .locator('.on-saves__row .on-saves__name', { hasText: name })
    .waitFor({ state: 'attached', timeout: OPEN_TIMEOUT_MS })
    .then(
      () => true,
      () => false,
    );
  await page.keyboard.press('Escape');
  return written;
}

/** Presses Esc until the pause menu shows; whether it did. */
async function pauseMenu(page) {
  const menu = page.locator('.on-system-menu');
  for (let tries = 0; tries < MENU_TRIES && !(await menu.isVisible()); tries++) {
    await page.waitForTimeout(MENU_TRY_MS);
    await page.keyboard.press('Escape');
  }
  return menu.isVisible();
}

export async function passPlay(pass) {
  const { fail, result, shotFile } = pass;
  // A context of its own, so the library the save's part used is none of this part's.
  const context = await pass.page
    .context()
    .browser()
    .newContext({ viewport: pass.page.viewportSize(), locale: PASS_LOCALE });
  await seedHarnessSettings(context);
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') result.errors.push(message.text());
  });
  page.on('pageerror', (error) => result.errors.push(`${error.message}\n${error.stack ?? ''}`));
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const shot = (name) => {
    result.lastStep = `play: ${name}`;
    return page.screenshot({ path: shotFile(name) });
  };
  try {
    const origin = new URL(pass.page.url()).origin;
    const at = new URLSearchParams({
      editor: result.mapId,
      stage: STAGE,
      fullscreen: 'off',
      weather: 'clear',
    });
    await page.goto(`${origin}/?${at}`);
    if (!(await opens(page, editorOpen))) {
      fail('play: the editor does not open on the stage its address names');
      return;
    }
    if ((await page.evaluate(libraryCount, DATABASE)) !== 0)
      fail('play: the library is not empty at the start');

    // A draft: „Zagraj” lists why the game refuses it, with the way to the fix, and starts nothing.
    await page.evaluate(emptyUnits);
    await page.keyboard.press('F5');
    const refusal = page.locator('dialog[open]');
    await refusal.waitFor();
    const refused = (await refusal.textContent()) ?? '';
    if (
      !refused.includes('Na tej mapie nie da się jeszcze zagrać') ||
      !refused.includes('nie ma żadnej jednostki')
    )
      fail(`play: a draft's „Zagraj” does not say why the game refuses it (${refused.slice(0, 200)})`);
    if ((await refusal.locator('.editor-refusals__way').count()) === 0)
      fail("play: a draft's refusal leads to no fix");
    await shot('play-refused');
    await refusal.getByRole('button', { name: 'Anuluj' }).click();
    if (
      new URL(page.url()).searchParams.get('editor') !== result.mapId ||
      (await page.evaluate(libraryCount, DATABASE)) !== 0
    )
      fail("play: a draft's „Zagraj” left the editor or saved the map");
    await keyboardStays(page, fail, 'play: the refusal closed');
    await page.keyboard.press('Control+z');
    const unblocked = () =>
      document.querySelectorAll('.editor-check__list[data-section="blocks"] > li').length === 0;
    if (!(await holdsSoon(page, unblocked)))
      fail('play: the undone draft still shows why the game refuses it');
    // The undo opened the stage of its step; the pass plays from its own again.
    await page.locator('.editor-stages__tab').nth(STAGE_INDEX).click();

    // An edited copy plays from the stage open now.
    const edited = await page.evaluate(editMap, { suffix: CHANGED_SUFFIX, height: RAISED_TO });
    await page.locator('.editor-top__play').click();
    const explained = page.locator('dialog[open]');
    await explained.waitFor();
    const said = (await explained.textContent()) ?? '';
    if (
      !said.includes('Zagraj na tej mapie') ||
      !said.includes('„Wróć do edytora”') ||
      !said.includes('Ta kopia')
    )
      fail(
        `play: „Zagraj” does not explain the match start, the copy and the way back (${said.slice(0, 200)})`,
      );
    await shot('play-start');
    await explained.getByRole('button', { name: 'Zapisz i zagraj' }).click();
    // A second „Zagraj” while the copy saves asks nothing: the editor is held until the menu takes over.
    await page.keyboard.press('F5');
    const lobby = page.locator('.main-menu__lobby');
    if (
      !(await lobby.waitFor({ timeout: OPEN_TIMEOUT_MS }).then(
        () => true,
        () => false,
      ))
    ) {
      const shown = await page.evaluate(() => ({
        at: window.location.search,
        asks: document.querySelector('dialog[open]')?.textContent ?? null,
      }));
      fail(`play: „Zagraj” does not open the lobby (${JSON.stringify(shown)})`);
      await shot('play-no-lobby');
      return;
    }
    const copyId = await page.evaluate(
      () => new URLSearchParams(window.location.search).get('editorReturn')?.split(':')[0],
    );
    if (copyId === undefined || copyId === result.mapId)
      fail(`play: the lobby leads back to no saved copy (${copyId})`);
    if ((await page.locator('dialog[open]').count()) > 0)
      fail('play: a dialog of the editor stays over the lobby');
    if (!(await page.evaluate(() => document.activeElement?.classList.contains('main-menu__lobby-start'))))
      fail('play: the lobby opened from the editor does not give the keyboard to its start');
    const card = (await page.locator('.main-menu__lobby-side').textContent()) ?? '';
    if (!card.includes(edited.title)) fail(`play: the lobby does not show the copy „${edited.title}”`);
    await shot('play-lobby');

    await page.locator('.main-menu__lobby-start').click();
    if (!(await opens(page, matchOpen))) {
      fail('play: the match on the copy does not start');
      return;
    }
    const lifts = await page.evaluate(({ col, row }) => {
      const field = window.__opennorthland.renderer.elevationField();
      return [field.liftAt(col, row), field.liftAt(col + 8, row + 8)];
    }, edited);
    if (!(lifts[0] > lifts[1])) fail(`play: the match does not show the raised cell (${lifts})`);
    // A reload of the match keeps the way back.
    await page.reload();
    if (!(await opens(page, matchOpen))) fail('play: the match does not start again after a reload');
    if (!(await pauseMenu(page))) {
      fail('play: Esc does not open the pause menu');
      return;
    }
    if (!(await saveMatch(page, SAVE_NAME))) fail(`play: the match does not save into „${SAVE_NAME}”`);
    const back = page.getByRole('button', { name: 'Wróć do edytora' });
    if ((await back.count()) !== 1) {
      fail('play: the pause menu of a match from the editor offers no „Wróć do edytora”');
      return;
    }
    await shot('play-pause');
    await back.click();
    if (!(await opens(page, editorOpen))) {
      fail('play: „Wróć do edytora” does not open the editor');
      return;
    }
    const again = await page.evaluate(reopened, edited);
    if (
      again.editor !== copyId ||
      again.stage !== STAGE ||
      again.tab?.includes('Reguły') !== true ||
      !again.stored ||
      again.unsaved ||
      again.title !== edited.title ||
      again.raised !== RAISED_TO ||
      again.history ||
      !again.said
    )
      fail(
        `play: the way back does not open the saved copy on ${STAGE} with its edit (${JSON.stringify(again)})`,
      );
    await keyboardStays(page, fail, 'play: the way back');
    await shot('play-back');

    // The open map's card in „Moje mapy” asks the same question from under the library.
    await page.locator('.editor-top__library').click();
    await page
      .locator(`.editor-library .editor-card[data-map-id="${copyId}"]`)
      .getByRole('button', { name: 'Zagraj' })
      .click();
    const asked = await holdsSoon(
      page,
      () => document.querySelector('dialog[open]')?.textContent?.includes('Zagraj na tej mapie') === true,
    );
    if (!asked) fail("play: the open map's card does not ask about the match start");
    else await page.locator('dialog[open]').getByRole('button', { name: 'Anuluj' }).click();
    await keyboardStays(page, fail, "play: the card's question closed");

    // The map changes after the match was saved: „Wczytaj grę” refuses that save and says why.
    await page.keyboard.press('Escape');
    const later = { col: edited.col + LATER_CELL_STEP, row: edited.row, height: RAISED_TO };
    if (!(await page.evaluate(raiseCell, later))) fail('play: the map takes no edit after the match');
    await page.keyboard.press('Control+s');
    const saved = () => window.__opennorthlandEditor.saver.status === 'saved';
    if (!(await holdsSoon(page, saved))) fail('play: the edit after the match does not save');
    await page.goto(`${origin}/?fullscreen=off`);
    await page.getByRole('button', { name: 'Wczytaj grę' }).click();
    const load = page.getByRole('button', { name: 'Wczytaj', exact: true });
    await holdsSoon(page, () => document.querySelector('.main-menu__screen .on-saves__row') !== null);
    await load.click();
    const refusedLoad = (text) => document.querySelector('.on-saves__status')?.textContent === text;
    if (!(await holdsSoon(page, refusedLoad, MAP_CHANGED)))
      fail(
        `play: „Wczytaj grę” does not refuse the save taken before the edit (${await page
          .locator('.on-saves__status')
          .textContent()})`,
      );
    if (new URL(page.url()).searchParams.has('map')) fail('play: the refused save left the menu');
    await shot('play-save-refused');
  } finally {
    if (!(await page.evaluate(dropLibrary, DATABASE).catch(() => false)))
      fail('play: the copy could not leave the library');
    await context.close();
  }
}
