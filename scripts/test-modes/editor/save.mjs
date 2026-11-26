// The save's part of the editor pass: the map the pass edited is a copy of the game's, so the first
// save says so before it stores it, later saves write over the copy, the copy opens again from the
// library, and the game lists it and plays it with the edit in it. The copy leaves the library at the
// end, so the game's maps stay untouched and the next run starts as this one did.
import { frames } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** The height the pass raises one cell to, the highest the editor writes. */
const RAISED_TO = 250;
/** A map and a match open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The records of the maps the library holds, read from the page's own store. */
const libraryRecords = (database) =>
  new Promise((resolve, reject) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      if (!db.objectStoreNames.contains('records')) {
        db.close();
        resolve([]);
        return;
      }
      const all = db.transaction('records').objectStore('records').getAll();
      all.onsuccess = () => {
        db.close();
        resolve(
          all.result.map((record) => ({
            mapId: record.mapId,
            source: record.source,
            revision: record.revision,
            provenance: record.index?.provenance?.kind,
          })),
        );
      };
      all.onerror = () => reject(all.error);
    };
  });

const saveState = () => {
  const { saver } = window.__opennorthlandEditor;
  return {
    status: saver.status,
    stored: saver.stored,
    unsaved: saver.unsaved,
    mapId: saver.mapId,
    shown: document.querySelector('.editor-save')?.dataset.state ?? null,
    opened: new URLSearchParams(window.location.search).get('editor'),
  };
};

/** Renames the map and raises its middle cell through the model, as two steps an author makes; answers
 *  the new title and the cell. */
const editMap = ({ suffix, height }) => {
  const { model } = window.__opennorthlandEditor;
  const language = model.meta.language;
  const title = `${model.meta.title[language] ?? Object.values(model.meta.title)[0]}${suffix}`;
  model.setMeta({ ...model.meta, title: { ...model.meta.title, [language]: title } }, ['texts']);
  const { width, height: rows } = model.main.terrain;
  const col = Math.floor(width / 2);
  const row = Math.floor(rows / 2);
  const edit = model.editTerrain(null);
  edit.set('elevation', row * width + col, height);
  edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  return { title, col, row };
};

const holdsEdit = ({ title, col, row, height }) => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined || document.querySelector('.boot-card') !== null) return false;
  const { model } = editor;
  return (
    model.meta.title[model.meta.language] === title &&
    model.main.terrain.lanes.elevation[row * model.main.terrain.width + col] === height
  );
};

const savedNow = () => {
  const { saver } = window.__opennorthlandEditor;
  return saver.status !== 'saving' && saver.status !== 'unsaved';
};

export async function passSave({ page, fail, shot, shotFile, result }) {
  const mapId = result.mapId;
  const before = await page.evaluate(saveState);
  if (before.stored || before.shown !== 'copy' || !UUID.test(before.mapId) || before.opened !== mapId)
    fail(`save: a game map does not open as a copy the library lacks (${JSON.stringify(before)})`);
  if ((await page.evaluate(libraryRecords, DATABASE)).length > 0)
    fail('save: the library is not empty at the start');
  await page.evaluate(editMap, { suffix: CHANGED_SUFFIX, height: RAISED_TO });

  // The first Ctrl+S of a copy says what the save will do and stores nothing yet.
  await page.keyboard.press('Control+s');
  const notice = page.locator('.editor-savestate:visible');
  if ((await notice.count()) === 0 || ((await notice.textContent()) ?? '').trim() === '')
    fail('save: the first save of a copy does not say it is a copy');
  if ((await page.evaluate(libraryRecords, DATABASE)).length > 0)
    fail('save: the copy is stored before the author was told');
  await shot('save-copy-notice');
  await page.keyboard.press('Control+s');
  if (!(await holdsSoon(page, savedNow))) fail('save: the save does not end');
  await frames(page);
  const saved = await page.evaluate(saveState);
  if (saved.status !== 'saved' || !saved.stored || saved.shown !== 'saved' || saved.opened !== saved.mapId)
    fail(`save: the copy is not saved under its own address (${JSON.stringify(saved)})`);
  const [record, ...others] = await page.evaluate(libraryRecords, DATABASE);
  if (
    others.length > 0 ||
    record?.mapId !== saved.mapId ||
    record.source !== 'editor' ||
    record.provenance !== 'user'
  )
    fail(`save: the library does not hold the copy alone as the author's map (${JSON.stringify(record)})`);
  await shot('saved');

  // A later save writes over the copy at once.
  const again = await page.evaluate(editMap, { suffix: CHANGED_SUFFIX, height: RAISED_TO - 1 });
  if ((await page.evaluate(saveState)).shown !== 'unsaved') fail('save: an edit does not show as unsaved');
  await page.keyboard.press('Control+s');
  if (!(await holdsSoon(page, savedNow))) fail('save: the second save does not end');
  const [rewritten] = await page.evaluate(libraryRecords, DATABASE);
  if (rewritten?.mapId !== saved.mapId || rewritten.revision === record?.revision)
    fail('save: the second save does not write over the copy');

  // The copy opens again from the library as it was saved, and the game map is still listed beside it.
  await page.reload();
  const reopened = await page
    .waitForFunction(holdsEdit, { ...again, height: RAISED_TO - 1 }, { timeout: OPEN_TIMEOUT_MS })
    .then(
      () => true,
      () => false,
    );
  if (!reopened) fail('save: the saved copy does not open again with its edits');
  else if (!(await page.evaluate(saveState)).stored) fail('save: the reopened copy is not the stored map');
  const subMap = await page.evaluate(() => window.__opennorthlandEditor.model.meta.subMaps[0]?.id ?? null);
  await passGame(page, { fail, shotFile, mapId: saved.mapId, edited: again, subMap });

  // The copy leaves the library, so a second run starts as this one did.
  const left = await page.evaluate(
    (database) =>
      new Promise((resolve) => {
        const deleting = indexedDB.deleteDatabase(database);
        deleting.onsuccess = () => resolve(true);
        deleting.onerror = () => resolve(false);
        deleting.onblocked = () => resolve(false);
      }),
    DATABASE,
  );
  if (!left || (await page.evaluate(libraryRecords, DATABASE)).length > 0)
    fail('save: the saved copy could not be removed from the library');
}

/** The game's New Game list names the saved map, a match on it shows the raised cell, and its first
 *  sub-map starts. */
async function passGame(editor, { fail, shotFile, mapId, edited, subMap }) {
  const origin = new URL(editor.url()).origin;
  const game = await editor.context().newPage();
  try {
    await game.goto(`${origin}/?${new URLSearchParams({ fullscreen: 'off' })}`);
    await game.locator('.main-menu button').first().click();
    const listed = await game
      .waitForFunction(
        (title) =>
          [...document.querySelectorAll('.main-menu__seg-btn')].some((tab) => {
            tab.click();
            return [...document.querySelectorAll('.main-menu__map-row-name')].some(
              (row) => row.textContent === title,
            );
          }),
        edited.title,
      )
      .then(
        () => true,
        () => false,
      );
    if (!listed) fail(`save: the game's New Game lists do not name „${edited.title}”`);
    await game.screenshot({ path: shotFile('save-new-game') });

    await game.goto(`${origin}/?${new URLSearchParams({ map: mapId, fullscreen: 'off', seed: '1' })}`);
    const lifts = await game
      .waitForFunction(
        ({ col, row }) => {
          const handle = window.__opennorthland;
          if (handle === undefined || document.querySelector('.boot-card') !== null) return false;
          const field = handle.renderer.elevationField();
          // The raised cell against one a few cells away, which the pass left alone.
          return [field.liftAt(col, row), field.liftAt(col + 8, row + 8)];
        },
        edited,
        { timeout: OPEN_TIMEOUT_MS },
      )
      .then(
        (found) => found.jsonValue(),
        () => null,
      );
    if (lifts === null) fail('save: a match on the saved map does not start');
    else if (!(lifts[0] > lifts[1])) fail(`save: the match does not show the raised cell (${lifts})`);
    await game.screenshot({ path: shotFile('save-match') });

    // The copy kept its sub-maps: the first one plays too.
    if (subMap !== null) {
      await game.goto(
        `${origin}/?${new URLSearchParams({ map: mapId, subMap, fullscreen: 'off', seed: '1' })}`,
      );
      const started = await game
        .waitForFunction(
          () => window.__opennorthland !== undefined && document.querySelector('.boot-card') === null,
          null,
          { timeout: OPEN_TIMEOUT_MS },
        )
        .then(
          () => true,
          () => false,
        );
      if (!started) fail(`save: sub-map ${subMap} of the saved map does not start`);
      await game.screenshot({ path: shotFile('save-sub-map') });
    }
  } finally {
    await game.close();
  }
}
