// „Zaznacz” of Obiekty in the editor pass: a tree placed with „Postaw”, taken by a click, copied and
// pasted where a click lands, both taken with Shift and removed with Delete, the copy dragged on, each
// one undo step; then from Gracze a click on the tree opens Obiekty with it taken and the trail leads
// back; at last every step of the part is undone, so the stages after it find the map as it was.
import { findNodes, kindsInFront, objectOn, SHOWN_PICKER } from './objects.mjs';
import { boxOf, frames, pointOfNode, positionAt } from './page.mjs';
import { holdsSoon, keyboardStays, SETTLE_FRAMES, undoRedo } from './steps.mjs';

const PLACE_TOOL = 1;
const SELECT_TOOL = 2;
/** What search finds the tree by: its graphic's name, which no language translates, a tree of one node. */
const TREE_SEARCH = 'beech 01';
/** Free nodes a click lands on, the tree's and the paste's, with no picture in front of them, which
 *  would take the click; and how many nodes the scan looks at for them. */
const CLEAR_NEEDED = 2;
const NODES_SCANNED = 30;
/** How far in front of a node, in nodes either way and rows down, the picture of a landscape object and
 *  of a unit, a building the tallest, can stand over it. */
const COVER_REACH = { side: 2, rows: 6 };
const UNIT_COVER_REACH = { side: 4, rows: 12 };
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
/** Whether a unit stands on the node `(hx, hy)` or within `side` nodes either way and `rows` rows down. */
const unitInFront = ({ hx, hy, side, rows }) =>
  window.__opennorthlandEditor.model.main.script.units.some(
    (unit) => Math.abs(unit.hx - hx) <= side && unit.hy >= hy && unit.hy <= hy + rows,
  );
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

/** Where node `node`, met at `node.x` and `node.y` by the scan, shows now: there while „Pozycja” still
 *  reads it, else found again by stepping toward it, as the view may have moved; null out of view. */
async function pointNow(page, view, node) {
  const there = await positionAt(page, node.x, node.y);
  if (typeof there !== 'string' && there.hx === node.hx && there.hy === node.hy) return node;
  return pointOfNode(page, view, node);
}

/** Click node `node` of `view` where it shows now; false where it is out of view. */
async function clickNode(page, view, node, modifiers = []) {
  const at = await pointNow(page, view, node);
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
  /** Nodes in view a tree stands on: two with no picture in front of them, then one more the drag of the
   *  copy drops on. */
  const findSpots = async () => {
    const scanned = await findNodes(
      page,
      view,
      (line) => line.includes(words.places) && !line.includes(words.refused),
      NODES_SCANNED,
    );
    const clear = [];
    for (const node of scanned) {
      const inFront = await page.evaluate(kindsInFront, { hx: node.hx, hy: node.hy, ...COVER_REACH });
      const unit = await page.evaluate(unitInFront, { hx: node.hx, hy: node.hy, ...UNIT_COVER_REACH });
      // Neither of the two stands in front of the other, whose picture would take its click.
      const apart = clear.every(
        (other) =>
          Math.abs(other.hx - node.hx) > COVER_REACH.side || Math.abs(other.hy - node.hy) > COVER_REACH.rows,
      );
      if (inFront.length === 0 && !unit && apart) clear.push(node);
      if (clear.length === CLEAR_NEEDED) break;
    }
    const drop = scanned.find((node) => !clear.includes(node));
    return drop === undefined ? clear : [...clear, drop];
  };
  let nodes = await findSpots();
  // Too dense a view: the view taken to the map's middle by the minimap.
  const minimap = await boxOf(page, '.editor-minimap__map');
  if (nodes.length <= CLEAR_NEEDED && minimap !== null) {
    await page.mouse.click(minimap.x + minimap.width / 2, minimap.y + minimap.height / 2);
    await frames(page, SETTLE_FRAMES);
    nodes = await findSpots();
  }
  const [home, pasted, dragged] = nodes;
  if (home === undefined || pasted === undefined || dragged === undefined) {
    pass.result.warnings.push('select: the view holds no two nodes a tree stands on with nothing in front');
    return;
  }
  await page.mouse.click(home.x, home.y);
  if (!(await holdsSoon(page, objectStands, home))) {
    fail('select: „Postaw” placed no tree');
    return;
  }
  const tree = await page.evaluate(objectOn, home);

  // A click takes the tree; Ctrl + C and Ctrl + V paste its copy where a click lands.
  await page.locator('.editor-objects__tool').nth(SELECT_TOOL).click();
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
  const from = await pointNow(page, view, pasted);
  const to = await pointNow(page, view, dragged);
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
