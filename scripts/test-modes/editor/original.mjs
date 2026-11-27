// The original-format entrance's part of the editor pass, once per run: synthetic maps in the old
// game's format, built in the page from the importer's own test support and written to a temporary
// folder, go in from the first screen. A lone map.dat cut short and an empty folder are refused beside
// the buttons, a folder of three maps lists two to choose and names the one that does not convert,
// and a folder of one map opens in the editor with „Mapa wczytana”, which names its draft's player as
// the editor does and leads to Sprawdzenie. The library leaves the browser at the end.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { keyboardStays, PASS_LOCALE } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** A conversion of a small map takes a second; a loaded machine takes far longer. */
const LOAD_TIMEOUT_MS = 180_000;
const STEP_TIMEOUT_MS = 30_000;
/** The bytes of map.dat a cut-short copy keeps: its first chunk's header and less than its payload. */
const CUT_BYTES = 40;
const EMPTY_FOLDER = 'W tym folderze nie ma plików. Wybierz folder, w którym leży map.dat.';
const SUPPORT = resolve(import.meta.dirname, '../../../packages/map-import/test/support/maps.ts');

/** The synthetic files the pass loads, each path's bytes as numbers, built by the importer's test
 *  support in the page. Runs in the page. */
async function syntheticMaps({ support, cut }) {
  const maps = await import(support);
  const out = {};
  const add = (prefix, files) => {
    for (const [path, data] of Object.entries(files))
      out[`${prefix}/${path}`] = Array.from(typeof data === 'string' ? new TextEncoder().encode(data) : data);
  };
  add('Dolina', maps.plaintextMap('Dolina'));
  add('Paczka/Pierwsza', maps.plaintextMap('Pierwsza'));
  add('Paczka/Druga', maps.plaintextMap('Druga'));
  add('Paczka/Zepsuta', { ...maps.plaintextMap('Zepsuta'), 'map.dat': maps.mapDat().slice(0, cut) });
  out['Urwana/map.dat'] = Array.from(maps.mapDat().slice(0, cut));
  return out;
}

const clearLibrary = (database) =>
  new Promise((done) => {
    const deleting = indexedDB.deleteDatabase(database);
    deleting.onsuccess = () => done(true);
    deleting.onerror = () => done(false);
    deleting.onblocked = () => done(false);
  });

/** The journey of an author with maps of the old game, into `result`. */
export async function passOriginal(browser, { origin, shots, viewport }, result) {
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
    return page.screenshot({ path: `${shots}/original-${name}.png` });
  };
  const folder = await mkdtemp(join(tmpdir(), 'editor-pass-original-'));
  const pick = async (button, path) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator(`.editor-first__foot ${button}`).click(),
    ]);
    await chooser.setFiles(path);
  };
  try {
    await page.goto(`${origin}/?${new URLSearchParams({ editor: '', fullscreen: 'off' })}`);
    await page.locator('.editor-first').waitFor({ timeout: LOAD_TIMEOUT_MS });
    const files = await page.evaluate(syntheticMaps, { support: `/@fs${SUPPORT}`, cut: CUT_BYTES });
    for (const [path, bytes] of Object.entries(files)) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), Uint8Array.from(bytes));
    }

    // A lone map.dat cut short: one sentence beside the buttons, which keep the keyboard.
    await pick('.editor-library__load', join(folder, 'Urwana/map.dat'));
    const refusal = page.locator('.editor-first .editor-library__file .is-refused');
    const refused = await refusal
      .waitFor({ timeout: LOAD_TIMEOUT_MS })
      .then(() => refusal.textContent())
      .catch(() => null);
    if (
      refused !==
      'Nie wczytano pliku „map.dat”. Nie umiem odczytać terenu mapy: plik map.dat jest uszkodzony albo pochodzi z innej gry.'
    )
      fail(`original: a lone map.dat cut short is refused as „${refused}”`);
    await keyboardStays(page, fail, 'original: refused');
    await shot('refused');

    // An empty folder: the browser's picker gives no file, and the line says so.
    await mkdir(join(folder, 'Pusty'), { recursive: true });
    await pick('.editor-library__folder', join(folder, 'Pusty'));
    const emptied = await page
      .waitForFunction(
        (sentence) =>
          document.querySelector('.editor-first .editor-library__file .is-refused')?.textContent === sentence,
        EMPTY_FOLDER,
        { timeout: STEP_TIMEOUT_MS },
      )
      .then(
        () => true,
        () => false,
      );
    if (!emptied) fail('original: an empty folder says nothing beside the buttons');

    // A folder of three maps: two to tick, the third named with its reason, then the summary over
    // „Moje mapy”, whose cards hold the two maps.
    await pick('.editor-library__folder', join(folder, 'Paczka'));
    const choice = page.locator('dialog.editor-dialog .editor-mapfile__choices');
    if (
      !(await choice.waitFor({ timeout: LOAD_TIMEOUT_MS }).then(
        () => true,
        () => false,
      ))
    ) {
      fail('original: a folder of several maps lists none to choose');
      return;
    }
    const boxes = await choice.locator('input[type="checkbox"]:checked').count();
    const refusedRows = await choice.locator('.editor-mapfile__choice--refused').count();
    if (boxes !== 2 || refusedRows !== 1)
      fail(`original: the choice ticks ${boxes} maps and names ${refusedRows} that do not convert`);
    await shot('choose');
    await page.locator('dialog.editor-dialog .on-button--primary').click();
    const summary = page.locator('dialog.editor-dialog[aria-label="Wczytano 2 z 3 map"]');
    if (
      !(await summary.waitFor({ timeout: LOAD_TIMEOUT_MS }).then(
        () => true,
        () => false,
      ))
    )
      fail('original: no summary „Wczytano 2 z 3 map” after the choice');
    else {
      if (!(await summary.textContent())?.includes('„Moich mapach”'))
        fail('original: the summary does not say the copies are in „Moje mapy”');
      await shot('several');
      await summary.locator('.editor-dialog__foot .on-button--primary').click();
      await keyboardStays(page, fail, 'original: summary closed');
    }
    if ((await page.locator('.editor-library .editor-card').count()) !== 2)
      fail('original: „Moje mapy” does not hold the two maps chosen');
    await page.keyboard.press('Escape');

    // A folder of one map converts, goes into the library and opens in the editor with what its
    // conversion carried over.
    await pick('.editor-library__folder', join(folder, 'Dolina'));
    const opened = await page
      .waitForFunction(
        () =>
          window.__opennorthlandEditor !== undefined &&
          document.querySelector('.boot-card') === null &&
          document.querySelector('dialog.editor-dialog[aria-label="Mapa wczytana"]') !== null,
        null,
        { timeout: LOAD_TIMEOUT_MS },
      )
      .then(
        () => true,
        () => false,
      );
    if (!opened) fail('original: a folder of one map does not open with „Mapa wczytana”');
    else {
      const stored = await page.evaluate(() => window.__opennorthlandEditor.saver.stored);
      if (!stored) fail('original: the map opened is not the one the library holds');
      const dialog = page.locator('dialog.editor-dialog[aria-label="Mapa wczytana"]');
      const said = (await dialog.textContent()) ?? '';
      if (!said.includes('„Moich mapach”') || !said.includes('Gracz 0 (niebieski)'))
        fail(`original: „Mapa wczytana” says „${said}”`);
      const foot = await dialog.locator('.editor-dialog__foot button').allTextContents();
      if (foot.join('|') !== 'Otwórz Sprawdzenie|OK')
        fail(`original: „Mapa wczytana” offers ${foot.join(', ')}`);
      await shot('converted');
      await dialog.locator('.editor-dialog__foot .on-button--primary').click();
      await keyboardStays(page, fail, 'original: „Mapa wczytana” closed');
    }
  } catch (error) {
    fail(`stopped: ${error.message.split('\n')[0]}`);
    await shot('stopped').catch(() => undefined);
  } finally {
    await rm(folder, { recursive: true, force: true });
    if (!(await page.evaluate(clearLibrary, DATABASE).catch(() => false)))
      fail('original: the library could not be emptied');
    await context.close();
  }
}
