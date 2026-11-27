// The Obiekty stage's part of the editor pass: „Rozsiej” taken up as the stage opens, then with „Postaw” a
// tree and a wall with an owner placed and each undone and redone, a click on water refused, and Alt +
// click taking the wall's kind and owner back into the options.
import { boxOf, frames, positionAt } from './page.mjs';
import { holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

/** „Rozsiej” and „Postaw” among the stage's tool tiles. */
const SCATTER_TOOL = 0;
const PLACE_TOOL = 1;
export const MOUSE_LINE = '.editor-mouse';
/** The catalogue of the tool chosen: „Rozsiej” and „Postaw” each keep one, and one of them is hidden. */
export const SHOWN_PICKER = '.editor-objects__picker:not([hidden])';
export const CHIP = `${SHOWN_PICKER} .editor-objects__chip`;
const CHOSEN_TILE = `${SHOWN_PICKER} .editor-objects__tile[aria-selected="true"]`;
/** The part of the view the pass looks for a node in, as fractions of its box: clear of the view bar
 *  above and the minimap below on the right. */
const SCAN = { left: 0.12, right: 0.7, top: 0.18, bottom: 0.8, columns: 14, rows: 10 };
/** How far and in how many moves the Space grab drags the view, in px. */
const SPACE_DRAG_PX = { x: 160, y: 90 };
const SPACE_DRAG_STEPS = 6;
/** A minimap pixel reads as water when its blue passes its red by this much and its green at all. */
const WATER_BLUE_OVER_RED = 40;
/** Minimap pixels the look for water steps by. */
const WATER_SCAN_STEP_PX = 2;
const RGBA_STRIDE = 4;

/** The stage's words in the page's language: what the mouse line says over a node the chosen kind can
 *  take and over water a land kind cannot, and the labels the pass clicks. */
async function stageWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const all = await editor.loadEditorMessages(i18n.currentLocale());
  const words = all.objects;
  return {
    moves: all.shell.mouse.moves,
    places: i18n.formatMessage(words.mouse.places, { kind: '' }),
    refused: i18n.formatMessage(words.mouse.refused, { reason: '' }),
    onWater: i18n.formatMessage(words.mouse.refused, { reason: words.refusals.landOnly }),
    trees: words.categories.trees.label,
    other: words.categories.other.label,
    walls: words.groups.walls,
  };
}

/** The object the map holds on node `(hx, hy)`: its kind's name and owner, or null for none. */
export const objectOn = ({ hx, hy }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  // The half-cell lattice has two nodes a cell each way.
  const node = hy * terrain.width * 2 + hx;
  const name = terrain.names.objects[terrain.lanes.objectType[node]];
  return name === undefined ? null : { name, owner: terrain.lanes.objectOwner[node] };
};

/** Whether the map holds an object on node `(hx, hy)`. */
const objectStands = ({ hx, hy }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  return terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] !== undefined;
};

/** Whether the map holds `object` on its node, as `want` says. */
const objectHeld = ({ hx, hy, name, owner, want }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  const node = hy * terrain.width * 2 + hx;
  const held = terrain.names.objects[terrain.lanes.objectType[node]] === name;
  return (held && (owner === null || terrain.lanes.objectOwner[node] === owner)) === want;
};

/** The screen point of the minimap's water nearest its middle, where an inner lake or river beats the
 *  sea at the edge; null for a map the minimap shows no water on. */
const minimapWater = ({ overRed, step, stride }) => {
  const canvas = document.querySelector('.editor-minimap__map');
  if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0 || canvas.height === 0) return null;
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let best = null;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const at = (y * width + x) * stride;
      if (data[at + 2] < data[at] + overRed || data[at + 2] < data[at + 1]) continue;
      const off = (x - width / 2) ** 2 + (y - height / 2) ** 2;
      if (best === null || off < best.off) best = { x, y, off };
    }
  }
  if (best === null) return null;
  const box = canvas.getBoundingClientRect();
  return { x: box.left + (best.x / width) * box.width, y: box.top + (best.y / height) * box.height };
};

/** A free node over water in view whose mouse line reads `wanted(line)`, with its screen point; without
 *  water in view a click of the minimap takes the view to some first. Null when none is found. */
export async function findWater({ page, fail }, view, wanted) {
  const water = await findNode(page, view, wanted);
  if (water !== null) return water;
  const sea = await page.evaluate(minimapWater, {
    overRed: WATER_BLUE_OVER_RED,
    step: WATER_SCAN_STEP_PX,
    stride: RGBA_STRIDE,
  });
  if (sea === null) return null;
  await page.mouse.click(sea.x, sea.y);
  await keyboardStays(page, fail, 'objects: a click of the minimap');
  await frames(page);
  return findNode(page, view, wanted);
}

/** The points of the view the pass tries, row by row. */
function scanPoints(view) {
  const points = [];
  for (let row = 0; row < SCAN.rows; row++) {
    for (let column = 0; column < SCAN.columns; column++) {
      points.push({
        x: view.x + view.width * (SCAN.left + ((SCAN.right - SCAN.left) * column) / (SCAN.columns - 1)),
        y: view.y + view.height * (SCAN.top + ((SCAN.bottom - SCAN.top) * row) / (SCAN.rows - 1)),
      });
    }
  }
  return points;
}

/** The kinds standing in front of node `(hx, hy)` within `side` nodes either way and `rows` rows down,
 *  whose pictures may cover the node's own. */
export const kindsInFront = ({ hx, hy, side, rows }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  const width = terrain.width * 2;
  const kinds = [];
  for (let y = hy + 1; y <= hy + rows; y++) {
    for (let x = hx - side; x <= hx + side; x++) {
      if (x < 0 || x >= width || y >= terrain.height * 2) continue;
      const name = terrain.names.objects[terrain.lanes.objectType[y * width + x]];
      if (name !== undefined) kinds.push(name);
    }
  }
  return kinds;
};
/** How far in front of a node a tall picture reaches back over it, in nodes: an editor pass value above
 *  the content's tallest trees at the pass's zoom. */
export const FRONT_REACH = { side: 4, rows: 14 };

/** The first point of the view over the map whose node holds no object and where the mouse line and the
 *  hex line read `wanted(line, hexLine)`, with its node; null when none does. */
export async function findNode(page, view, wanted) {
  const [found = null] = await findNodes(page, view, wanted, 1);
  return found;
}

/** Up to `count` free nodes in view whose mouse line reads `wanted(line, hexLine)`, each with its screen
 *  point, in the order the scan meets them. */
export async function findNodes(page, view, wanted, count) {
  const found = [];
  for (const point of scanPoints(view)) {
    const onMap = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS',
      point,
    );
    if (!onMap) continue;
    const at = await positionAt(page, point.x, point.y);
    if (typeof at === 'string' || (await page.evaluate(objectOn, at)) !== null) continue;
    if (found.some((node) => node.hx === at.hx && node.hy === at.hy)) continue;
    const mouse = (await page.locator(MOUSE_LINE).textContent()) ?? '';
    if (!wanted(mouse, (await page.locator('.editor-hexline').textContent()) ?? '')) continue;
    found.push({ ...point, ...at });
    if (found.length === count) break;
  }
  return found;
}

/** Place the chosen kind on a free node the mouse line says it takes; the placed object, or null. */
async function placeChosen({ page, fail }, view, words, what) {
  const spot = await findNode(
    page,
    view,
    (line) => line.includes(words.places) && !line.includes(words.refused),
  );
  if (spot === null) {
    fail(`objects: no node in view takes ${what}`);
    return null;
  }
  await page.mouse.click(spot.x, spot.y);
  if (!(await holdsSoon(page, objectStands, spot))) fail(`objects: a click places no ${what}`);
  const placed = await page.evaluate(objectOn, spot);
  return placed === null ? null : { ...spot, ...placed };
}

/** Space + left drag over the middle of the view: the view moves and no step is made. */
async function spaceDrag({ page, fail }, view, words, while_) {
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const before = await positionAt(page, centre.x, centre.y);
  await page.evaluate(() => {
    window.__editorPassStep = window.__opennorthlandEditor.history.nextUndo;
  });
  const leftHint = () => page.locator(`${MOUSE_LINE} .editor-mouse__hint`).first().textContent();
  await page.keyboard.down('Space');
  await frames(page);
  if (!((await leftHint()) ?? '').includes(words.moves))
    fail(`objects: with ${while_} the mouse line does not say a held Space moves the view`);
  await page.mouse.down();
  await page.mouse.move(centre.x + SPACE_DRAG_PX.x, centre.y + SPACE_DRAG_PX.y, { steps: SPACE_DRAG_STEPS });
  if (!((await leftHint()) ?? '').includes(words.moves))
    fail(`objects: with ${while_} the mouse line does not say the drag moves the view`);
  await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await positionAt(page, centre.x, centre.y);
  const still =
    typeof before !== 'string' &&
    typeof after !== 'string' &&
    before.hx === after.hx &&
    before.hy === after.hy;
  if (still) fail(`objects: Space + drag with ${while_} does not move the view`);
  if (!(await page.evaluate(() => window.__opennorthlandEditor.history.nextUndo === window.__editorPassStep)))
    fail(`objects: Space + drag with ${while_} placed an object`);
  await keyboardStays(page, fail, `objects: Space + drag with ${while_}`);
}

export async function passObjects(pass) {
  const { page, result, fail, shot, stageTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('objects').click();
  await page.locator('.editor-objects').waitFor();
  result.stageMs.objects = Date.now() - openedAt;
  if ((await page.locator('.editor-objects__tool').nth(SCATTER_TOOL).getAttribute('aria-pressed')) !== 'true')
    fail('objects: „Rozsiej” is not taken up as the stage opens');
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  const view = await boxOf(page, '.editor-view');
  if (view === null) {
    fail('objects: the map view does not show');
    return;
  }
  const words = await page.evaluate(stageWords);

  // A tree: the stage opens on the first tree.
  const tree = await placeChosen(pass, view, words, 'tree');
  await shot('objects-tree');
  if (tree !== null) await undoRedo(pass, 'objects: a tree', 'objects', objectHeld, { ...tree, owner: null });

  // Space + drag over the map moves the view and places nothing, with a catalogue tile holding the keyboard.
  await page.locator(CHOSEN_TILE).focus();
  await spaceDrag(pass, view, words, 'a tile holding the keyboard');
  // The same after the kind was found by search and placed: the click takes the keyboard off the field.
  const label = (await page.locator(`${CHOSEN_TILE} .editor-objects__label`).textContent()) ?? '';
  const search = page.locator(`${SHOWN_PICKER} .editor-objects__search input`);
  await search.fill(label);
  await search.press('Enter');
  const searched = await placeChosen(pass, view, words, 'tree found by search');
  if (searched !== null) {
    await spaceDrag(pass, view, words, 'a kind found by search and placed');
    if ((await search.inputValue()) !== label) fail('objects: Space + drag typed into the search field');
    await search.fill('');
  }

  // An owned wall of the map's first player.
  await page.locator(CHIP, { hasText: words.other }).click();
  const walls = page
    .locator('.editor-objects__heading', { hasText: words.walls })
    .locator('xpath=following-sibling::div[1]')
    .locator('.editor-objects__tile');
  if ((await walls.count()) === 0) fail('objects: „Inne” lists no walls');
  else {
    // The first of „Mury i bramy” a player may own: a palisade or its gate, whose owner row shows.
    const ownerRow = page.locator('.editor-objects__owners');
    for (let at = 0; at < (await walls.count()); at++) {
      await walls.nth(at).click();
      if (await ownerRow.isVisible()) break;
    }
    const owners = page.locator('.editor-objects__owner');
    const seat =
      facts.seats > 0 && (await owners.count()) > 1 ? Number(await owners.nth(1).textContent()) : null;
    if (facts.seats > 0 && seat === null) fail('objects: a wall offers no player to own it');
    if (seat !== null) await owners.nth(1).click();
    const wall = await placeChosen(pass, view, words, 'wall');
    if (wall !== null && seat !== null && wall.owner !== seat)
      fail(`objects: the wall belongs to ${wall.owner}, not player ${seat}`);
    await shot('objects-wall');
    if (wall !== null) {
      await undoRedo(pass, 'objects: a wall', 'objects', objectHeld, { ...wall, owner: seat });
      // Alt + click on the wall, with a tree chosen, takes the picture under the pointer: the wall with
      // its owner, unless an object in front covers it there.
      const inFront = await page.evaluate(kindsInFront, { hx: wall.hx, hy: wall.hy, ...FRONT_REACH });
      await page.locator(CHIP, { hasText: words.trees }).click();
      await page.keyboard.down('Alt');
      await page.mouse.click(wall.x, wall.y);
      await page.keyboard.up('Alt');
      await frames(page);
      const tip = (await page.locator(CHOSEN_TILE).getAttribute('data-tip')) ?? '';
      const took = [wall.name, ...inFront].find((name) => tip.includes(name));
      if (took === undefined) fail(`objects: Alt + click on the wall chose „${tip}”`);
      if (seat !== null && took === wall.name) {
        const pressed = page.locator('.editor-objects__owner[aria-checked="true"]');
        if (Number(await pressed.textContent()) !== seat)
          fail('objects: Alt + click did not take the wall’s owner');
      }
      await keyboardStays(page, fail, 'objects: Alt + click');
    }
  }

  // A tree refused on water: no step, nothing placed. Without water in view, a click of the minimap
  // takes the view to some.
  const trees = page.locator(CHIP, { hasText: words.trees });
  await trees.click();
  const water = await findWater(pass, view, (line) => line.includes(words.onWater));
  if (water === null) result.warnings.push('objects: no water found to refuse a tree on');
  else {
    // The step the history would undo next, kept in the page to compare by identity.
    await page.evaluate(() => {
      window.__editorPassStep = window.__opennorthlandEditor.history.nextUndo;
    });
    await page.mouse.click(water.x, water.y);
    await frames(page);
    if (await page.evaluate(objectStands, water)) fail('objects: a tree stands on water');
    if (
      !(await page.evaluate(() => window.__opennorthlandEditor.history.nextUndo === window.__editorPassStep))
    )
      fail('objects: a refused click made a step');
    await shot('objects-water');
    await keyboardStays(page, fail, 'objects: a click on water');
  }
}
