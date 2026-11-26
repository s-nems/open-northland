// One map's pass through the editor: open it, read every landed stage with the map's own content,
// make a change in each as an author would, undo and redo it, and find a rule's marks on the map.
import { resolve } from 'node:path';
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { boxOf, frames, markPixelsNear, plainPng, pointOfNode, positionAt } from './page.mjs';

/** The editor's stages in the order of their tabs. */
const STAGE_TABS = ['terrain', 'objects', 'players', 'rules', 'texts', 'check'];
const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'];
const TEXTS_TABS = ['map', 'ruleTexts', 'pages', 'files'];
/** A 650 x 650 map opens in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
const STEP_TIMEOUT_MS = 30_000;
/** The pointer's second spot, away from the first, in px. */
const POINTER_MOVE_PX = { x: 120, y: 70 };
/** How far from its node a mark's diamond is looked for, and the least of its pixels that counts. */
const MARK_RADIUS_PX = 12;
const MIN_MARK_PIXELS = 6;
/** Nodes in from the map's edge a place the pass looks for stands: the edge's nodes read off the map. */
const EDGE_MARGIN_NODES = 4;
/** The picture the pass uploads: small, and a colour no map file has. */
const UPLOAD = { name: 'sprawdzenie.png', side: 16, colour: [200, 40, 160] };
const CHANGED_SUFFIX = ' (sprawdzenie)';
/** The line the loading card logs as each of its steps begins. */
const BOOT_PHASE_LINE = /^\[boot\] phase \{phase: (\w+)\}/;
/** The steps the pass made: a rule's name, a text and an upload. */
const PASS_STEPS = 3;
/** Frames for the view to draw what a choice moved or marked. */
const SETTLE_FRAMES = 4;

/** What the map holds, read through the editor's debug handle, and the rule whose place the pass finds
 *  on the map: the first rule that names a point, else an area or a square, at least `margin` nodes in
 *  from the map's edge, where „Pozycja” names the node under the pointer. */
function readMap(margin) {
  const { model } = window.__opennorthlandEditor;
  const script = model.main.script;
  const rules = script.folders.flatMap((folder) => folder.rules);
  const kinds = ['point', 'area', 'square'];
  // The half-cell lattice has two nodes a cell each way.
  const nodes = { width: model.main.terrain.width * 2, height: model.main.terrain.height * 2 };
  const inside = ({ hx, hy }) =>
    hx >= margin && hy >= margin && hx < nodes.width - margin && hy < nodes.height - margin;
  const places = script.places.filter(inside).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  let marked = null;
  for (const place of places) {
    const index = rules.findIndex((rule) => JSON.stringify(rule).includes(`":"${place.id}"`));
    if (index >= 0) {
      marked = { number: index + 1, id: rules[index].id, place };
      break;
    }
  }
  const { assets } = model.meta;
  return {
    rules: rules.length,
    marked,
    groups: script.groups.length,
    pages: model.main.briefing.pages.length,
    assets: assets.length,
    held: assets.filter((asset) => model.assetFiles.get(asset.id) !== undefined).length,
    picture: assets.find((asset) => asset.type === 'image/png')?.id ?? null,
    recording: assets.find((asset) => asset.type === 'audio/ogg')?.id ?? null,
    addons: Object.entries(script.modules)
      .filter(([, form]) => form !== null && form !== undefined)
      .map(([name]) => name),
  };
}

/** The next undo and redo steps: their stage and the key of their name. */
const historySteps = () => {
  const { history } = window.__opennorthlandEditor;
  const read = (step) => (step === null ? null : { stage: step.stage, key: step.name.key });
  return { undo: read(history.nextUndo), redo: read(history.nextRedo) };
};

/** Whether the map holds rule `id` named `label`, as `want` says, and the rule's open name field shows
 *  the name the map holds. */
const ruleNamed = ({ id, label, want }) => {
  const held = window.__opennorthlandEditor.model.main.script.folders
    .flatMap((folder) => folder.rules)
    .find((rule) => rule.id === id)?.label;
  const field = [...document.querySelectorAll('.editor-rule__name')].find(
    (node) => node.offsetParent !== null,
  );
  return (held === label) === want && field?.value === held;
};

/** Resolves true once `check(arg)` holds in the page, false when it does not within the step's time. */
const holdsSoon = (page, check, arg) =>
  page.waitForFunction(check, arg).then(
    () => true,
    () => false,
  );

/**
 * Opens `mapId` in the editor at `origin` in a fresh page of `browser` and works it through; every
 * check that fails is a line of `failures`, and the page's errors a line of `errors`.
 */
export async function passMap(browser, { origin, mapId, shots, viewport }) {
  const result = {
    mapId,
    openMs: null,
    phases: [],
    stageMs: {},
    facts: null,
    steps: [],
    failures: [],
    errors: [],
    warnings: [],
  };
  const page = await browser.newPage({ viewport });
  await seedHarnessSettings(page);
  let openedAt = Date.now();
  page.on('console', (message) => {
    const phase = BOOT_PHASE_LINE.exec(message.text());
    if (phase !== null) result.phases.push({ phase: phase[1], ms: Date.now() - openedAt });
    if (message.type() === 'error') result.errors.push(message.text());
    if (message.type() === 'warning') result.warnings.push(message.text());
  });
  page.on('pageerror', (error) => result.errors.push(`${error.message}\n${error.stack ?? ''}`));
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const pass = {
    page,
    result,
    fail: (message) => result.failures.push(message),
    shot: (name) => page.screenshot({ path: resolve(shots, `${mapId}-${name}.png`) }),
    stageTab: (stage) => page.locator('.editor-stages__tab').nth(STAGE_TABS.indexOf(stage)),
    innerTab: (root, tabs, tab) => page.locator(`${root} .editor-tabs .on-tab`).nth(tabs.indexOf(tab)),
    facts: null,
    renamed: null,
  };
  try {
    openedAt = Date.now();
    await page.goto(
      `${origin}/?${new URLSearchParams({ editor: mapId, fullscreen: 'off', weather: 'clear' })}`,
    );
    await page.waitForFunction(
      () =>
        document.querySelector('.boot-card') === null &&
        document.querySelector('.editor-status') !== null &&
        window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    result.openMs = Date.now() - openedAt;
    pass.facts = await page.evaluate(readMap, EDGE_MARGIN_NODES);
    result.facts = pass.facts;
    await passTerrain(pass);
    await passRules(pass);
    await passTexts(pass);
    await passUndoAcross(pass);
  } catch (error) {
    pass.fail(`stopped: ${error.message.split('\n')[0]}`);
    await pass.shot('stopped').catch(() => undefined);
  } finally {
    await page.close();
  }
  return result;
}

/** Undo then redo the step just made on `stage`; `holds(arg)` answers whether the map holds the change
 *  as `arg.want` says. */
async function undoRedo({ page, result, fail }, what, stage, holds, arg) {
  const made = await page.evaluate(historySteps);
  result.steps.push(made.undo?.key ?? null);
  if (made.undo?.stage !== stage || made.redo !== null) fail(`${what}: no step of ${stage} to undo`);
  for (const [keys, want, done] of [
    ['Control+z', false, 'undone'],
    ['Control+Shift+z', true, 'redone'],
  ]) {
    await page.keyboard.press(keys);
    if (!(await holdsSoon(page, holds, { ...arg, want }))) fail(`${what}: not ${done}`);
    await keyboardStays(page, fail, `${what} ${done}`);
  }
}

/** UI.md: the keyboard never drops to the page's body after an edit or a step. */
async function keyboardStays(page, fail, after) {
  if (await page.evaluate(() => document.activeElement === document.body))
    fail(`${after}: the keyboard fell to the page body`);
}

/** The pointer reaches the map through every layer over it, and „Pozycja” and the hex line follow. */
async function passTerrain({ page, fail, shot }) {
  const view = await boxOf(page, '.editor-view');
  if (view === null) {
    fail('terrain: the map view does not show');
    return;
  }
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const first = await positionAt(page, centre.x, centre.y);
  const second = await positionAt(page, centre.x + POINTER_MOVE_PX.x, centre.y + POINTER_MOVE_PX.y);
  if (typeof first === 'string' || typeof second === 'string')
    fail(`terrain: „Pozycja” reads „${first}” and „${second}” over the map`);
  else if (first.hx === second.hx && first.hy === second.hy)
    fail('terrain: „Pozycja” does not follow the pointer');
  if (((await page.locator('.editor-hexline').textContent()) ?? '').trim() === '')
    fail('terrain: the hex line is empty over the map');
  await shot('terrain');
}

async function passRules(pass) {
  const { page, result, fail, shot, stageTab, innerTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('rules').click();
  await page.locator('.editor-rules__row').first().waitFor();
  result.stageMs.rules = Date.now() - openedAt;
  const listed = (await page.locator('.editor-rules__summary').textContent()) ?? '';
  if (!listed.startsWith(String(facts.rules)))
    fail(`rules: the list says „${listed}” of ${facts.rules} rules`);
  await shot('rules');

  // The map pane shows the marks; a narrow window opens with it hidden.
  if ((await boxOf(page, '.editor-view')) === null) await page.keyboard.press('m');
  const pane = await boxOf(page, '.editor-view');
  if (pane === null) {
    fail('rules: the map pane does not open');
    return;
  }
  const at = await positionAt(page, pane.x + pane.width / 2, pane.y + pane.height / 2);
  if (typeof at === 'string') fail(`rules: „Pozycja” reads „${at}” over the map pane`);

  // The other tabs list what the map holds; the first group and signal chosen show on the map.
  const groups = await page.locator('.editor-rules .editor-tabs .on-tab .on-tab__count').nth(2).textContent();
  if (Number(groups) !== facts.groups) fail(`rules: „Grupy” counts ${groups} of ${facts.groups}`);
  for (const tab of ['groups', 'signals']) {
    await innerTab('.editor-rules', RULES_TABS, tab).click();
    const first = page.locator('.editor-things__row:visible').first();
    if ((await first.count()) > 0) await first.click();
    await frames(page);
    await shot(`rules-${tab}`);
  }
  await passAddons(pass);
  await passRuleMarks(pass, pane);
}

/** Every add-on of „Dodatki” opens its form. */
async function passAddons({ page, fail, shot, innerTab }) {
  await innerTab('.editor-rules', RULES_TABS, 'addons').click();
  const rows = page.locator('.editor-addons__row');
  const count = await rows.count();
  if (count === 0) fail('rules: „Dodatki” lists no add-on');
  for (let index = 0; index < count; index++) {
    await rows.nth(index).click();
    await frames(page);
    const form = ((await page.locator('.editor-addons__detail').textContent()) ?? '').trim();
    if (form === '') fail(`rules: add-on ${index + 1} of „Dodatki” opens no form`);
    await shot(`rules-addon-${index + 1}`);
  }
}

/** A place chosen in „Miejsca” comes into view; the rule that names it, opened, draws its mark on that
 *  node; and the rule's new name is one step. */
async function passRuleMarks(pass, pane) {
  const { page, fail, shot, innerTab, facts } = pass;
  const marked = facts.marked;
  if (marked === null) return;
  await innerTab('.editor-rules', RULES_TABS, 'places').click();
  const placeRow = page.locator(`.editor-things__row[data-id="${marked.place.id}"]`);
  const scroller = page.locator('.editor-things__scroll:visible').first();
  // The list draws the rows in view; it scrolls until the place's row is drawn.
  while ((await placeRow.count()) === 0) {
    const moved = await scroller.evaluate((node) => {
      const top = node.scrollTop;
      node.scrollBy(0, node.clientHeight / 2);
      return node.scrollTop !== top;
    });
    await frames(page, 1);
    if (!moved) break;
  }
  await placeRow.click();
  await frames(page, SETTLE_FRAMES);
  await innerTab('.editor-rules', RULES_TABS, 'rules').click();
  await frames(page, SETTLE_FRAMES);
  const before = await page.screenshot({ clip: pane });
  const search = page.locator('.editor-rules input[type="search"]');
  await search.fill(`#${marked.number}`);
  await page.locator(`.editor-rules__row[data-rule="${marked.id}"]`).click();
  const name = page.locator('.editor-rule__name:visible');
  await name.waitFor();
  await frames(page, SETTLE_FRAMES);
  const after = await page.screenshot({ clip: pane });
  await shot('rules-opened');
  const node = { hx: marked.place.hx, hy: marked.place.hy };
  const point = await pointOfNode(page, pane, node);
  if (point === null)
    fail(`rules: place ${marked.place.id} at ${node.hx}, ${node.hy} is not under the map pane`);
  else if ((await markPixelsNear(page, before, after, pane, point, MARK_RADIUS_PX)) < MIN_MARK_PIXELS)
    fail(`rules: rule #${marked.number} draws no mark at its place ${marked.place.id}`);

  const original = await name.inputValue();
  pass.renamed = { id: marked.id, label: `${original}${CHANGED_SUFFIX}`, original };
  await name.fill(pass.renamed.label);
  await name.press('Enter');
  if (!(await holdsSoon(page, ruleNamed, { ...pass.renamed, want: true })))
    fail('rules: the typed rule name does not reach the map');
  await undoRedo(pass, 'rules: the rule name', 'rules', ruleNamed, pass.renamed);
  await search.fill('');
}

async function passTexts(pass) {
  const { page, result, fail, shot, stageTab, innerTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('texts').click();
  await page.locator('.editor-texts').waitFor();
  result.stageMs.texts = Date.now() - openedAt;
  await shot('texts');

  // A text of the table in the required language is one step.
  await innerTab('.editor-texts', TEXTS_TABS, 'ruleTexts').click();
  const first = page.locator('.editor-texts__cellbox[data-slot="0"] textarea').first();
  await first.waitFor({ state: 'attached' });
  const label = await first.getAttribute('aria-label');
  const cell = page.locator(`.editor-texts__cellbox textarea[aria-label="${label}"]`);
  const changed = { label, text: `${await cell.inputValue()}${CHANGED_SUFFIX}` };
  await cell.focus();
  await cell.fill(changed.text);
  await cell.press('Enter');
  const holds = ({ label, text, want }) =>
    (document.querySelector(`.editor-texts__cellbox textarea[aria-label="${label}"]`)?.value === text) ===
    want;
  if (!(await holdsSoon(page, holds, { ...changed, want: true })))
    fail('texts: the typed text does not stay');
  await shot('texts-table');
  await undoRedo(pass, 'texts: a text of the table', 'texts', holds, changed);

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

/** Undoing back to the rule's new name from Teksty i pliki opens Reguły on it, and the trail leads back. */
async function passUndoAcross(pass) {
  const { page, fail, shot, stageTab, renamed } = pass;
  if (renamed === null) return;
  for (let step = 0; step < PASS_STEPS; step++) await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, ruleNamed, { ...renamed, want: false })))
    fail('undo across: the rule keeps its new name');
  if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true')
    fail('undo across: undoing a step of Reguły does not open Reguły');
  if ((await page.locator('.editor-trail__way:visible').count()) === 0)
    fail('undo across: no trail leads back');
  const name = page.locator('.editor-rule__name:visible');
  if ((await name.count()) === 0 || (await name.inputValue()) !== renamed.original)
    fail('undo across: Reguły does not open the rule the step changed');
  await keyboardStays(page, fail, 'undo across');
  await shot('undo-across');
}
