// The „Zaznacz” part of the editor pass: a region of the Teren stage copied, pasted, turned a quarter,
// moved and filled with a ground, each undone, and the keyboard kept off the page body; and once a run,
// a region copied on one map pasted on another the editor opens in the same tab.
import { resolve } from 'node:path';
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { boxOf, frames } from './page.mjs';
import {
  DRAG_STEPS,
  holdsSoon,
  idle,
  keyboardStays,
  PASS_LOCALE,
  STEP_TIMEOUT_MS,
  undoRedo,
} from './steps.mjs';

/** The corners of the region the pass selects, and where it drops it, tried in turn until a drop
 *  changes the map: shares of the view. */
const REGION_CORNERS = { from: { x: 0.36, y: 0.36 }, to: { x: 0.5, y: 0.52 } };
const REGION_DROPS = [
  { x: 0.72, y: 0.62 },
  { x: 0.3, y: 0.75 },
  { x: 0.7, y: 0.28 },
];

/** A hash of the main map's terrain lanes and units, which any region edit changes. Self-contained. */
const mapHash = () => {
  const { model } = window.__opennorthlandEditor;
  let hash = 0;
  for (const values of Object.values(model.main.terrain.lanes))
    for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return `${hash} ${model.main.script.units.length}`;
};
/** Whether the map hashes to `after`, as `want` says. Self-contained: it runs in the page. */
const mapIs = ({ after, want }) => {
  const { model } = window.__opennorthlandEditor;
  let hash = 0;
  for (const values of Object.values(model.main.terrain.lanes))
    for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return (`${hash} ${model.main.script.units.length}` === after) === want;
};
const nextStep = () => window.__opennorthlandEditor.history.nextUndo?.name.key ?? null;
/** The panel's line on what the clipboard holds. Self-contained. */
const copiedNote = () =>
  [...document.querySelectorAll('.editor-region .editor-note')]
    .map((line) => line.textContent ?? '')
    .find((text) => text.startsWith('Skopiowano')) ?? '';
/** What the line says of a clipboard turned a quarter. */
const QUARTER_LAYOUT = 'obrócony o 90° (rozciągnięty)';
const PASTED = 'terrain.steps.regionPasted';

/** The region tool's hands on the map in view: the pass's rectangle selected, and a drop where a click
 *  lands, the question it asks confirmed from „Anuluj”; null without a view. */
async function regionHands(pass) {
  const { page, fail, shot } = pass;
  const view = await boxOf(page, '.editor-view');
  if (view === null) return null;
  const share = ({ x, y }) => ({ x: view.x + view.width * x, y: view.y + view.height * y });
  const select = async () => {
    // An Esc with nothing of the tool's own left puts „Zaznacz” down for the pointer: its letter takes it
    // up again, and keeps it where it stands.
    await page.keyboard.press('s');
    const [from, to] = [share(REGION_CORNERS.from), share(REGION_CORNERS.to)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: DRAG_STEPS });
    await page.mouse.up();
    await frames(page);
  };
  /** Drops at the share `at` of the view; the key of the step on top of the history after it. */
  const drop = async (at, step) => {
    const { x, y } = share(at);
    await page.mouse.move(x, y, { steps: DRAG_STEPS });
    await frames(page);
    await page.mouse.click(x, y);
    if (await page.locator('dialog[open]').isVisible()) {
      // UI.md: a question that takes something away opens on „Anuluj”, never with the page body focused.
      const onCancel = await page.evaluate(() => {
        const focused = document.activeElement;
        return (
          focused instanceof HTMLButtonElement &&
          focused.closest('dialog[open]') !== null &&
          !focused.classList.contains('on-button--primary')
        );
      });
      if (!onCancel) fail('region: the question a drop asks does not hold the keyboard on „Anuluj”');
      await shot(`region-question-${step}`);
      await page.locator('dialog[open] .on-button--primary').click();
    }
    await idle(page);
    return page.evaluate(nextStep);
  };
  /** Drops at each place in turn until one lands as a paste; the map's hash then, or null. */
  const pasteSomewhere = async (step) => {
    for (const at of REGION_DROPS) if ((await drop(at, step)) === PASTED) return page.evaluate(mapHash);
    return null;
  };
  return { select, drop, pasteSomewhere };
}

/** „Zaznacz”: a dragged rectangle selected, copied and pasted with a click where the map changes, the
 *  question confirmed when the paste puts units out of the way, undone and redone; Esc ends the paste
 *  and lets the selection go; then a move of the selection dropped elsewhere. The map is left as it
 *  was found for the stages after. */
export async function passRegion(pass) {
  const { page, fail, shot } = pass;
  const hands = await regionHands(pass);
  if (hands === null) return;
  const { select, drop, pasteSomewhere } = hands;
  const pressed = () => page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-tool');
  await page.keyboard.press('s');
  if ((await pressed()) !== 'select') fail('region: the letter S does not arm „Zaznacz”');
  const paste = page.locator('.editor-region .editor-region__actions .on-button').nth(2);
  await select();
  await page.keyboard.press('Control+c');
  if ((await paste.getAttribute('aria-disabled')) === 'true') fail('region: Ctrl + C copied nothing');
  await page.keyboard.press('Control+v');
  if ((await paste.getAttribute('aria-pressed')) !== 'true') fail('region: Ctrl + V arms no paste');
  const before = await page.evaluate(mapHash);
  const undone = async (what) => {
    await page.keyboard.press('Control+z');
    if (!(await holdsSoon(page, mapIs, { after: before, want: true })))
      fail(`region: ${what} was not undone`);
  };
  const pasted = await pasteSomewhere('paste');
  if (pasted === null) fail('region: no drop of the copied region changed the map');
  else {
    await shot('region-pasted');
    await keyboardStays(page, fail, 'region: a paste');
    await undoRedo(pass, 'region: a paste', 'terrain', mapIs, { after: pasted });
  }
  await page.keyboard.press('Escape');
  if ((await paste.getAttribute('aria-pressed')) === 'true') fail('region: Esc does not end the paste');
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  if (pasted !== null) await undone('the paste');

  // Shift + O turns the clipboard a quarter, which the panel says, and shows its ghost at once.
  await page.keyboard.press('Shift+O');
  if ((await paste.getAttribute('aria-pressed')) !== 'true') fail('region: Shift + O arms no paste');
  if (!(await page.evaluate(copiedNote)).includes(QUARTER_LAYOUT))
    fail('region: the panel does not say the clipboard is turned a quarter and stretched');
  if ((await pasteSomewhere('quarter')) === null)
    fail('region: no drop of the region turned a quarter changed the map');
  else {
    await shot('region-quarter');
    await keyboardStays(page, fail, 'region: a paste turned a quarter');
    await undone('the paste turned a quarter');
  }
  await page.keyboard.press('Escape');

  // A move keeps the source until its drop.
  await select();
  await page.keyboard.press('d');
  if (!(await page.evaluate(mapIs, { after: before, want: true })))
    fail('region: D changed the map before a drop');
  let moved = false;
  for (const at of REGION_DROPS) {
    if ((await drop(at, 'move')) === 'terrain.steps.regionMoved') {
      moved = true;
      break;
    }
    // A drop that changed nothing ends the move and the selection with it.
    await select();
    await page.keyboard.press('d');
  }
  if (!moved) fail('region: no drop of a moved region changed the map');
  else {
    await keyboardStays(page, fail, 'region: a move');
    await undone('the move');
  }
  await page.keyboard.press('Escape');
  await passFill(pass, select, before);
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await idle(page);
}

/** The ground a fill writes: void, which no selection of a game map holds everywhere. */
const FILL_GROUND = 'misc';
const FILLED = 'terrain.steps.fillGround';

/** „Wypełnij podłożem…” over the pass's rectangle: the dialog says how many cells change, the fill
 *  lands as one step, undone and redone, the keyboard never on the page body; then undone again, so the
 *  map hashes to `before`. */
async function passFill(pass, select, before) {
  const { page, fail, shot } = pass;
  await select();
  await page.locator('.editor-region__fills [data-fill="ground"]').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator(`.editor-swatch[data-ground="${FILL_GROUND}"]`).first().click();
  const count = (await dialog.locator('.editor-fill__count').textContent()) ?? '';
  if (!count.startsWith('Zmieni'))
    fail(`region: the fill's dialog does not say how many cells change (${count})`);
  await shot('region-fill');
  await dialog.locator('.on-button--primary').click();
  await idle(page);
  if ((await page.evaluate(nextStep)) !== FILLED) {
    fail('region: „Wypełnij podłożem…” left no step');
    return;
  }
  await keyboardStays(page, fail, 'region: a fill');
  await undoRedo(pass, 'region: a fill', 'terrain', mapIs, { after: await page.evaluate(mapHash) });
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, mapIs, { after: before, want: true }))) fail('region: the fill was not undone');
  await passWholeMapFill(pass, before);
}

const REPLACED = 'terrain.steps.replaceGround';
/** A whole-map fill outlasts this many frames even on a small map; a loaded machine takes far longer. */
const WHOLE_MAP_FILL_MS = 300_000;
/**
 * The fill's own button pressed, then, while the dialog of the running fill shows, Ctrl + S, V and F8
 * pressed on what holds the keyboard: the flat view's toggle, a running save and the stage tab before
 * and after them, or null without the dialog. In one task, so no band of the fill lands between.
 * Self-contained.
 */
const pressWhileHeld = () => {
  document.querySelector('dialog[open] .on-button--primary')?.click();
  if (document.querySelector('dialog[open] .editor-fill__count') !== null) return null;
  if (document.querySelector('dialog[open] [role="status"]') === null) return null;
  const state = () => ({
    flat: document.querySelector('.editor-viewbar [data-layer="flat"]')?.getAttribute('aria-pressed') ?? null,
    saving: window.__opennorthlandEditor.saver.status === 'saving',
    stage: document.querySelector('.editor-stages__tab[aria-selected="true"]')?.textContent ?? null,
  });
  const before = state();
  const target = document.activeElement ?? document.body;
  for (const key of [
    { key: 's', code: 'KeyS', ctrlKey: true },
    { key: 'v', code: 'KeyV' },
    { key: 'F8', code: 'F8' },
  ])
    target.dispatchEvent(new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true }));
  return { before, after: state() };
};

/** „Zamień podłoże…” with nothing selected: the whole map's commonest ground turned to void, more cells
 *  than one band, so a dialog shows how far it is. Ctrl + S, V and F8 pressed meanwhile reach nothing:
 *  the editor holds still until the fill ends. Then the keyboard stands in the panel, never on the page
 *  body, and the undo takes the step back. */
async function passWholeMapFill(pass, before) {
  const { page, fail, shot } = pass;
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  await page.locator('.editor-region__fills [data-fill="replace"]').click();
  const asking = page.locator('dialog[open]');
  await asking.locator(`.editor-swatch[data-ground="${FILL_GROUND}"]`).first().click();
  const pressed = await page.evaluate(pressWhileHeld);
  if (pressed === null) fail('region: a whole-map fill shows no dialog of how far it is');
  else {
    if (JSON.stringify(pressed.after) !== JSON.stringify(pressed.before))
      fail(`region: a key acted while a fill held the editor (${JSON.stringify(pressed)})`);
    await shot('region-fill-running');
  }
  await page.waitForFunction(() => document.querySelector('dialog[open]') === null, null, {
    timeout: WHOLE_MAP_FILL_MS,
  });
  await idle(page);
  if ((await page.evaluate(nextStep)) !== REPLACED) fail('region: the whole-map fill left no step');
  await keyboardStays(page, fail, 'region: a whole-map fill');
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, mapIs, { after: before, want: true })))
    fail('region: the whole-map fill was not undone');
}

/** A map opens in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** „Otwórz kopię mapy z gry”: its place among the buttons of „Moje mapy”. */
const GAME_MAPS_ACTION = 1;

/** Whether the editor shows its copy of the game map `mapId`. Self-contained: it runs in the page. */
const showsCopyOf = (mapId) =>
  document.querySelector('.boot-card') === null &&
  document.querySelector('.editor-status') !== null &&
  window.__opennorthlandEditor?.model.meta.origin.copyOf === mapId;
/** „Nazwa mapy” of the open map. Self-contained. */
const openTitle = () => {
  const { meta } = window.__opennorthlandEditor.model;
  return meta.title[meta.language] ?? Object.values(meta.title)[0] ?? meta.identity.id;
};

/**
 * A region copied on the game map `from` pastes on the map `to`, which „Moje mapy” opens after it in
 * the same tab: the panel names `from`, the drop lands as one step and the undo takes it back. Into
 * `result`, in a context of its own.
 */
export async function passBetweenMaps(browser, { origin, from, to, shots, viewport }, result) {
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
    return page.screenshot({ path: resolve(shots, `between-maps-${name}.png`) });
  };
  const pass = { page, result, fail, shot };
  try {
    await page.goto(
      `${origin}/?${new URLSearchParams({ editor: from, fullscreen: 'off', weather: 'clear' })}`,
    );
    await page.waitForFunction(showsCopyOf, from, { timeout: OPEN_TIMEOUT_MS });
    const title = await page.evaluate(openTitle);
    await page.keyboard.press('s');
    const here = await regionHands(pass);
    if (here === null) {
      fail('between maps: the map view does not show');
      return;
    }
    await here.select();
    await page.keyboard.press('Control+c');
    await page.locator('.editor-top__library').click();
    await page.locator('.editor-library__actions button').nth(GAME_MAPS_ACTION).click();
    await page.locator(`.editor-first__maps button[data-map-id="${to}"]`).click();
    const opened = await page.waitForFunction(showsCopyOf, to, { timeout: OPEN_TIMEOUT_MS }).then(
      () => true,
      () => false,
    );
    if (!opened) {
      fail(`between maps: „Otwórz kopię” of ${to} does not open it`);
      return;
    }
    await page.keyboard.press('s');
    await page.keyboard.press('Control+v');
    if (!(await page.evaluate(copiedNote)).startsWith(`Skopiowano z mapy „${title}”`))
      fail(`between maps: the panel does not name the map „${title}” the region came from`);
    await shot('copied');
    const there = await regionHands(pass);
    const before = await page.evaluate(mapHash);
    if (there === null || (await there.pasteSomewhere('between')) === null)
      fail('between maps: no drop of the region from the other map changed the map');
    else {
      await shot('pasted');
      await keyboardStays(page, fail, 'between maps: a paste');
      await page.keyboard.press('Control+z');
      if (!(await holdsSoon(page, mapIs, { after: before, want: true })))
        fail('between maps: the paste was not undone');
    }
  } catch (error) {
    fail(`stopped: ${error.message.split('\n')[0]}`);
    await shot('stopped').catch(() => undefined);
  } finally {
    await context.close();
  }
}
