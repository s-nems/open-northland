// The Teksty i pliki stage's part of the editor pass: a text of the table undone and redone, the
// briefing pages with their pictures, a paragraph of a converted page written in place, and the map's
// files with an upload undone and redone.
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
  await passConvertedPage(pass);
  await passFiles(pass);
}

/** The first converted page of the main map that holds a paragraph in the map's language, as its
 *  place among the pages; -1 when the map has none. */
const convertedPageAt = () => {
  const { model } = window.__opennorthlandEditor;
  return model.main.briefing.pages.findIndex(
    (page) =>
      'converted' in page &&
      (page.converted[model.meta.language] ?? []).some((block) => block.kind === 'text'),
  );
};

/** Every converted page of the main map without the words of its paragraphs: the blocks, pictures,
 *  views of the map, colours and recordings an edit of a text must keep. */
const convertedFrames = () => {
  const { pages } = window.__opennorthlandEditor.model.main.briefing;
  const framed = (blocks) => blocks.map((block) => (block.kind === 'text' ? { ...block, text: '' } : block));
  return JSON.stringify(
    pages.map((page) =>
      'converted' in page
        ? [
            Object.entries(page.converted).map(([language, blocks]) => [language, framed(blocks)]),
            page.voices,
          ]
        : null,
    ),
  );
};

/** A paragraph of a converted page is written in place and is one step: the page keeps every other
 *  block through the edit, its undo and its redo, and each opens the page on the paragraph. The pass
 *  leaves the step undone, so the map's history ends as it began. */
async function passConvertedPage(pass) {
  const { page, fail, shot } = pass;
  const at = await page.evaluate(convertedPageAt);
  if (at < 0) return;
  await page.locator('.editor-pages__row').nth(at).click();
  const field = '.editor-pages__paragraphs textarea';
  const paragraph = page.locator(field).first();
  await paragraph.waitFor();
  const frames = await page.evaluate(convertedFrames);
  const kept = async (when) => {
    if ((await page.evaluate(convertedFrames)) !== frames)
      fail(`texts: a converted page ${when} lost a block, a picture or a view of the map`);
  };
  await paragraph.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(CHANGED_SUFFIX);
  const edited = { field, text: (await paragraph.inputValue()).trim() };
  await page.keyboard.press('Tab');
  const holds = ({ field, text, want }) => (document.querySelector(field)?.value === text) === want;
  if (!(await holdsSoon(page, holds, { ...edited, want: true })))
    fail('texts: the paragraph of a converted page does not take the typed text');
  await kept('edited');
  await shot('texts-page-paragraph');
  await undoRedo(pass, 'texts: a paragraph of a converted page', 'texts', holds, edited);
  await kept('edited again by a redo');
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, holds, { ...edited, want: false })))
    fail('texts: the paragraph of a converted page is not undone');
  await kept('with its edit undone');
  if (!(await page.evaluate((field) => document.activeElement === document.querySelector(field), field)))
    fail('texts: an undone paragraph does not take the keyboard');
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

/** The meta document and the script as text, which an undo gives back exactly. */
const kindDocuments = () => {
  const { model } = window.__opennorthlandEditor;
  return {
    kind: model.meta.kind,
    text: JSON.stringify([model.meta, model.main.script]),
    meta: Object.fromEntries(Object.entries(model.meta).map(([key, value]) => [key, JSON.stringify(value)])),
    script: Object.fromEntries(
      Object.entries(model.main.script).map(([key, value]) => [key, JSON.stringify(value)]),
    ),
  };
};

/** The fields of the meta document and the script that differ from `before`, the next undo step and
 *  what holds the keyboard. */
const differing = (before) => {
  const { model, history } = window.__opennorthlandEditor;
  const at = document.activeElement;
  const fields = (document, held, name) =>
    [...new Set([...Object.keys(document), ...Object.keys(held)])]
      .filter((key) => JSON.stringify(document[key]) !== held[key])
      .map((key) => `${name}.${key}`);
  return [
    ...fields(model.meta, before.meta, 'meta'),
    ...fields(model.main.script, before.script, 'script'),
    `next undo ${history.nextUndo?.name.key ?? 'none'}`,
    `keyboard on ${at?.tagName ?? 'nothing'}.${at?.className ?? ''}`,
  ];
};

/** „Rodzaj mapy” turns the map into the other kind after its dialog, as one step of the stage whose
 *  undo gives back the documents exactly and whose redo the kind again; the map is left as it was. */
export async function passKind(pass) {
  const { page, fail, shot, stageTab, innerTab } = pass;
  await stageTab('texts').click();
  await innerTab('.editor-texts', TEXTS_TABS, 'map').click();
  const before = await page.evaluate(kindDocuments);
  const other =
    before.kind === 'skirmish'
      ? { kind: 'scenario', name: 'Scenariusz' }
      : { kind: 'skirmish', name: 'Potyczka' };
  await page.locator('.editor-texts__kind button', { hasText: other.name }).click();
  const dialog = page.locator(`dialog.editor-dialog[aria-label="Zmienić rodzaj mapy na: ${other.name}?"]`);
  await dialog.waitFor();
  if ((await dialog.locator('.editor-texts__kindlist li').count()) < 2)
    fail('kind: the dialog does not list what changes and what stays');
  await shot('kind');
  await dialog.getByRole('button', { name: `Zmień na: ${other.name}` }).click();
  const kindIs = ({ kind }) => window.__opennorthlandEditor.model.meta.kind === kind;
  if (!(await holdsSoon(page, kindIs, other))) fail(`kind: the map did not become a ${other.kind}`);
  const step = await page.evaluate(() => window.__opennorthlandEditor.history.nextUndo);
  if (step?.stage !== 'texts' || !step.name.key.startsWith('texts.steps.to'))
    fail(`kind: the change is no step of Teksty i pliki (${JSON.stringify(step?.name)})`);
  await keyboardStays(page, fail, 'kind: changed');
  await page.keyboard.press('Control+z');
  const same = ({ text }) => {
    const { model } = window.__opennorthlandEditor;
    return JSON.stringify([model.meta, model.main.script]) === text;
  };
  if (!(await holdsSoon(page, same, before)))
    fail(
      `kind: its undo does not give back the documents exactly (${(await page.evaluate(differing, before)).join(', ')})`,
    );
  await page.keyboard.press('Control+Shift+z');
  if (!(await holdsSoon(page, kindIs, other))) fail('kind: its redo does not change the kind again');
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, same, before))) fail('kind: the map is not left as it was');
  await keyboardStays(page, fail, 'kind: undone');
}
