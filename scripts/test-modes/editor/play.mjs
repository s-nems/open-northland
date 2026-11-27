// „Zagraj”'s part of the editor pass, in a browser context of its own: a draft lists why the game
// refuses it, with the way to the fix, and starts nothing; the undo takes the refusal away. The round
// trip into a match and back is the editor journey's (`packages/app/test-e2e/editor-journey.ts`).
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { holdsSoon, keyboardStays, PASS_LOCALE, STEP_TIMEOUT_MS } from './steps.mjs';

const DATABASE = 'open-northland-installed-maps';
/** The stage the pass asks from. */
const STAGE = 'rules';
/** A map opens in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;

const editorOpen = () =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor !== undefined;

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
  } finally {
    if (!(await page.evaluate(dropLibrary, DATABASE).catch(() => false)))
      fail('play: the copy could not leave the library');
    await context.close();
  }
}
