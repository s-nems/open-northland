// One real map through the editor smoke: it opens with its files and draws, the pointer reaches it,
// each stage opens, a raised stroke and a placed tree show on the map and undo, a resize and a new
// sub-map build the view anew, a save survives a reload, and „Zagraj” starts a match whose way back
// opens the editor on the map as saved.
import assert from 'node:assert/strict';
import {
  assertDraws,
  changedSince,
  editorReady,
  laneHash,
  mapDigest,
  nodeAt,
  shotsBefore,
  viewBox,
} from './page.mjs';

/** A large map opens in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** The fewest pixels a stroke or a placed tree changes in its clip of the view. */
const LEAST_CHANGED = 40;
/** An undone edit leaves at most this share of the pixels it changed differing from the view before. */
const UNDONE_SHARE = 0.5;
/** The pointer's second spot over the map, away from the first, in px. */
const POINTER_MOVE_PX = { x: 120, y: 70 };
/** How far a stroke drags, in screen px, and in how many moves. */
const STROKE_PX = { x: 90, y: 30 };
const DRAG_STEPS = 6;
/** The px around a stroke, and around a tree's node, that their clips of the view take; a tree's
 *  picture stands above its node. */
const STROKE_MARGIN_PX = 60;
const TREE_CLIP_PX = { left: 80, right: 80, above: 160, below: 40 };
/** The stage tabs the smoke works on, by their place. */
const TERRAIN = 0;
const OBJECTS = 1;
const RULES = 3;
const STAGE_COUNT = 6;
/** „Postaw” among the Obiekty stage's tool tiles, its catalogue, and the tree the smoke places from
 *  it: tall enough to show at any zoom. */
const PLACE_TOOL = 1;
const PICKER = '.editor-objects__picker:not([hidden])';
const TREE = 'Buk 1';
/** The nodes around a free node that hold no object either, so nothing stands in front of the tree's
 *  picture: either side, and the rows above and below. */
const CLEAR_NODES = { side: 2, above: 2, below: 6 };
/** Where the smoke looks for a free node for the tree, as shares of the view: clear of the view bar
 *  above and the minimap below on the right. */
const SCAN = { left: 0.15, right: 0.65, top: 0.2, bottom: 0.75, columns: 8, rows: 6 };
/** Cells the resize adds east and south, keeping the top left corner. */
const GROWN_CELLS = 2;
/** The id the first sub-map a map without one takes. */
const FIRST_SUB_MAP = 's1';
/** Ticks the match must run before the smoke calls it running. */
const RUNNING_TICKS = 20;
const TICK_POLL_MS = 250;
/** Esc presses for the pause menu: the first may close an opening briefing; each waits this long. */
const MENU_TRIES = 6;
const MENU_SHOWS_MS = 5_000;

const stageTab = (page, index) => page.locator('.editor-stages').getByRole('tab').nth(index);

const savedState = () => {
  const { saver } = window.__opennorthlandEditor;
  return {
    mapId: saver.mapId,
    stored: saver.stored,
    address: new URLSearchParams(window.location.search).get('editor'),
  };
};

/** The object the main map holds on node `(hx, hy)`, by its kind's name, or null. Runs in the page. */
const objectOn = ({ hx, hy }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  // The half-cell lattice has two nodes a cell each way.
  return terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] ?? null;
};

/** Whether the main map holds no object on node `(hx, hy)` nor near it. Runs in the page. */
const clearAround = ({ hx, hy, side, above, below }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  const width = terrain.width * 2;
  for (let y = Math.max(0, hy - above); y <= Math.min(terrain.height * 2 - 1, hy + below); y++)
    for (let x = Math.max(0, hx - side); x <= Math.min(width - 1, hx + side); x++)
      if (terrain.names.objects[terrain.lanes.objectType[y * width + x]] !== undefined) return false;
  return true;
};

const laneIs = ({ lane, value, want }) => {
  const values = window.__opennorthlandEditor.model.main.terrain.lanes[lane];
  let hash = 0;
  for (let at = 0; at < values.length; at++) hash = (Math.imul(hash, 31) + values[at]) | 0;
  return (hash === value) === want;
};

const objectIs = ({ hx, hy, name, want }) => {
  const { terrain } = window.__opennorthlandEditor.model.main;
  return (terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] === name) === want;
};

/** What the mouse line says over a node the chosen kind can take, and over one it refuses. */
async function placeWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const { mouse } = (await editor.loadEditorMessages(i18n.currentLocale())).objects;
  return {
    places: i18n.formatMessage(mouse.places, { kind: '' }),
    refused: i18n.formatMessage(mouse.refused, { reason: '' }),
  };
}

/** Undoes the step just made, which leaves the view as it was before, and redoes it; `holds(arg)`
 *  answers whether the map holds the step. */
async function undoRedo(page, what, holds, arg, { befores, clip, changed }) {
  await page.keyboard.press('Control+z');
  await page.waitForFunction(holds, { ...arg, want: false });
  const left = await changedSince(page, befores, clip);
  assert.ok(left <= changed * UNDONE_SHARE, `${what} undone still shows (${left} of ${changed} px)`);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(holds, { ...arg, want: true });
}

/** Opens `mapId` in the editor, holding the bytes of every file it lists, and checks it draws and
 *  takes the pointer. */
export async function openMap(page, origin, mapId) {
  await page.goto(
    `${origin}/?${new URLSearchParams({ editor: mapId, fullscreen: 'off', weather: 'clear' })}`,
  );
  await page.waitForFunction(editorReady, null, { timeout: OPEN_TIMEOUT_MS });
  const files = await page.evaluate(() => {
    const { model } = window.__opennorthlandEditor;
    return model.meta.assets
      .filter((asset) => model.assetFiles.get(asset.id) === undefined)
      .map(({ id }) => id);
  });
  assert.deepEqual(files, [], 'the editor holds every file the map lists');
  const view = await viewBox(page);
  await assertDraws(page, 'the map view', view);
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const first = await nodeAt(page, centre);
  const second = await nodeAt(page, { x: centre.x + POINTER_MOVE_PX.x, y: centre.y + POINTER_MOVE_PX.y });
  assert.ok(first !== null && second !== null, '„Pozycja” names a node with the pointer over the map');
  assert.notDeepEqual(first, second, '„Pozycja” follows the pointer');
}

/** Each of the six stages opens its panel from its tab. */
export async function openStages(page) {
  assert.equal(await page.locator('.editor-stages').getByRole('tab').count(), STAGE_COUNT, 'six stage tabs');
  for (let index = 0; index < STAGE_COUNT; index++) {
    // A click on the open stage's tab folds its panel away, so only another stage's tab is clicked.
    if ((await stageTab(page, index).getAttribute('aria-selected')) !== 'true')
      await stageTab(page, index).click();
    await page.locator('.editor-panel > .editor-stage').nth(index).waitFor({ state: 'visible' });
    assert.equal(await stageTab(page, index).getAttribute('aria-selected'), 'true', `tab ${index} is chosen`);
  }
}

/** A stroke of „Podnieś” over the middle of the view raises the ground, shows, undoes and redoes. */
export async function strokeGround(page) {
  await stageTab(page, TERRAIN).click();
  const view = await viewBox(page);
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const clip = {
    x: centre.x - STROKE_MARGIN_PX,
    y: centre.y - STROKE_MARGIN_PX,
    width: STROKE_PX.x + 2 * STROKE_MARGIN_PX,
    height: STROKE_PX.y + 2 * STROKE_MARGIN_PX,
  };
  await page.keyboard.press('r');
  const before = await page.evaluate(laneHash, 'elevation');
  const befores = await shotsBefore(page, clip);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(centre.x + STROKE_PX.x, centre.y + STROKE_PX.y, { steps: DRAG_STEPS });
  await page.mouse.up();
  const raised = await page.evaluate(laneHash, 'elevation');
  assert.notEqual(raised, before, 'a stroke of „Podnieś” changes the heights');
  const changed = await changedSince(page, befores, clip);
  assert.ok(changed >= LEAST_CHANGED, `the stroke shows on the map (${changed} px)`);
  await undoRedo(
    page,
    'the stroke',
    laneIs,
    { lane: 'elevation', value: raised },
    { befores, clip, changed },
  );
}

/** „Postaw” puts a beech on a free node in view, which shows, undoes and redoes. */
export async function placeTree(page) {
  await stageTab(page, OBJECTS).click();
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  await page.locator(PICKER).getByRole('option').filter({ hasText: TREE }).first().click();
  const view = await viewBox(page);
  const words = await page.evaluate(placeWords);
  let spot = null;
  for (let row = 0; row < SCAN.rows && spot === null; row++) {
    for (let column = 0; column < SCAN.columns && spot === null; column++) {
      const point = {
        x: view.x + view.width * (SCAN.left + ((SCAN.right - SCAN.left) * column) / (SCAN.columns - 1)),
        y: view.y + view.height * (SCAN.top + ((SCAN.bottom - SCAN.top) * row) / (SCAN.rows - 1)),
      };
      const node = await nodeAt(page, point);
      if (node === null || !(await page.evaluate(clearAround, { ...node, ...CLEAR_NODES }))) continue;
      const line = (await page.locator('.editor-mouse').textContent()) ?? '';
      if (line.includes(words.places) && !line.includes(words.refused)) spot = { ...point, ...node };
    }
  }
  assert.ok(spot !== null, 'a free node in view takes a tree');
  const clip = {
    x: spot.x - TREE_CLIP_PX.left,
    y: spot.y - TREE_CLIP_PX.above,
    width: TREE_CLIP_PX.left + TREE_CLIP_PX.right,
    height: TREE_CLIP_PX.above + TREE_CLIP_PX.below,
  };
  const befores = await shotsBefore(page, clip);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(objectOn, spot);
  const name = await page.evaluate(objectOn, spot);
  const changed = await changedSince(page, befores, clip);
  assert.ok(changed >= LEAST_CHANGED, `the tree shows on the map (${changed} px)`);
  await undoRedo(page, 'the tree', objectIs, { hx: spot.hx, hy: spot.hy, name }, { befores, clip, changed });
}

/** The view, built anew once the open map changes shape, draws again: after a resize and its undo,
 *  and on a new sub-map and the main map its undo shows again. */
export async function rebuildViews(page) {
  const size = () =>
    page.evaluate(() => {
      const { terrain } = window.__opennorthlandEditor.model.main;
      return { width: terrain.width, height: terrain.height };
    });
  const before = await size();
  const grown = { width: before.width + GROWN_CELLS, height: before.height + GROWN_CELLS };
  const rebuilt = async (what) => {
    await page.waitForFunction(editorReady, null, { timeout: OPEN_TIMEOUT_MS });
    await page.evaluate(() => window.__opennorthlandEditor.idle());
    await assertDraws(page, what, await viewBox(page));
  };
  await page.locator('.editor-status__size').click();
  const fields = page.locator('dialog .editor-resize__number');
  await fields.nth(0).fill(String(grown.width));
  await fields.nth(1).fill(String(grown.height));
  await page.locator('dialog .editor-resize__anchor[data-anchor="nw"]').click();
  await page.locator('dialog .on-button--primary').click();
  await page.waitForFunction((want) => {
    const { terrain } = window.__opennorthlandEditor?.model.main ?? {};
    return terrain?.width === want.width && terrain.height === want.height;
  }, grown);
  await rebuilt('the view of the grown map');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(
    (want) => window.__opennorthlandEditor?.model.main.terrain.width === want,
    before.width,
  );
  await rebuilt('the view of the resize undone');
  assert.deepEqual(await size(), before, 'the undo gives the map its size back');

  const shows = async (subMap, what) => {
    await page.waitForFunction((id) => new URL(location.href).searchParams.get('submap') === id, subMap, {
      timeout: OPEN_TIMEOUT_MS,
    });
    // The view is compared on Teren, where the smoke drew it.
    await stageTab(page, TERRAIN).click();
    await rebuilt(what);
  };
  await stageTab(page, RULES).click();
  await page
    .locator('.editor-rules')
    .getByRole('tab', { name: /^Mechaniki/ })
    .click();
  await page.locator('.editor-submaps__add').click();
  await page.locator('dialog[open] .editor-first__nameinput').waitFor();
  await page.keyboard.press('Enter');
  await shows(FIRST_SUB_MAP, 'the view of a new sub-map');
  await page.keyboard.press('Control+z');
  await shows(null, 'the main map once the sub-map is undone');
  assert.equal(
    await page.evaluate(() => window.__opennorthlandEditor.model.subMaps.size),
    0,
    'the undo takes the sub-map off',
  );
}

/** „Nowa mapa” from „Moje mapy” over the copy's unsaved changes asks first, and „Zostań w edytorze”
 *  keeps the map as it was. */
export async function leaveAsks(page) {
  const before = { state: await page.evaluate(savedState), digest: await page.evaluate(mapDigest) };
  assert.ok(!before.state.stored, 'the copy is unsaved before its first save');
  await page.locator('.editor-top__library').click();
  await page.locator('.editor-library__actions').getByRole('button', { name: 'Nowa mapa' }).click();
  await page.locator('dialog[open] .editor-first__nameinput').waitFor();
  await page.keyboard.press('Enter');
  const asked = page.getByRole('dialog', { name: 'Mapa nie jest zapisana' });
  await asked.getByRole('button', { name: 'Zostań w edytorze' }).click();
  await asked.waitFor({ state: 'detached' });
  // „Moje mapy” may stay open under the question.
  if ((await page.locator('dialog.editor-library[open]').count()) > 0) await page.keyboard.press('Escape');
  await page.locator('dialog[open]').first().waitFor({ state: 'detached' });
  assert.equal((await page.evaluate(savedState)).mapId, before.state.mapId, 'the editor stays on the map');
  assert.deepEqual(await page.evaluate(mapDigest), before.digest, 'the map keeps its unsaved changes');
}

/** The first Ctrl+S stores the copy under its own address, and a reload opens it as saved. Answers
 *  the saved map's id and digest. */
export async function saveAndReload(page) {
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => {
    const { saver } = window.__opennorthlandEditor;
    return saver.stored && saver.status === 'saved';
  });
  const saved = await page.evaluate(savedState);
  assert.equal(saved.address, saved.mapId, 'the saved map takes its own address');
  const digest = await page.evaluate(mapDigest);
  await page.reload();
  await page.waitForFunction(editorReady, null, { timeout: OPEN_TIMEOUT_MS });
  const reopened = await page.evaluate(savedState);
  assert.equal(reopened.mapId, saved.mapId, 'the reload opens the saved map');
  assert.ok(reopened.stored, 'the reopened map is the stored one');
  assert.deepEqual(await page.evaluate(mapDigest), digest, 'the reopened map is as saved');
  return { mapId: saved.mapId, digest };
}

/** „Zagraj” saves the map and starts a match on it that runs and draws; the pause menu's „Wróć do
 *  edytora” opens the editor on the map as it was saved. */
export async function playAndBack(page, saved) {
  await page.keyboard.press('F5');
  await page.getByRole('dialog').getByRole('button', { name: 'Zapisz i zagraj' }).click();
  await page.locator('.main-menu__lobby-start').click({ timeout: OPEN_TIMEOUT_MS });
  await page.waitForFunction(
    () =>
      new URLSearchParams(window.location.search).has('map') &&
      document.querySelector('.main-menu__lobby') === null &&
      document.querySelector('.boot-card') === null &&
      window.__opennorthland !== undefined,
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  const perf = () => page.evaluate(() => window.__opennorthland.perf());
  // The map's opening briefing holds the match until the player closes it.
  if ((await perf()).paused) await page.keyboard.press('Escape');
  await page.waitForFunction(
    async (tick) => (await window.__opennorthland.perf()).tick >= tick,
    (await perf()).tick + RUNNING_TICKS,
    {
      timeout: OPEN_TIMEOUT_MS,
      polling: TICK_POLL_MS,
    },
  );
  await assertDraws(page, 'the match');

  const menu = page.locator('.on-system-menu');
  // Each Esc waits for the menu first: a press while a slow machine still opens it closes it again.
  for (let tries = 0; tries < MENU_TRIES && !(await menu.isVisible()); tries++) {
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'visible', timeout: MENU_SHOWS_MS }).catch(() => undefined);
  }
  await page.getByRole('button', { name: 'Wróć do edytora' }).click();
  await page.waitForFunction(editorReady, null, { timeout: OPEN_TIMEOUT_MS });
  assert.equal((await page.evaluate(savedState)).mapId, saved.mapId, 'the way back opens the map played');
  assert.deepEqual(await page.evaluate(mapDigest), saved.digest, 'the way back opens the map as saved');
}
