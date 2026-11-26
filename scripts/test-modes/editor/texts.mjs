// The Teksty i pliki stage's part of the editor pass: a text of the table undone and redone, the
// briefing pages with their pictures, and the map's files with an upload undone and redone.
import { focusInside, frames, plainPng } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, SETTLE_FRAMES, undoRedo } from './steps.mjs';

const TEXTS_TABS = ['map', 'ruleTexts', 'pages', 'files'];
/** The picture the pass uploads: small, and a colour no map file has. */
const UPLOAD = { name: 'sprawdzenie.png', side: 16, colour: [200, 40, 160] };

export async function passTexts(pass) {
  const { page, result, fail, shot, stageTab, innerTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('texts').click();
  await page.locator('.editor-texts').waitFor();
  result.stageMs.texts = Date.now() - openedAt;
  await shot('texts');

  // A text of the table is one step. End, typing and Enter, as an author writes, keep the next cell
  // in view; Esc there puts its text back and leaves Ctrl+Z to the history.
  await innerTab('.editor-texts', TEXTS_TABS, 'ruleTexts').click();
  const first = page.locator('.editor-texts__cellbox[data-slot="0"] textarea').first();
  await first.waitFor({ state: 'attached' });
  const label = await first.getAttribute('aria-label');
  const cell = page.locator(`.editor-texts__cellbox textarea[aria-label="${label}"]`);
  await cell.click();
  await page.keyboard.press('End');
  await page.keyboard.type(CHANGED_SUFFIX);
  const changed = { label, text: await cell.inputValue() };
  await page.keyboard.press('Enter');
  const holds = ({ label, text, want }) =>
    (document.querySelector(`.editor-texts__cellbox textarea[aria-label="${label}"]`)?.value === text) ===
    want;
  if (!(await holdsSoon(page, holds, { ...changed, want: true })))
    fail('texts: the typed text does not stay');
  await frames(page, SETTLE_FRAMES);
  if (!(await focusInside(page, '.editor-texts__scroll')))
    fail('texts: Enter leaves the next cell out of view');
  await page.keyboard.type('Y');
  await page.keyboard.press('Escape');
  await shot('texts-table');
  await undoRedo(pass, 'texts: a text of the table', 'texts', holds, changed);

  // A rule's „Gdzie” opens it in Reguły and the trail leads back, the keyboard on a control each time.
  const where = page.locator('.editor-texts__link:not([hidden])').filter({ hasText: /^#\d/ }).first();
  if ((await where.count()) > 0) {
    await where.click();
    if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true')
      fail('texts: „Gdzie” does not open Reguły');
    await keyboardStays(page, fail, 'texts: „Gdzie” opened Reguły');
    await page.locator('.editor-trail__way:visible').first().click();
    await keyboardStays(page, fail, 'texts: the trail led back from Reguły');
  }

  // Every page of the briefing is listed, and the first opens with its pictures.
  await innerTab('.editor-texts', TEXTS_TABS, 'pages').click();
  const pages = await page.locator('.editor-pages__row').count();
  if (pages !== facts.pages) fail(`texts: „Odprawy” lists ${pages} of ${facts.pages} pages`);
  if (pages > 0) await page.locator('.editor-pages__row').first().click();
  await frames(page);
  const broken = await page.$$eval(
    '.editor-texts img',
    (images) =>
      images.filter((image) => image.complete && image.naturalWidth === 0 && image.src !== '').length,
  );
  if (broken > 0) fail(`texts: ${broken} pictures of the briefing do not show`);
  await shot('texts-pages');
  await passFiles(pass);
}

/** Every file of the map is listed with its bytes, a picture previews, a recording plays, and an
 *  upload is one step. */
async function passFiles(pass) {
  const { page, fail, shot, innerTab, facts } = pass;
  await innerTab('.editor-texts', TEXTS_TABS, 'files').click();
  const settledRows = '.editor-files__row:not(.editor-files__row--pending)';
  const listed = await page.locator(settledRows).count();
  if (listed !== facts.assets) fail(`texts: „Pliki” lists ${listed} of ${facts.assets} files`);
  if (facts.held !== facts.assets) fail(`texts: the map opened ${facts.held} of its ${facts.assets} files`);
  const unheld = await page.locator('.editor-files__actions .on-button[aria-disabled="true"]').count();
  if (unheld > 0) fail(`texts: ${unheld} files show no preview or playback`);
  await shot('texts-files');
  const look = (asset) =>
    page.locator(`.editor-files__row[data-asset="${asset}"] .editor-files__actions .on-button`).first();
  if (facts.picture !== null) {
    await look(facts.picture).click();
    const shown = await holdsSoon(
      page,
      () => (document.querySelector('.editor-files__preview')?.naturalWidth ?? 0) > 0,
      null,
    );
    if (!shown) fail('texts: a picture of the map does not preview');
    await shot('texts-files-preview');
    await page.keyboard.press('Escape');
    await keyboardStays(page, fail, 'texts: the preview closed');
  }
  if (facts.recording !== null) {
    await look(facts.recording).click();
    await frames(page);
    await look(facts.recording).click();
  }
  await page.setInputFiles('.editor-files input[type="file"][multiple]', {
    name: UPLOAD.name,
    mimeType: 'image/png',
    buffer: plainPng(UPLOAD.side, UPLOAD.side, UPLOAD.colour),
  });
  const count = { selector: settledRows, rows: listed + 1 };
  const uploaded = ({ selector, rows, want }) =>
    (document.querySelectorAll(selector).length === rows) === want;
  if (!(await holdsSoon(page, uploaded, { ...count, want: true })))
    fail('texts: the uploaded picture is not listed');
  await shot('texts-files-uploaded');
  await undoRedo(pass, 'texts: an uploaded file', 'texts', uploaded, count);
}
