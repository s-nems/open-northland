// The first screen's part of the editor pass, once per run: a refused new-map link's notice, from the
// menu to the first screen, a new small map painted and saved, found in „Moje mapy” and on the first screen again, its file read back
// in from the first screen, a game map opened as a copy from there, and creating another map over
// unsaved work, which asks first. The library
// leaves the browser at the end, so a second run starts as this one did.
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { downloaded } from './map-file.mjs';
import { boxOf, frames } from './page.mjs';
import { DRAG_STEPS, holdsSoon, keyboardStays, PASS_LOCALE } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** A small map and a game map open in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
const STEP_TIMEOUT_MS = 30_000;
/** The name the pass gives its new map. */
const NEW_NAME = 'Nowa mapa (sprawdzenie)';
/** The side of the preset „Mała”. */
const SMALL_SIDE = 150;
/** The game map the pass opens as a copy from the first screen. */
const GAME_MAP = 'wody_nilu';
/** How far a stroke drags, in screen px. */
const DRAG_PX = { x: 90, y: 30 };

/** The menu's backdrop stands under the first screen or a notice with a still of the menu's rotation
 *  shown. */
const menuBackdropShown = () =>
  document.querySelector('.on-hud.editor > .menu-backdrop .menu-backdrop__still.is-visible') !== null;

const editorReady = () =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

const opened = () => {
  const { model, saver } = window.__opennorthlandEditor;
  const { terrain, script } = model.main;
  return {
    kind: model.meta.kind,
    title: model.meta.title[model.meta.language] ?? null,
    copyOf: model.meta.origin.copyOf ?? null,
    width: terrain.width,
    height: terrain.height,
    units: script.units.length,
    lobby: script.lobby !== undefined,
    stored: saver.stored,
    mapId: saver.mapId,
    state: document.querySelector('.editor-save')?.dataset.state ?? null,
    label: document.querySelector('.editor-save__label')?.textContent ?? null,
  };
};

const materialsHash = () => {
  const values = window.__opennorthlandEditor.model.main.terrain.lanes.materials;
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return hash;
};

const savedNow = () => {
  const { saver } = window.__opennorthlandEditor;
  return saver.stored && saver.status === 'saved';
};

const clearLibrary = (database) =>
  new Promise((resolve) => {
    const deleting = indexedDB.deleteDatabase(database);
    deleting.onsuccess = () => resolve(true);
    deleting.onerror = () => resolve(false);
    deleting.onblocked = () => resolve(false);
  });

const waitForEditor = (page) => page.waitForFunction(editorReady, null, { timeout: OPEN_TIMEOUT_MS });

/** The journey of a new author, into `result`: every check that fails is a line of `failures`. */
export async function passFirstScreen(browser, { origin, shots, viewport }, result) {
  const context = await browser.newContext({ viewport, locale: PASS_LOCALE });
  await seedHarnessSettings(context);
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') result.errors.push(message.text());
  });
  page.on('pageerror', (error) => result.errors.push(`${error.message}\n${error.stack ?? ''}`));
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const fail = (message) => result.failures.push(message);
  const shot = (name) => {
    result.lastStep = name;
    return page.screenshot({ path: `${shots}/first-screen-${name}.png` });
  };
  try {
    // A link asking for a kind of map the editor does not make opens a notice over the menu's backdrop.
    await page.goto(`${origin}/?${new URLSearchParams({ editor: '', new: 'unknown', fullscreen: 'off' })}`);
    await page.locator('.editor-notice__note').first().waitFor({ timeout: OPEN_TIMEOUT_MS });
    if (!(await holdsSoon(page, menuBackdropShown)))
      fail("notice: the menu's backdrop does not show under a refused new-map link");
    await shot('notice');

    // The menu's „Edytor map” opens the first screen, the keyboard on „Zacznij od pustej mapy”.
    await page.goto(`${origin}/?${new URLSearchParams({ fullscreen: 'off' })}`);
    await page.getByRole('button', { name: 'Edytor map' }).click();
    await page.locator('.editor-first').waitFor({ timeout: OPEN_TIMEOUT_MS });
    if ((await page.locator('.editor-first__foot button:visible').count()) !== 3)
      fail('first screen: an author with no maps does not see the two files ways and the menu alone');
    if (!(await holdsSoon(page, menuBackdropShown)))
      fail("first screen: the menu's backdrop does not show under it");
    await shot('first');

    // „Nowa mapa” by the keyboard: Enter opens it, the size row's arrows choose „Mała”, Enter creates.
    await page.keyboard.press('Enter');
    const dialog = page.locator('dialog.editor-dialog');
    await dialog.locator('.editor-first__tiles').first().waitFor();
    await page.keyboard.type(NEW_NAME);
    await dialog.locator('.editor-first__tile[data-choice="medium"]').focus();
    await page.keyboard.press('ArrowLeft');
    if (
      (await dialog.locator('.editor-first__tile[data-choice="small"]').getAttribute('aria-checked')) !==
      'true'
    )
      fail('new map: the arrows do not move the size');
    await shot('new-map');
    await dialog.locator('.editor-first__nameinput').focus();
    await page.keyboard.press('Enter');
    await waitForEditor(page);
    const made = await page.evaluate(opened);
    if (made.kind !== 'skirmish' || made.width !== SMALL_SIDE || made.height !== SMALL_SIDE || !made.lobby)
      fail(`new map: not the small skirmish asked for (${JSON.stringify(made)})`);
    if (made.title !== NEW_NAME || made.stored || made.units !== 0 || made.state !== 'copy')
      fail(`new map: not a new unsaved map of that name (${JSON.stringify(made)})`);
    if (!made.label?.startsWith('Nowa mapa')) fail(`new map: the save state reads „${made.label}”`);
    await shot('new-map-open');
    // „Zagraj” on the new map lists its first steps, which lead to the roster's count of players, and
    // starts nothing.
    await page.keyboard.press('F5');
    const playWay = page.locator('dialog.editor-dialog .editor-refusals__way', { hasText: 'Otwórz graczy' });
    if (
      !(await playWay
        .first()
        .waitFor()
        .then(
          () => true,
          () => false,
        ))
    )
      fail('new map: „Zagraj” does not list the missing players with „Otwórz graczy”');
    else {
      await playWay.first().click();
      if (!(await holdsSoon(page, () => document.activeElement?.classList.contains('editor-players__tile'))))
        fail('new map: „Otwórz graczy” in „Zagraj” does not lead to the count of players');
      await page.locator('.editor-stages__tab').first().click();
    }

    // A stroke of ground, then Ctrl+S saves the map at once under its own address.
    const view = await boxOf(page, '.editor-view');
    if (view !== null) {
      await page.keyboard.press('b');
      const before = await page.evaluate(materialsHash);
      const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
      for (const place of [5, 12]) {
        await page.locator('.editor-palette__groups .editor-swatch').nth(place).click();
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.down();
        await page.mouse.move(centre.x + DRAG_PX.x, centre.y + DRAG_PX.y, { steps: DRAG_STEPS });
        await page.mouse.up();
        await frames(page);
        if ((await page.evaluate(materialsHash)) !== before) break;
      }
      if ((await page.evaluate(materialsHash)) === before) fail('new map: a stroke changed no ground');
    }
    await page.keyboard.press('Control+s');
    if (!(await holdsSoon(page, savedNow))) fail('new map: the first Ctrl+S does not save it');
    const saved = await page.evaluate(opened);
    const address = new URL(page.url()).searchParams;
    if (address.get('editor') !== saved.mapId || address.has('new') || address.has('width'))
      fail(`new map: the saved map does not take its own address (${page.url()})`);

    // „Moje mapy” lists it.
    await page.locator('.editor-top__library').click();
    const card = page.locator(`.editor-library .editor-card[data-map-id="${saved.mapId}"]`);
    if (
      !(await card.waitFor().then(
        () => true,
        () => false,
      ))
    )
      fail('library: the new map has no card');
    await shot('library');
    const file = await downloaded(page, () =>
      card.getByRole('button', { name: 'Zapisz do pliku' }).click(),
    ).catch(() => null);
    if (file === null) fail('library: the new map does not save to a file');
    await page.keyboard.press('Escape');
    await keyboardStays(page, fail, 'library: closed');

    // The first screen again: „Moje mapy” opens over it, and closes onto the two cards.
    await page.goto(`${origin}/?${new URLSearchParams({ editor: '', fullscreen: 'off' })}`);
    const listed = page.locator(`.editor-library .editor-card[data-map-id="${saved.mapId}"]`);
    if (
      !(await listed.waitFor({ timeout: OPEN_TIMEOUT_MS }).then(
        () => true,
        () => false,
      ))
    )
      fail('first screen: an author with a map does not find „Moje mapy” open');
    await shot('first-with-maps');
    await page.keyboard.press('Escape');
    const toLibrary = page.locator('.editor-first__foot button').first();
    if (!((await toLibrary.textContent()) ?? '').includes('Moje mapy (1)'))
      fail('first screen: the way back to „Moje mapy” does not count the map');
    await keyboardStays(page, fail, 'first screen: „Moje mapy” closed');

    // „Wczytaj z pliku” on the first screen reads the map's file in and opens it in the editor.
    if (file !== null) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.locator('.editor-first__foot .editor-library__load').click(),
      ]);
      await chooser.setFiles(file.path);
      await waitForEditor(page);
      const read = await page.evaluate(opened);
      if (!read.stored || read.mapId === saved.mapId || read.width !== SMALL_SIDE)
        fail(`first screen: the file read in does not open as a map of its own (${JSON.stringify(read)})`);
      await page.goto(`${origin}/?${new URLSearchParams({ editor: '', fullscreen: 'off' })}`);
      await page.locator('.editor-library .editor-card').first().waitFor({ timeout: OPEN_TIMEOUT_MS });
      await page.keyboard.press('Escape');
    }

    // A game map from „Wszystkie mapy z gry” opens as an unsaved copy.
    await page.getByRole('button', { name: 'Wszystkie mapy z gry' }).click();
    await dialog.locator(`button[data-map-id="${GAME_MAP}"]`).click();
    await waitForEditor(page);
    const copy = await page.evaluate(opened);
    if (copy.copyOf !== GAME_MAP || copy.stored)
      fail(`copy: the game map does not open as a copy (${JSON.stringify(copy)})`);

    // An unsaved change, then „Nowa mapa” from „Moje mapy” asks before the copy is left.
    await page.locator('.editor-mapname').fill(`${copy.title} (zmiana)`);
    await page.keyboard.press('Enter');
    await page.locator('.editor-top__library').click();
    await page.locator('.editor-library__actions button').first().click();
    await dialog.locator('.editor-first__nameinput').waitFor();
    await page.keyboard.press('Enter');
    const asked = page.locator('dialog.editor-dialog[aria-label="Mapa nie jest zapisana"]');
    if (
      !(await asked.waitFor().then(
        () => true,
        () => false,
      ))
    )
      fail('copy: creating a map over unsaved work does not ask first');
    else {
      await shot('leave-question');
      await asked.getByRole('button', { name: 'Zostań w edytorze' }).click();
      if ((await page.evaluate(opened)).mapId !== copy.mapId) fail('copy: „Zostań w edytorze” left the map');
    }
  } catch (error) {
    fail(`stopped: ${error.message.split('\n')[0]}`);
    await shot('stopped').catch(() => undefined);
  } finally {
    if (!(await page.evaluate(clearLibrary, DATABASE).catch(() => false)))
      fail('first screen: the library could not be emptied');
    await context.close();
  }
}
