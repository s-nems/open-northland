// The Teren stage's part of the editor pass: a brush armed, a stroke of ground, of height, of tint and
// of road, a weather area drawn and a cell's transition picked, each undone and redone in the model,
// Space grabbing the view after a slider was touched, a region copied, pasted and moved, a resize of the
// map, and the keyboard kept off the page body.
import { boxOf, frames, positionAt } from './page.mjs';
import { holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

/** How far a stroke drags, in screen px. */
const DRAG_PX = { x: 90, y: 30 };
const DRAG_STEPS = 6;
/** The grounds tried in turn until one changes the ground under the stroke: places in the palette. */
const GROUND_TRIES = [5, 0, 12];
/** The tint the pass paints with: a place in the tint palette. */
const TINT_SWATCH = 40;
/** Where a road stroke starts, as shares of the view, tried in turn until one lays road on land. */
const ROAD_TRIES = [
  { x: 0.5, y: 0.5 },
  { x: 0.3, y: 0.3 },
  { x: 0.7, y: 0.7 },
];
/** A weather area's corners as shares of the view. */
const AREA_CORNERS = { from: { x: 0.35, y: 0.3 }, to: { x: 0.6, y: 0.6 } };
/** Where „Popraw pole” looks for a cell with variants: a grid of clicks over the middle of the view, as
 *  shares of it. */
const FIX_TRIES = { from: 0.3, to: 0.7, steps: 8 };

/** A hash of a terrain lane as the model holds it. */
const laneHash = (lane) => {
  const values = window.__opennorthlandEditor.model.main.terrain.lanes[lane];
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return hash;
};

/** Whether the lane hashes to `after`, as `want` says. Self-contained: it runs in the page. */
const laneIs = ({ lane, after, want }) => {
  const values = window.__opennorthlandEditor.model.main.terrain.lanes[lane];
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return (hash === after) === want;
};

/** Whether the map holds `after` weather areas, as `want` says. Self-contained: it runs in the page. */
const areasAre = ({ after, want }) =>
  (window.__opennorthlandEditor.model.main.script.start.weather.length === after) === want;
const areaCount = () => window.__opennorthlandEditor.model.main.script.start.weather.length;

const idle = (page) => page.evaluate(() => window.__opennorthlandEditor.idle());

async function drag(page, from) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + DRAG_PX.x, from.y + DRAG_PX.y, { steps: DRAG_STEPS });
  await page.mouse.up();
  await frames(page);
}

export async function passBrushes(pass) {
  const { page, fail, shot } = pass;
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const pressed = () => page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-tool');

  // „Podłoże” armed by its letter, then a stroke of a ground the place does not hold yet.
  await page.keyboard.press('b');
  if ((await pressed()) !== 'ground') fail('terrain: the letter B does not arm „Podłoże”');
  const materials = await page.evaluate(laneHash, 'materials');
  let painted = materials;
  for (const place of GROUND_TRIES) {
    const swatch = page.locator('.editor-palette__groups .editor-swatch').nth(place);
    if ((await swatch.count()) === 0) continue;
    await swatch.click();
    await drag(page, centre);
    painted = await page.evaluate(laneHash, 'materials');
    if (painted !== materials) break;
  }
  if (painted === materials) fail('terrain: a stroke of „Podłoże” changed no ground');
  else {
    await keyboardStays(page, fail, 'terrain: a ground stroke');
    await shot('terrain-ground');
    await undoRedo(pass, 'terrain: a ground stroke', 'terrain', laneIs, {
      lane: 'materials',
      after: painted,
    });
  }

  // A stroke of „Podnieś”.
  await page.keyboard.press('r');
  if ((await pressed()) !== 'raise') fail('terrain: the letter R does not arm „Podnieś”');
  const heights = await page.evaluate(laneHash, 'elevation');
  await drag(page, centre);
  const raised = await page.evaluate(laneHash, 'elevation');
  if (raised === heights) fail('terrain: a stroke of „Podnieś” changed no height');
  else {
    await keyboardStays(page, fail, 'terrain: a height stroke');
    await shot('terrain-height');
    await undoRedo(pass, 'terrain: a height stroke', 'terrain', laneIs, { lane: 'elevation', after: raised });
  }

  // A stroke of „Barwa” with a swatch of the table.
  await page.keyboard.press('c');
  if ((await pressed()) !== 'tint') fail('terrain: the letter C does not arm „Barwa”');
  const tints = await page.evaluate(laneHash, 'tints');
  await page.locator('.editor-tints__grid .editor-swatch').nth(TINT_SWATCH).click();
  await drag(page, centre);
  const tinted = await page.evaluate(laneHash, 'tints');
  if (tinted === tints) fail('terrain: a stroke of „Barwa” changed no tint');
  else {
    await keyboardStays(page, fail, 'terrain: a tint stroke');
    await shot('terrain-tint');
    await undoRedo(pass, 'terrain: a tint stroke', 'terrain', laneIs, { lane: 'tints', after: tinted });
  }

  // A stroke of „Droga”, where a place of the view holds land.
  await page.keyboard.press('a');
  if ((await pressed()) !== 'road') fail('terrain: the letter A does not arm „Droga”');
  const roads = await page.evaluate(laneHash, 'roads');
  let laid = roads;
  for (const share of ROAD_TRIES) {
    await drag(page, { x: view.x + view.width * share.x, y: view.y + view.height * share.y });
    laid = await page.evaluate(laneHash, 'roads');
    if (laid !== roads) break;
  }
  if (laid === roads) fail('terrain: a stroke of „Droga” laid no road');
  else {
    await keyboardStays(page, fail, 'terrain: a road stroke');
    await idle(page);
    await shot('terrain-road');
    await undoRedo(pass, 'terrain: a road stroke', 'terrain', laneIs, { lane: 'roads', after: laid });
  }

  // A weather area drawn with „Obszar pogody”.
  await page.keyboard.press('p');
  if ((await pressed()) !== 'weather') fail('terrain: the letter P does not arm „Obszar pogody”');
  const areas = await page.evaluate(areaCount);
  const corner = (share) => ({ x: view.x + view.width * share.x, y: view.y + view.height * share.y });
  const from = corner(AREA_CORNERS.from);
  const to = corner(AREA_CORNERS.to);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: DRAG_STEPS });
  await page.mouse.up();
  await frames(page);
  if ((await page.evaluate(areaCount)) !== areas + 1) fail('terrain: a drag of „Obszar pogody” made no area');
  else {
    await keyboardStays(page, fail, 'terrain: a weather area');
    await idle(page);
    await shot('terrain-weather');
    await undoRedo(pass, 'terrain: a weather area', 'terrain', areasAre, { after: areas + 1 });
  }
  await passFix(pass, view);
  await page.keyboard.press('b');

  // Space + drag after a slider was touched grabs the view and paints nothing.
  const slider = page.locator('.editor-slider input:visible').first();
  await slider.focus();
  await slider.press('ArrowRight');
  const before = await positionAt(page, centre.x, centre.y);
  await page.keyboard.down('Space');
  await drag(page, centre);
  await page.keyboard.up('Space');
  const after = await positionAt(page, centre.x, centre.y);
  if (!(await holdsSoon(page, laneIs, { lane: 'elevation', after: raised, want: true })))
    fail('terrain: Space + drag painted after a slider was touched');
  if (
    typeof before !== 'string' &&
    typeof after !== 'string' &&
    before.hx === after.hx &&
    before.hy === after.hy
  )
    fail('terrain: Space + drag did not move the view after a slider was touched');
  await keyboardStays(page, fail, 'terrain: Space + drag');
  await idle(page);
}

/** „Popraw pole” chooses a cell that holds a transition, offers its variants, picks one as a step,
 *  „Rodzaje podłoża” explains the dot, and Esc lets the cell go. */
async function passFix(pass, view) {
  const { page, fail, shot } = pass;
  const pressed = () => page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-tool');
  await page.keyboard.press('h');
  if ((await pressed()) !== 'fix') fail('terrain: the letter H does not arm „Popraw pole”');
  const variants = page.locator('.editor-fix__variants');
  let offered = null;
  const share = (step) => FIX_TRIES.from + ((FIX_TRIES.to - FIX_TRIES.from) * step) / FIX_TRIES.steps;
  for (let row = 0; row <= FIX_TRIES.steps && offered === null; row++) {
    for (let column = 0; column <= FIX_TRIES.steps && offered === null; column++) {
      const at = { x: view.x + view.width * share(column), y: view.y + view.height * share(row) };
      await page.mouse.click(at.x, at.y);
      if ((await variants.isVisible()) && (await page.locator('.editor-fix__variant').count()) > 0)
        offered = at;
    }
  }
  if (offered === null) {
    fail('terrain: no cell in the middle of the view offers a variant under „Popraw pole”');
    return;
  }
  const picks = await page.evaluate(laneHash, 'picks');
  await page.locator('.editor-fix__variant:not([aria-pressed="true"])').first().click();
  const picked = await page.evaluate(laneHash, 'picks');
  if (picked === picks)
    fail('terrain: a variant of „Popraw pole” did not put the cell among the picked ones');
  else {
    await keyboardStays(page, fail, 'terrain: a variant picked');
    await idle(page);
    await page.keyboard.press('v');
    if ((await page.locator('.editor-legend [data-sign="picked"]').count()) === 0)
      fail('terrain: „Rodzaje podłoża” does not explain the dot of a picked cell');
    await shot('terrain-fix');
    await page.keyboard.press('v');
    await undoRedo(pass, 'terrain: a picked variant', 'terrain', laneIs, { lane: 'picks', after: picked });
  }
  await page.keyboard.press('Escape');
  if (await variants.isVisible()) fail('terrain: Esc does not let the chosen cell go');
  await page.mouse.click(offered.x, offered.y);
  await page.mouse.click(offered.x, offered.y, { button: 'right' });
  if (await variants.isVisible()) fail('terrain: the right button does not let the chosen cell go');
  await keyboardStays(page, fail, 'terrain: the chosen cell let go');
}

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

/** „Zaznacz”: a dragged rectangle selected, copied and pasted with a click where the map changes, the
 *  question confirmed when the paste puts units out of the way, undone and redone; Esc ends the paste
 *  and lets the selection go; then a move of the selection dropped elsewhere. The map is left as it
 *  was found for the stages after. */
export async function passRegion(pass) {
  const { page, fail, shot } = pass;
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const share = ({ x, y }) => ({ x: view.x + view.width * x, y: view.y + view.height * y });
  const pressed = () => page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-tool');
  await page.keyboard.press('s');
  if ((await pressed()) !== 'select') fail('region: the letter S does not arm „Zaznacz”');
  const select = async () => {
    const [from, to] = [share(REGION_CORNERS.from), share(REGION_CORNERS.to)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: DRAG_STEPS });
    await page.mouse.up();
    await frames(page);
  };
  const paste = page.locator('.editor-region .editor-region__actions .on-button').nth(2);
  await select();
  await page.keyboard.press('Control+c');
  if ((await paste.getAttribute('aria-disabled')) === 'true') fail('region: Ctrl + C copied nothing');
  await page.keyboard.press('Control+v');
  if ((await paste.getAttribute('aria-pressed')) !== 'true') fail('region: Ctrl + V arms no paste');
  const before = await page.evaluate(mapHash);
  const drop = async (at, step) => {
    await page.mouse.move(at.x, at.y, { steps: DRAG_STEPS });
    await frames(page);
    await page.mouse.click(at.x, at.y);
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
  let pasted = null;
  for (const at of REGION_DROPS) {
    const step = await drop(share(at), 'paste');
    if (step === 'terrain.steps.regionPasted') {
      pasted = await page.evaluate(mapHash);
      await shot('region-pasted');
      break;
    }
  }
  if (pasted === null) fail('region: no drop of the copied region changed the map');
  else {
    await keyboardStays(page, fail, 'region: a paste');
    await undoRedo(pass, 'region: a paste', 'terrain', mapIs, { after: pasted });
  }
  await page.keyboard.press('Escape');
  if ((await paste.getAttribute('aria-pressed')) === 'true') fail('region: Esc does not end the paste');
  await page.keyboard.press('Escape');
  if (pasted !== null) {
    await page.keyboard.press('Control+z');
    if (!(await holdsSoon(page, mapIs, { after: before, want: true })))
      fail('region: the paste was not undone');
  }

  // A move keeps the source until its drop.
  await select();
  await page.keyboard.press('d');
  if (!(await page.evaluate(mapIs, { after: before, want: true })))
    fail('region: D changed the map before a drop');
  let moved = false;
  for (const at of REGION_DROPS) {
    if ((await drop(share(at), 'move')) === 'terrain.steps.regionMoved') {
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
    await page.keyboard.press('Control+z');
    if (!(await holdsSoon(page, mapIs, { after: before, want: true })))
      fail('region: the move was not undone');
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await idle(page);
}

/** The cells a resize in the pass adds on the east and the south, keeping the top left corner, so every
 *  place and unit keeps its node for the stages after it. */
const GROWN_CELLS = 2;
/** The least side the resize takes (MAP_SIDE in the editor's model). */
const LEAST_SIDE = 60;

/** Whether the map's terrain is `width x height` cells, as `want` says. Self-contained: it runs in the
 *  page. */
const sizeIs = ({ width, height, want }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  return (terrain.width === width && terrain.height === height) === want;
};
const sizeOf = () => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  return { width: terrain.width, height: terrain.height };
};

/** „Zmień rozmiar mapy” from the size in the status bar: a side below the least refused beside its
 *  field, Esc closing it with nothing changed, then a growth on the east and the south as one step, the
 *  view built anew, undone and redone; the map stays grown for the save at the pass's end. */
/** „Cofnij” in the page's language. */
async function undoWord() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  return (await editor.loadEditorMessages(i18n.currentLocale())).shell.undo;
}

export async function passResize(pass) {
  const { page, fail, shot } = pass;
  const undo = page.locator('.editor-toast__action', { hasText: await page.evaluate(undoWord) });
  const before = await page.evaluate(sizeOf);
  // The dialog opens a frame or more after the click; a loaded machine takes longer.
  const opened = async () => {
    await page.locator('.editor-status__size').click();
    return page
      .locator('dialog .editor-resize')
      .waitFor({ state: 'visible' })
      .then(
        () => true,
        () => false,
      );
  };
  if (!(await opened())) {
    fail('resize: the size in the status bar opens no dialog');
    return;
  }
  const fields = page.locator('dialog .editor-resize__number');
  const primary = page.locator('dialog .on-button--primary');
  await fields.nth(0).fill(String(LEAST_SIDE - 1));
  if ((await page.locator('dialog .editor-fieldnote:visible').count()) === 0)
    fail('resize: a side below the least is not refused beside its field');
  if ((await primary.getAttribute('aria-disabled')) !== 'true')
    fail('resize: a refused side does not hold the button');
  await page.keyboard.press('Escape');
  const closed = await page
    .locator('dialog .editor-resize')
    .waitFor({ state: 'hidden' })
    .then(
      () => true,
      () => false,
    );
  if (!closed) fail('resize: Esc does not close the dialog');
  if (!(await page.evaluate(sizeIs, { ...before, want: true }))) fail('resize: Esc changed the map');
  await keyboardStays(page, fail, 'resize: the dialog closed');

  if (!(await opened())) return;
  const grown = { width: before.width + GROWN_CELLS, height: before.height + GROWN_CELLS };
  await fields.nth(0).fill(String(grown.width));
  await fields.nth(1).fill(String(grown.height));
  await page.locator('dialog .editor-resize__anchor[data-anchor="nw"]').click();
  await shot('resize-dialog');
  await primary.click();
  const rebuilt = async (size, what) => {
    if (!(await holdsSoon(page, sizeIs, { ...size, want: true }))) fail(`resize: ${what}`);
    await idle(page);
    await keyboardStays(page, fail, `resize: ${what}`);
  };
  await rebuilt(grown, 'the map did not grow');
  if ((await undo.count()) === 0) fail('resize: the view built anew offers no „Cofnij” beside its notice');
  const steps = await page.evaluate(() => window.__opennorthlandEditor.history.nextUndo?.name.key ?? null);
  pass.result.steps.push(steps);
  if (steps !== 'terrain.steps.resize') fail('resize: no step of the resize to undo');
  const shown = await page.locator('.editor-status__size').textContent();
  if (!(shown ?? '').includes(`${grown.width} x ${grown.height}`))
    fail(`resize: the status bar says „${shown}” after the resize`);
  await shot('resize-after');
  await page.keyboard.press('Control+z');
  await rebuilt(before, 'the resize was not undone');
  if ((await undo.count()) > 0) fail('resize: the view an undo built anew offers „Cofnij” again');
  await page.keyboard.press('Control+Shift+z');
  await rebuilt(grown, 'the resize was not redone');
  // The toast's own „Cofnij” takes the resize back, and the map stays grown for the save after.
  await undo.click();
  await rebuilt(before, 'the toast’s „Cofnij” did not undo the resize');
  await page.keyboard.press('Control+Shift+z');
  await rebuilt(grown, 'the resize was not redone after the toast’s „Cofnij”');
}
