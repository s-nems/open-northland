// „Zaznacz” of Obiekty in the editor pass: a tree placed with „Postaw”, taken by a click, copied and
// pasted where a click lands, both taken with Shift and removed with Delete, the copy dragged on, each
// one undo step; then from Gracze a click on the tree opens Obiekty with it taken and the trail leads
// back; at last every step of the part is undone, so the stages after it find the map as it was.
import { MOUSE_LINE, objectOn, SHOWN_PICKER } from './objects.mjs';
import { boxOf, frames, pointOfNode } from './page.mjs';
import { holdsSoon, keyboardStays, SETTLE_FRAMES, undoRedo } from './steps.mjs';

const POINTER_TOOL = 0;
const PLACE_TOOL = 1;
/** What search finds the tree by: its graphic's name, which no language translates, a tree of one node. */
const TREE_SEARCH = 'beech 01';
/** How far in front of a node, in nodes either way and rows down, the picture of a landscape object and
 *  of a unit, a building the tallest, can stand over it. */
const COVER_REACH = { side: 2, rows: 6 };
const UNIT_COVER_REACH = { side: 4, rows: 12 };
/** The three nodes of a row the part clicks, the tree's, the paste's and the drag's, this many nodes
 *  apart, kept this far from the map's edge; and how many such rows it tries, spread over the map. */
const SPOT_GAP = 6;
const EDGE_MARGIN = 16;
const ROWS_TRIED = 24;
const ROWS_APART = 8;
/** Undo steps the part takes back at most. */
const MOST_STEPS = 20;
const SELECTED_TITLE = '.editor-objects__selected .editor-objects__title:visible';

/** The stage's words in the page's language. */
async function stageWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const words = (await editor.loadEditorMessages(i18n.currentLocale())).objects;
  return {
    places: i18n.formatMessage(words.mouse.places, { kind: '' }),
    refused: i18n.formatMessage(words.mouse.refused, { reason: '' }),
    two: i18n.formatMessage(words.select.count.few, { count: 2 }),
    jumpTrail: words.select.jumpTrail,
  };
}

/** The key of the step the history would undo next. */
const nextStep = () => window.__opennorthlandEditor.history.nextUndo?.name.key ?? null;
/** Whether the step the history would undo next is `key`. */
const stepIs = (key) => window.__opennorthlandEditor.history.nextUndo?.name.key === key;
/** Whether the map holds an object on `(hx, hy)`. */
const objectStands = ({ hx, hy }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  // The half-cell lattice has two nodes a cell each way.
  return terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] !== undefined;
};
/** Whether the map holds an object named `name` on `(hx, hy)`, as `want` says. */
const nameHeld = ({ hx, hy, name, want }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  // The half-cell lattice has two nodes a cell each way.
  const held = terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] === name;
  return held === want;
};

/**
 * Rows of three free nodes, `gap` nodes apart, each with no object on it and no landscape object or unit
 * in front of it whose picture would take its click, searched over every row of the map and along each
 * row from the map's middle outward, kept `margin` nodes from its edges: up to `rows` of them, `apart`
 * rows from each other, each as its first node.
 */
const freeRows = ({ cover, unitCover, gap, margin, rows, apart }) => {
  const { terrain, script } = window.__opennorthlandEditor.model.main;
  // The half-cell lattice has two nodes a cell each way.
  const width = terrain.width * 2;
  const height = terrain.height * 2;
  const covered = new Uint8Array(width * height);
  const mark = (hx, hy, reach) => {
    for (let y = Math.max(0, hy - reach.rows); y <= hy; y++)
      for (let x = Math.max(0, hx - reach.side); x <= Math.min(width - 1, hx + reach.side); x++)
        covered[y * width + x] = 1;
  };
  const { objectType } = terrain.lanes;
  for (let node = 0; node < width * height; node++)
    if (terrain.names.objects[objectType[node]] !== undefined)
      mark(node % width, Math.floor(node / width), cover);
  for (const unit of script.units) mark(unit.hx, unit.hy, unitCover);
  /** The `step`-th place from `middle` outward, one side then the other. */
  const outward = (middle, step) => (step % 2 === 0 ? middle + step / 2 : middle - (step + 1) / 2);
  const found = [];
  for (let step = 0; step < height && found.length < rows; step++) {
    const hy = outward(Math.floor(height / 2), step);
    if (hy < margin || hy >= height - margin || found.some((row) => Math.abs(row.hy - hy) < apart)) continue;
    for (let across = 0; across < width; across++) {
      const hx = outward(Math.floor(width / 2) - gap, across);
      if (hx < margin || hx + 2 * gap >= width - margin) continue;
      if ([0, gap, 2 * gap].every((dx) => covered[hy * width + hx + dx] === 0)) {
        found.push({ hx, hy });
        break;
      }
    }
  }
  return found;
};

/**
 * The tree's, the paste's and the drag's nodes, in a row of three free nodes found over the whole map
 * and taken into view by the minimap, each with its point on the screen: the first row whose three
 * nodes „Postaw” says take the tree; null for none.
 */
async function findSpots(page, view, words) {
  const minimap = await boxOf(page, '.editor-minimap__map');
  if (minimap === null) return null;
  const rows = await page.evaluate(freeRows, {
    cover: COVER_REACH,
    unitCover: UNIT_COVER_REACH,
    gap: SPOT_GAP,
    margin: EDGE_MARGIN,
    rows: ROWS_TRIED,
    apart: ROWS_APART,
  });
  const size = await page.evaluate(() => {
    const { terrain } = window.__opennorthlandEditor.model.main;
    return { width: terrain.width * 2, height: terrain.height * 2 };
  });
  for (const first of rows) {
    const middle = { hx: first.hx + SPOT_GAP, hy: first.hy };
    await page.mouse.click(
      minimap.x + (minimap.width * middle.hx) / size.width,
      minimap.y + (minimap.height * middle.hy) / size.height,
    );
    await frames(page, SETTLE_FRAMES);
    const spots = [];
    for (const dx of [0, SPOT_GAP, 2 * SPOT_GAP]) {
      const node = { hx: first.hx + dx, hy: first.hy };
      const at = await pointOfNode(page, view, node);
      if (at === null) break;
      await page.mouse.move(at.x, at.y);
      await frames(page);
      const line = (await page.locator(MOUSE_LINE).textContent()) ?? '';
      if (!line.includes(words.places) || line.includes(words.refused)) break;
      spots.push({ ...at, ...node });
    }
    if (spots.length === 3) return spots;
  }
  return null;
}

/** Click node `node` of `view` where it shows now; false where it is out of view. */
async function clickNode(page, view, node, modifiers = []) {
  const at = await pointOfNode(page, view, node);
  if (at === null) return false;
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.click(at.x, at.y);
  for (const key of modifiers) await page.keyboard.up(key);
  await frames(page, SETTLE_FRAMES);
  return true;
}

export async function passSelect(pass) {
  const { page, fail, shot, stageTab } = pass;
  await stageTab('objects').click();
  await page.locator('.editor-objects').waitFor();
  await page.evaluate(() => {
    window.__editorPassSelectStart = window.__opennorthlandEditor.history.nextUndo;
  });
  const words = await page.evaluate(stageWords);
  const view = await boxOf(page, '.editor-view');
  if (view === null) {
    fail('select: the map view does not show');
    return;
  }
  // Nodes a tree stands on, as „Postaw” says: the tree's, then where its copy is pasted and dragged.
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  const search = page.locator(`${SHOWN_PICKER} .editor-objects__search input`);
  await search.fill(TREE_SEARCH);
  await search.press('Enter');
  await search.fill('');
  const spots = await findSpots(page, view, words);
  if (spots === null) {
    fail('select: the map holds no row of three free nodes a tree stands on');
    return;
  }
  const [home, pasted, dragged] = spots;
  await page.mouse.click(home.x, home.y);
  if (!(await holdsSoon(page, objectStands, home))) {
    fail('select: „Postaw” placed no tree');
    return;
  }
  const tree = await page.evaluate(objectOn, home);

  // A click takes the tree; Ctrl + C and Ctrl + V paste its copy where a click lands.
  await page.locator('.editor-objects__tool').nth(POINTER_TOOL).click();
  await clickNode(page, view, home);
  if ((await page.locator(SELECTED_TITLE).count()) === 0) fail('select: a click on the tree takes nothing');
  await shot('select-one');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await clickNode(page, view, pasted);
  if (!(await holdsSoon(page, stepIs, 'objects.steps.paste'))) {
    fail(`select: a click while pasting made ${await page.evaluate(nextStep)}, no paste`);
    return;
  }
  if (!(await page.evaluate(nameHeld, { ...pasted, name: tree.name, want: true })))
    fail('select: the paste put no copy of the tree where the click landed');
  await undoRedo(pass, 'select: a paste', 'objects', nameHeld, { ...pasted, name: tree.name });
  await keyboardStays(page, fail, 'select: a paste');
  await page.keyboard.press('Escape');

  // The tree and, with Shift, its copy taken together; Delete takes both off as one step.
  await clickNode(page, view, home);
  await clickNode(page, view, pasted, ['Shift']);
  const title = (await page.locator(SELECTED_TITLE).allTextContents()).join(' ');
  if (!title.includes(words.two)) fail(`select: Shift + click sums up „${title}”, not two objects`);
  await shot('select-two');
  await page.keyboard.press('Delete');
  if (!(await holdsSoon(page, nameHeld, { ...pasted, name: tree.name, want: false })))
    fail('select: Delete left the copy');
  await keyboardStays(page, fail, 'select: Delete');
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, nameHeld, { ...pasted, name: tree.name, want: true })))
    fail('select: undoing Delete does not bring the copy back');

  // The copy, taken by a click, dragged to the third node.
  const from = await pointOfNode(page, view, pasted);
  const to = await pointOfNode(page, view, dragged);
  if (from !== null && to !== null) {
    await clickNode(page, view, pasted);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    if (!(await holdsSoon(page, stepIs, 'objects.steps.move')))
      fail('select: a drag of the copy moved nothing');
    else await undoRedo(pass, 'select: a move', 'objects', nameHeld, { ...dragged, name: tree.name });
    await keyboardStays(page, fail, 'select: a move');
  }

  // From Gracze, whose panel is wider, a click on the tree opens Obiekty with it taken, and the trail
  // leads back.
  await stageTab('players').click();
  await frames(page, SETTLE_FRAMES);
  const playersView = await boxOf(page, '.editor-view');
  if (playersView !== null && (await clickNode(page, playersView, home))) {
    if ((await stageTab('objects').getAttribute('aria-selected')) !== 'true')
      pass.result.warnings.push('select: a click on the tree from Gracze took nothing drawn large enough');
    else {
      const trail = page.locator('.editor-trail', { hasText: words.jumpTrail });
      if ((await trail.count()) === 0) fail('select: the jump from Gracze leaves no trail');
      await shot('select-jump');
      await page.locator('.editor-trail__way:visible').first().click();
      if ((await stageTab('players').getAttribute('aria-selected')) !== 'true')
        fail('select: the trail does not lead back to Gracze');
      await keyboardStays(page, fail, 'select: the way back from the jump');
    }
  }

  // Every step of the part undone.
  for (let step = 0; step < MOST_STEPS; step++) {
    const back = await page.evaluate(
      () => window.__opennorthlandEditor.history.nextUndo === window.__editorPassSelectStart,
    );
    if (back) break;
    await page.keyboard.press('Control+z');
    await frames(page);
  }
  if (await page.evaluate(nameHeld, { ...home, name: tree.name, want: true }))
    fail('select: undoing the part leaves the tree');
}
