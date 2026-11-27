// The save's part of the editor pass: the map the pass edited is a copy of the game's, which shows
// its unsaved changes once edited; the first Ctrl+S stores it under its copy name and says it saves
// itself from then on; typing a field has not committed counts as unsaved, nothing saves on its own
// without an edit, a later edit saves on its own and a reload keeps it, the copy opens again from the
// library, the game lists it and plays it with the edit in it, a refused autosave shows „Nie
// zapisano” once and saves again once there is room, „Moje mapy” lists the copy, duplicates it, moves
// the duplicate into the bin and back and Esc closes only its innermost dialog, a map moved into the
// bin elsewhere says so and saves again once it is back or with „Przywróć i zapisz”, the map goes to
// a file and a file comes back in as a copy (map-file.mjs), a save after the map left the library
// says so, and its save as a new map holds the editor until the new map opens.
// The copies leave the library at the end, so the game's maps stay untouched and the next run starts
// as this one did.
import { passMapFile, passRefusedFile } from './map-file.mjs';
import { frames } from './page.mjs';
import { PLAYERS_TABS } from './players.mjs';
import { CHANGED_SUFFIX, holdsSoon } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** The height the pass raises one cell to, the highest the editor writes. */
const RAISED_TO = 250;
/** A map and a match open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** Longer than the editor's quiet spell before an autosave (`AUTOSAVE_QUIET_MS`, 2 s), so a save that
 *  was due has started. */
const QUIET_WAIT_MS = 3_500;
/** An autosave of a large map takes a few hundred ms; a loaded machine takes longer. */
const AUTOSAVE_TIMEOUT_MS = 60_000;
/** How often and how long the pass reads the library while a restore is written. */
const RESTORE_POLL_MS = 250;
const RESTORE_TRIES = 40;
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

/** Renames the map by `suffix`, when one is given, and raises its middle cell, each a step of the
 *  history as an author's edits are; answers the title and the cell. */
const editMap = ({ suffix, height }) => {
  const { model, history } = window.__opennorthlandEditor;
  const language = model.meta.language;
  const title = `${model.meta.title[language] ?? Object.values(model.meta.title)[0]}${suffix}`;
  if (suffix !== '') {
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
  }
  const { width, height: rows } = model.main.terrain;
  const col = Math.floor(width / 2);
  const row = Math.floor(rows / 2);
  const edit = model.editTerrain(null);
  edit.set('elevation', row * width + col, height);
  const raised = edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  if (raised !== null) history.record(raised);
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

/** The map's title in its own language, and what the top bar and the newest toast show. */
const shownTitle = () => {
  const { model } = window.__opennorthlandEditor;
  return {
    title: model.meta.title[model.meta.language] ?? null,
    bar: document.querySelector('.editor-mapname')?.value ?? null,
    toast: [...document.querySelectorAll('.editor-toast')].at(-1)?.textContent ?? '',
  };
};

/** Takes the map's record out of the library, as another window removing the map does. */
const removeRecord = ({ database, mapId }) =>
  new Promise((resolve) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => resolve(false);
    opening.onsuccess = () => {
      const db = opening.result;
      const removing = db.transaction('records', 'readwrite');
      removing.objectStore('records').delete(mapId);
      removing.oncomplete = () => {
        db.close();
        resolve(true);
      };
      removing.onerror = () => resolve(false);
    };
  });

/** Whether the saver and the mark read the map as unsaved, as `want` says. */
const markUnsaved = (want) => {
  const { saver } = window.__opennorthlandEditor;
  return (
    saver.unsaved === want && (document.querySelector('.editor-save')?.dataset.state === 'unsaved') === want
  );
};

/** A player's name typed into its field, which keeps the keyboard and has not committed it, counts as
 *  unsaved until Esc puts the name back: the mark shows it and the way out asks first. */
async function passTyping({ page, fail, shot, stageTab, innerTab }) {
  await stageTab('players').click();
  await innerTab('.editor-players', PLAYERS_TABS, 'roster').click();
  const name = page.locator('.editor-seat__name').first();
  if ((await name.count()) === 0) return;
  const typed = `${await name.inputValue()}${CHANGED_SUFFIX}`;
  await name.fill(typed);
  if (!(await holdsSoon(page, markUnsaved, true)))
    fail('save: typing a field has not committed does not show as unsaved');
  await name.press('Escape');
  if (!(await holdsSoon(page, markUnsaved, false)))
    fail('save: the typing Esc put back still shows as unsaved');
  await name.fill(typed);
  if (!(await holdsSoon(page, markUnsaved, true)))
    fail('save: typing a field again does not show as unsaved');
  // A click from the page itself, which leaves the keyboard in the field.
  await page.evaluate(() => document.querySelector('.editor-leave')?.click());
  if ((await page.locator('dialog[open]').count()) === 0)
    fail('save: leaving with typing a field has not committed asks nothing');
  await shot('save-typing-leave');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+s');
  if (!(await holdsSoon(page, savedNow))) fail('save: the save after the typing does not end');
}

export async function passSave(pass) {
  const { page, fail, shot, shotFile, result } = pass;
  const mapId = result.mapId;
  const before = { ...(await page.evaluate(saveState)), title: (await page.evaluate(shownTitle)).title };
  const copyMarks = ['copy', 'copyChanged'];
  if (
    before.stored ||
    !copyMarks.includes(before.shown) ||
    !UUID.test(before.mapId) ||
    before.opened !== mapId
  )
    fail(`save: a game map does not open as a copy the library lacks (${JSON.stringify(before)})`);
  if ((await page.evaluate(libraryRecords, DATABASE)).length > 0)
    fail('save: the library is not empty at the start');
  // Not renamed: the copy keeps the game map's title, so its first save gives it a copy name.
  await page.evaluate(editMap, { suffix: '', height: RAISED_TO });
  // An edited copy counts what nothing keeps yet.
  const edited = await page.evaluate(() => document.querySelector('.editor-save')?.dataset.state ?? null);
  if (edited !== 'copyChanged') fail(`save: an edited copy does not show its unsaved changes (${edited})`);
  await shot('save-copy-edited');

  // The first Ctrl+S of a copy saves it at once, and its toast says it saves itself from now on.
  await page.keyboard.press('Control+s');
  if (!(await holdsSoon(page, savedNow))) fail('save: the first save of a copy does not end');
  if (!(await page.evaluate(shownTitle)).toast.includes('Od teraz zapisuje się sama'))
    fail("save: the toast of a copy's first save does not say it saves itself from now on");
  await frames(page);
  const saved = await page.evaluate(saveState);
  // The first save names the copy as one: the top bar and the toast say the new name.
  const named = await page.evaluate(shownTitle);
  if (named.title === null || named.title === before.title || !named.title.startsWith(before.title ?? ''))
    fail(`save: the first save does not name the map a copy (${JSON.stringify(named)})`);
  else if (named.bar !== named.title || !named.toast.includes(named.title))
    fail(`save: the top bar and the toast do not name the copy (${JSON.stringify(named)})`);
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
  await passTyping(pass);

  // Without an edit nothing saves on its own; a later edit saves on its own, with no key pressed.
  const [quiet] = await page.evaluate(libraryRecords, DATABASE);
  await page.waitForTimeout(QUIET_WAIT_MS);
  const [still] = await page.evaluate(libraryRecords, DATABASE);
  if (still?.revision !== quiet?.revision) fail('save: the map saved on its own without an edit');
  const again = await page.evaluate(editMap, { suffix: CHANGED_SUFFIX, height: RAISED_TO - 1 });
  const autosaved = await page.waitForFunction(savedNow, null, { timeout: AUTOSAVE_TIMEOUT_MS }).then(
    () => true,
    () => false,
  );
  const [rewritten] = await page.evaluate(libraryRecords, DATABASE);
  if (!autosaved || rewritten?.mapId !== saved.mapId || rewritten.revision === quiet?.revision)
    fail('save: an edit of a stored map does not save on its own');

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
  await passRefusedAutosave(page, { fail, shot, mapId: saved.mapId });
  await passLibrary(page, { fail, shot, mapId: saved.mapId });
  await passBinned(page, { fail, shot, mapId: saved.mapId });
  await passMapFile(pass, saved.mapId);

  // Once another window removed the map, a save says it is gone and offers only a new map.
  if (!(await page.evaluate(removeRecord, { database: DATABASE, mapId: saved.mapId })))
    fail('save: the stored copy could not be taken out of the library');
  await page.evaluate(editMap, { suffix: CHANGED_SUFFIX, height: RAISED_TO - 2 });
  await page.keyboard.press('Control+s');
  const refused = await holdsSoon(page, () => window.__opennorthlandEditor.saver.failure?.kind === 'removed');
  if (!refused) fail('save: a save of a removed map does not say it was removed');
  await page.locator('.editor-save').click();
  const offered = await page
    .locator('.editor-savestate:visible .editor-savestate__actions button')
    .allTextContents();
  if (offered.join('|') !== 'Zapisz jako nową mapę')
    fail(`save: a removed map offers more than a save as a new map (${offered.join(', ')})`);
  await shot('save-removed');
  await passHeldCopy(page, { fail, shot, removed: saved.mapId, height: RAISED_TO - 2 });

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

/** Presses „Zapisz jako nową mapę” and, in the same task, reads the held editor and presses Ctrl+Z,
 *  which must not reach the map; answers what it found. */
const pressSaveAsNew = () => {
  const editor = window.__opennorthlandEditor;
  const press = [...document.querySelectorAll('.editor-savestate__actions button')].find(
    (button) => button.textContent === 'Zapisz jako nową mapę',
  );
  const generation = editor.model.generation;
  press?.click();
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }),
  );
  return {
    pressed: press !== undefined,
    held:
      document.querySelector('.editor-frame')?.hasAttribute('inert') === true &&
      document.querySelector('#game')?.hasAttribute('inert') === true,
    label: document.querySelector('.editor-save')?.textContent ?? '',
    untouched: editor.model.generation === generation,
  };
};

/** While the copy saves the editor holds still and an undo reaches nothing; the copy then opens in
 *  its place with the last edit in it. */
async function passHeldCopy(page, { fail, shot, removed, height }) {
  const before = await page.evaluate(() => window.__opennorthlandEditor.model.meta.title);
  const during = await page.evaluate(pressSaveAsNew);
  if (!during.pressed) fail('save: „Zapisz jako nową mapę” is not offered');
  else if (!during.held || !during.label.includes('Zapisuję kopię') || !during.untouched)
    fail(`save: the editor is not held while the copy saves (${JSON.stringify(during)})`);
  const opened = await page
    .waitForFunction(
      (gone) => {
        const editor = window.__opennorthlandEditor;
        if (editor === undefined || document.querySelector('.boot-card') !== null) return false;
        const id = new URLSearchParams(window.location.search).get('editor');
        return id !== gone && editor.saver.mapId === id;
      },
      removed,
      { timeout: OPEN_TIMEOUT_MS },
    )
    .then(
      () => true,
      () => false,
    );
  if (!opened) {
    fail('save: the copy saved as a new map does not open');
    return;
  }
  const copy = await page.evaluate(() => {
    const { model, saver } = window.__opennorthlandEditor;
    const { width, height: rows } = model.main.terrain;
    const middle = Math.floor(rows / 2) * width + Math.floor(width / 2);
    return {
      title: model.meta.title,
      stored: saver.stored,
      raised: model.main.terrain.lanes.elevation[middle],
    };
  });
  // The title the pass gave the map is the author's own, so the copy keeps it.
  if (!copy.stored || copy.raised !== height || JSON.stringify(copy.title) !== JSON.stringify(before))
    fail(`save: the opened copy is not the stored map with the last edit (${JSON.stringify(copy)})`);
  await shot('save-as-new-opened');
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
            return [...document.querySelectorAll('.main-menu__map-row-title')].some(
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

/** Counts the toasts shown from now on that read `text`. */
const countToasts = (text) => {
  window.__passToasts = 0;
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (
          node instanceof HTMLElement &&
          node.classList.contains('editor-toast') &&
          node.textContent?.startsWith(text)
        )
          window.__passToasts++;
  }).observe(document.body, { childList: true, subtree: true });
};

/** The save worker of the page, which writes into the library. */
const saveWorkerOf = (page) => page.workers().find((worker) => worker.url().includes('/save/worker'));

/** While the library refuses every write, an autosave ends in „Nie zapisano” once, with one toast and
 *  the cause under the state, and the way out asks first; once the library takes writes again, the next
 *  edit saves on its own and says so. The pass refuses the writes inside the save worker, as a store
 *  that fails does. */
async function passRefusedAutosave(page, { fail, shot, mapId }) {
  const worker = saveWorkerOf(page);
  if (worker === undefined) {
    fail('save: the page runs no save worker');
    return;
  }
  await page.evaluate(countToasts, 'Nie udało się zapisać mapy.');
  await worker.evaluate(() => {
    self.__passOpen = IDBFactory.prototype.open;
    IDBFactory.prototype.open = () => {
      throw new DOMException('The editor pass refuses this write', 'UnknownError');
    };
  });
  const refused = () => {
    const { saver } = window.__opennorthlandEditor;
    return saver.status === 'failed' && document.querySelector('.editor-save')?.dataset.state === 'failed';
  };
  try {
    for (const height of [RAISED_TO - 3, RAISED_TO - 4]) {
      await page.evaluate(editMap, { suffix: '', height });
      const shown = await page.waitForFunction(refused, null, { timeout: AUTOSAVE_TIMEOUT_MS }).then(
        () => true,
        () => false,
      );
      if (!shown) {
        fail('save: an autosave the library refuses does not show „Nie zapisano”');
        return;
      }
      await page.waitForTimeout(QUIET_WAIT_MS);
    }
    const toasts = await page.evaluate(() => window.__passToasts);
    if (toasts !== 1) fail(`save: a refused autosave toasts ${toasts} times, not once`);
    await page.locator('.editor-save').click();
    const cause = (await page.locator('.editor-savestate:visible').textContent()) ?? '';
    if (!cause.includes('Nie udało się zapisać mapy.') || !cause.includes('Niezapisane:'))
      fail(`save: the refused autosave's popover lacks its cause or count (${cause})`);
    await shot('save-refused');
    await passRefusedFile(page, { fail, mapId, height: RAISED_TO - 4 });
    await page.keyboard.press('Escape');
    // The way out tries the save once more, and asks.
    await page.evaluate(() => document.querySelector('.editor-leave')?.click());
    const asked = await page
      .waitForFunction(
        () =>
          document.querySelector('dialog[open]')?.textContent?.includes('Mapa nie jest zapisana') === true,
        null,
        { timeout: AUTOSAVE_TIMEOUT_MS },
      )
      .then(
        () => true,
        () => false,
      );
    if (!asked) fail('save: leaving a map whose autosave is refused asks nothing');
    await shot('save-refused-leave');
    await page.keyboard.press('Escape');
  } finally {
    await worker.evaluate(() => {
      IDBFactory.prototype.open = self.__passOpen;
    });
  }
  await page.evaluate(editMap, { suffix: '', height: RAISED_TO - 5 });
  const recovered = await page
    .waitForFunction(
      () =>
        window.__opennorthlandEditor.saver.status === 'saved' &&
        [...document.querySelectorAll('.editor-toast')].some(
          (toast) => toast.textContent === 'Mapa zapisana.',
        ),
      null,
      { timeout: AUTOSAVE_TIMEOUT_MS },
    )
    .then(
      () => true,
      () => false,
    );
  if (!recovered) fail('save: the autosave does not save again once the library takes writes');
}

/** The records of the library as „Moje mapy” works on them: id and bin date. */
const binnedOf = async (page) =>
  (await page.evaluate(libraryRecordFacts, DATABASE)).map(
    ({ mapId, binnedAt }) => `${mapId}:${binnedAt ?? '-'}`,
  );

const libraryRecordFacts = (database) =>
  new Promise((resolve, reject) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const all = db.transaction('records').objectStore('records').getAll();
      all.onsuccess = () => {
        db.close();
        resolve(
          all.result.map((record) => ({ mapId: record.mapId, binnedAt: record.editor?.binnedAt ?? null })),
        );
      };
      all.onerror = () => reject(all.error);
    };
  });

/** „Moje mapy” lists the open map, duplicates it into a card of its own, moves the duplicate into the
 *  bin with „Przywróć” in a toast and brings it back from the bin, and gives the keyboard back to its
 *  button once closed. */
async function passLibrary(page, { fail, shot, mapId }) {
  await page.locator('.editor-top__library').click();
  const card = (id) => page.locator(`.editor-library .editor-card[data-map-id="${id}"]`);
  if (
    !(await card(mapId)
      .waitFor({ timeout: OPEN_TIMEOUT_MS })
      .then(
        () => true,
        () => false,
      ))
  ) {
    fail('save: „Moje mapy” does not list the saved copy');
    return;
  }
  await shot('library');
  await card(mapId).getByRole('button', { name: 'Powiel' }).click();
  const copied = await page
    .waitForFunction(() => document.querySelectorAll('.editor-library .editor-card').length === 2, null, {
      timeout: OPEN_TIMEOUT_MS,
    })
    .then(
      () => true,
      () => false,
    );
  if (!copied) {
    fail('save: „Powiel” makes no second card');
    return;
  }
  const duplicate = await page.evaluate(
    (open) =>
      [...document.querySelectorAll('.editor-library .editor-card')]
        .map((each) => each.dataset.mapId)
        .find((id) => id !== open),
    mapId,
  );
  await card(duplicate).getByRole('button', { name: 'Usuń' }).click();
  const binned = await page
    .waitForFunction(
      (id) => document.querySelector(`.editor-library .editor-card[data-map-id="${id}"]`) === null,
      duplicate,
    )
    .then(
      () => true,
      () => false,
    );
  const after = await binnedOf(page);
  if (!binned || !after.some((fact) => fact.startsWith(`${duplicate}:`) && !fact.endsWith(':-')))
    fail(`save: „Usuń” does not move the duplicate into the bin (${after.join(', ')})`);
  if (await page.evaluate(() => document.activeElement === document.body))
    fail('save: the keyboard fell to the page body after „Usuń”');
  await shot('library-binned');
  await page.locator('.editor-library__bin').click();
  // Esc closes the innermost dialog alone: the question, never the library under it.
  await page.locator('.editor-library__binhead button').click();
  await page.keyboard.press('Escape');
  const kept = await page.evaluate(() => ({
    library: document.querySelector('dialog.editor-library[open]') !== null,
    dialogs: document.querySelectorAll('dialog[open]').length,
  }));
  if (!kept.library || kept.dialogs !== 1)
    fail(`save: Esc in a question of „Moje mapy” closes more than it (${JSON.stringify(kept)})`);
  await card(duplicate).getByRole('button', { name: 'Przywróć' }).click();
  let restored = false;
  for (let tries = 0; tries < RESTORE_TRIES && !restored; tries++) {
    restored = (await binnedOf(page)).includes(`${duplicate}:-`);
    if (!restored) await page.waitForTimeout(RESTORE_POLL_MS);
  }
  if (!restored) fail('save: „Przywróć” does not bring the duplicate back from the bin');
  await page.keyboard.press('Escape');
  const back = await page.evaluate(
    () => document.activeElement?.classList.contains('editor-top__library') === true,
  );
  if (!back) fail('save: closing „Moje mapy” does not give the keyboard back to its button');
}

/** Moves the map into the bin or takes it out, as another window does: its record at a new revision. */
const setBinned = ({ database, mapId, binnedAt }) =>
  new Promise((resolve) => {
    const opening = indexedDB.open(database);
    opening.onerror = () => resolve(false);
    opening.onsuccess = () => {
      const db = opening.result;
      const txn = db.transaction('records', 'readwrite');
      const records = txn.objectStore('records');
      const read = records.get(mapId);
      read.onsuccess = () => {
        const record = read.result;
        if (record?.editor === undefined) return;
        records.put(
          { ...record, revision: crypto.randomUUID(), editor: { ...record.editor, binnedAt } },
          mapId,
        );
      };
      txn.oncomplete = () => {
        db.close();
        resolve(true);
      };
      txn.onerror = () => resolve(false);
    };
  });

const refusedAs = (kind) => window.__opennorthlandEditor.saver.failure?.kind === kind;

/** A map another window moved into the bin: an autosave says it is there and offers „Przywróć i
 *  zapisz”; once another window takes it out the next edit saves on its own; moved in again, „Przywróć
 *  i zapisz” takes it out with the edits. */
async function passBinned(page, { fail, shot, mapId }) {
  const now = await page.evaluate(() => Date.now());
  await page.evaluate(setBinned, { database: DATABASE, mapId, binnedAt: now });
  await page.evaluate(editMap, { suffix: '', height: RAISED_TO - 6 });
  if (
    !(await page.waitForFunction(refusedAs, 'binned', { timeout: AUTOSAVE_TIMEOUT_MS }).then(
      () => true,
      () => false,
    ))
  ) {
    fail('save: a save of a map moved into the bin does not say it is in the bin');
    return;
  }
  await page.locator('.editor-save').click();
  const offered = await page
    .locator('.editor-savestate:visible .editor-savestate__actions button')
    .allTextContents();
  if (!offered.includes('Przywróć i zapisz'))
    fail(`save: a map in the bin offers no „Przywróć i zapisz” (${offered.join(', ')})`);
  await shot('save-binned');
  await page.keyboard.press('Escape');
  // Another window takes it out of the bin: the next edit saves on its own.
  await page.evaluate(setBinned, { database: DATABASE, mapId, binnedAt: null });
  await page.evaluate(editMap, { suffix: '', height: RAISED_TO - 7 });
  const savedAgain = await page
    .waitForFunction(() => window.__opennorthlandEditor.saver.status === 'saved', null, {
      timeout: AUTOSAVE_TIMEOUT_MS,
    })
    .then(
      () => true,
      () => false,
    );
  if (!savedAgain) fail('save: a map taken out of the bin elsewhere does not save again');
  // Moved in again: „Przywróć i zapisz” takes it out with the edits.
  await page.evaluate(setBinned, { database: DATABASE, mapId, binnedAt: now });
  await page.evaluate(editMap, { suffix: '', height: RAISED_TO - 8 });
  if (
    !(await page.waitForFunction(refusedAs, 'binned', { timeout: AUTOSAVE_TIMEOUT_MS }).then(
      () => true,
      () => false,
    ))
  ) {
    fail('save: a map moved into the bin again does not say so');
    return;
  }
  await page.locator('.editor-save').click();
  await page.locator('.editor-savestate:visible button', { hasText: 'Przywróć i zapisz' }).click();
  const back = await page
    .waitForFunction(() => window.__opennorthlandEditor.saver.status === 'saved', null, {
      timeout: AUTOSAVE_TIMEOUT_MS,
    })
    .then(
      () => true,
      () => false,
    );
  const facts = await binnedOf(page);
  if (!back || !facts.includes(`${mapId}:-`))
    fail(`save: „Przywróć i zapisz” does not take the map out of the bin (${facts.join(', ')})`);
}
