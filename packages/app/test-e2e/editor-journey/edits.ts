import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { loadEditorMessages } from '../../src/i18n/editor/index.js';
import { formatMessage, type Locale } from '../../src/i18n/index.js';
import {
  assertDraws,
  type Clip,
  centreOf,
  changedSince,
  editorOpen,
  frames,
  laneHash,
  mapDigest,
  type Node,
  nodeAt,
  OPEN_TIMEOUT_MS,
  openStage,
  opens,
  STAGE_COUNT,
  STAGE_TABS,
  shotsBefore,
  shown,
  stageTab,
  viewBox,
} from './page.js';

/** The fewest pixels a stroke or a placed tree changes in its clip of the view. */
const LEAST_CHANGED = 40;
/** An undone edit leaves at most this share of the pixels it changed differing from the view before. */
const UNDONE_SHARE = 0.5;
/** The pointer's second spot over the map, away from the first, in px. */
const POINTER_MOVE_PX = { x: 120, y: 70 };
/** How far a stroke drags across the middle of the view, in screen px, and in how many moves. */
const STROKE_PX = { x: 90, y: 30 };
const STROKE_STEPS = 6;
/** The px around a stroke, and around a tree's node, that their clips of the view take; a tree's
 *  picture stands above its node. */
const STROKE_MARGIN_PX = 60;
const TREE_CLIP_PX = { left: 80, right: 80, above: 160, below: 40 };
/** The palette places of the grounds tried in turn until a stroke changes the ground. */
const GROUND_TRIES = [5, 12, 0];
/** „Postaw” among the Obiekty stage's tool tiles, its catalogue, and the tree placed from it: tall
 *  enough to show at any zoom. */
const PLACE_TOOL = 1;
const PICKER = '.editor-objects__picker:not([hidden])';
const TREE = 'Buk 1';
/** The nodes around the tree's node whose objects could stand in front of its picture: either side,
 *  and the rows above and below. */
const AROUND_NODES = { side: 2, above: 2, below: 6 };
/** Where a free node for the tree is looked for, as shares of the view: clear of the view bar above
 *  and the minimap below on the right. */
const SCAN = { left: 0.15, right: 0.65, top: 0.2, bottom: 0.75, columns: 8, rows: 6 };
/** The places on the minimap, as shares of its picture each way, a click moves the view to in turn
 *  when the view a map opens on has no free node, as over open sea. */
const MINIMAP_SHARES = [0.5, 0.25, 0.75, 0.1, 0.9];
/** Cells the resize adds east and south, keeping the top left corner. */
const GROWN_CELLS = 2;

/** The main map's middle cell. Runs in the page. */
export const middleCell = (): { col: number; row: number } => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  if (terrain === undefined) throw new Error('no editor');
  return { col: Math.floor(terrain.width / 2), row: Math.floor(terrain.height / 2) };
};

/** Raises the main map's cell `(col, row)` to `height` as one step of the history; whether it
 *  changed. Runs in the page. */
export const raiseCell = ({ col, row, height }: { col: number; row: number; height: number }): boolean => {
  const editor = window.__opennorthlandEditor;
  if (editor === undefined) throw new Error('no editor');
  const { model, history } = editor;
  const edit = model.editTerrain(null);
  edit.set('elevation', row * model.main.terrain.width + col, height);
  const raised = edit.finish({ name: { key: 'terrain.steps.raise', params: {} }, stage: 'terrain' });
  if (raised !== null) history.record(raised);
  return raised !== null;
};

/** The editor's height of the main map's cell `(col, row)`. Runs in the page. */
export const heightAt = ({ col, row }: { col: number; row: number }): number | undefined => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  return terrain?.lanes.elevation[row * terrain.width + col];
};

/** The object kind the main map holds on node `(hx, hy)`, or null. Runs in the page. */
const objectOn = ({ hx, hy }: Node): string | null => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  if (terrain === undefined) return null;
  // The half-cell lattice has two nodes a cell each way.
  return terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx] ?? -1] ?? null;
};

/** How many objects the main map holds around node `(hx, hy)`. Runs in the page. */
const objectsAround = ({ hx, hy, side, above, below }: Node & typeof AROUND_NODES): number => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  if (terrain === undefined) throw new Error('no editor');
  const width = terrain.width * 2;
  let count = 0;
  for (let y = Math.max(0, hy - above); y <= Math.min(terrain.height * 2 - 1, hy + below); y++)
    for (let x = Math.max(0, hx - side); x <= Math.min(width - 1, hx + side); x++)
      if (terrain.names.objects[terrain.lanes.objectType[y * width + x] ?? -1] !== undefined) count++;
  return count;
};

/** The size of the main map in cells. Runs in the page. */
const mapSize = (): { width: number; height: number } => {
  const terrain = window.__opennorthlandEditor?.model.main.terrain;
  if (terrain === undefined) throw new Error('no editor');
  return { width: terrain.width, height: terrain.height };
};

/** The ids of the open map's sub-maps. Runs in the page. */
const subMapIds = (): string[] => [...(window.__opennorthlandEditor?.model.subMaps.keys() ?? [])];

/** The clip around a stroke from `from` across `STROKE_PX`. */
const strokeClip = (from: { x: number; y: number }): Clip => ({
  x: from.x - STROKE_MARGIN_PX,
  y: from.y - STROKE_MARGIN_PX,
  width: STROKE_PX.x + 2 * STROKE_MARGIN_PX,
  height: STROKE_PX.y + 2 * STROKE_MARGIN_PX,
});

/** Drags the pointer across the middle of the view, as a stroke of the tool in hand. */
async function strokeMiddle(page: Page): Promise<void> {
  const from = centreOf(await viewBox(page));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + STROKE_PX.x, from.y + STROKE_PX.y, { steps: STROKE_STEPS });
  await page.mouse.up();
}

/** Undoes the step just made, which leaves `clip` of the view as it was before, and redoes it;
 *  `holds()` answers whether the map holds the step. */
async function undoRedo(
  page: Page,
  what: string,
  holds: () => Promise<boolean>,
  { befores, clip, changed }: { befores: readonly Buffer[]; clip: Clip; changed: number },
): Promise<void> {
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__opennorthlandEditor?.history.nextRedo !== null);
  assert.equal(await holds(), false, `${what} undone leaves the map`);
  const left = await changedSince(page, befores, clip);
  assert.ok(left <= changed * UNDONE_SHARE, `${what} undone still shows (${left} of ${changed} px)`);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => window.__opennorthlandEditor?.history.nextRedo === null);
  assert.equal(await holds(), true, `${what} redone is on the map again`);
}

/** The opened map holds every file it lists, draws, and „Pozycja” follows the pointer over it. */
export async function checkOpened(page: Page): Promise<void> {
  const missing = await page.evaluate(() => {
    const model = window.__opennorthlandEditor?.model;
    if (model === undefined) throw new Error('no editor');
    return model.meta.assets
      .filter((asset) => model.assetFiles.get(asset.id) === undefined)
      .map(({ id }) => id);
  });
  assert.deepEqual(missing, [], 'the editor holds every file the map lists');
  const view = await viewBox(page);
  await assertDraws(page, 'the map view', view);
  const centre = centreOf(view);
  const first = await nodeAt(page, centre);
  const second = await nodeAt(page, { x: centre.x + POINTER_MOVE_PX.x, y: centre.y + POINTER_MOVE_PX.y });
  assert.ok(first !== null && second !== null, '„Pozycja” names a node with the pointer over the map');
  assert.notDeepEqual(first, second, '„Pozycja” follows the pointer');
}

/** Each of the six stages opens its panel from its tab. */
export async function openStages(page: Page): Promise<void> {
  assert.equal(await page.locator('.editor-stages').getByRole('tab').count(), STAGE_COUNT, 'six stage tabs');
  for (let index = 0; index < STAGE_COUNT; index++) {
    await openStage(page, index);
    assert.equal(await stageTab(page, index).getAttribute('aria-selected'), 'true', `tab ${index} is chosen`);
  }
}

/** A stroke of „Podnieś” over the middle of the view raises the ground, shows, undoes and redoes. */
export async function raiseGround(page: Page): Promise<void> {
  await openStage(page, STAGE_TABS.terrain);
  const clip = strokeClip(centreOf(await viewBox(page)));
  await page.keyboard.press('r');
  const before = await laneHash(page, 'elevation');
  const befores = await shotsBefore(page, clip);
  await strokeMiddle(page);
  const raised = await laneHash(page, 'elevation');
  assert.notEqual(raised, before, 'a stroke of „Podnieś” changes the heights');
  const changed = await changedSince(page, befores, clip);
  assert.ok(changed >= LEAST_CHANGED, `the stroke shows on the map (${changed} px)`);
  const holds = async () => (await laneHash(page, 'elevation')) === raised;
  await undoRedo(page, 'the stroke', holds, { befores, clip, changed });
}

/** A node with the screen point over it. */
type Spot = Node & { x: number; y: number };

/** What the mouse line says over a node the kind in hand can take, and over one it refuses. */
async function placeWords(language: Locale): Promise<{ places: string; refused: string }> {
  const { mouse } = (await loadEditorMessages(language)).objects;
  return {
    places: formatMessage(mouse.places, { kind: '' }),
    refused: formatMessage(mouse.refused, { reason: '' }),
  };
}

/** The free node in view the kind in hand can take with the fewest objects around it, so the least
 *  stands in front of its picture, with the screen point over it; null when the view has none. */
async function freeSpot(page: Page, language: Locale): Promise<Spot | null> {
  const view = await viewBox(page);
  const words = await placeWords(language);
  let best: { spot: Spot; crowd: number } | null = null;
  for (let row = 0; row < SCAN.rows; row++) {
    for (let column = 0; column < SCAN.columns; column++) {
      const point = {
        x: view.x + view.width * (SCAN.left + ((SCAN.right - SCAN.left) * column) / (SCAN.columns - 1)),
        y: view.y + view.height * (SCAN.top + ((SCAN.bottom - SCAN.top) * row) / (SCAN.rows - 1)),
      };
      const node = await nodeAt(page, point);
      if (node === null || (await page.evaluate(objectOn, node)) !== null) continue;
      const line = (await page.locator('.editor-mouse').textContent()) ?? '';
      if (!line.includes(words.places) || line.includes(words.refused)) continue;
      const crowd = await page.evaluate(objectsAround, { ...node, ...AROUND_NODES });
      if (best === null || crowd < best.crowd) best = { spot: { ...point, ...node }, crowd };
      if (crowd === 0) return best.spot;
    }
  }
  return best?.spot ?? null;
}

/** A free node the kind in hand can take (`freeSpot`): in the view as it stands, else in the view a
 *  click on the minimap moves to; null when no place of `MINIMAP_SHARES` shows one. */
async function freeSpotOnMap(page: Page, language: Locale): Promise<Spot | null> {
  const inView = await freeSpot(page, language);
  if (inView !== null) return inView;
  const minimap = await page.locator('.editor-minimap__map').boundingBox();
  assert.ok(minimap !== null, 'the minimap shows');
  for (const down of MINIMAP_SHARES) {
    for (const across of MINIMAP_SHARES) {
      await page.mouse.click(minimap.x + minimap.width * across, minimap.y + minimap.height * down);
      await frames(page);
      const spot = await freeSpot(page, language);
      if (spot !== null) return spot;
    }
  }
  return null;
}

/** „Postaw” puts a beech on a free node of the map, which shows, undoes and redoes. The mouse line is
 *  read in `language`. */
export async function placeTree(page: Page, language: Locale): Promise<void> {
  await openStage(page, STAGE_TABS.objects);
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  await page.locator(PICKER).getByRole('option').filter({ hasText: TREE }).first().click();
  const spot = await freeSpotOnMap(page, language);
  assert.ok(spot !== null, 'a free node of the map takes a tree');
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
  const holds = async () => (await page.evaluate(objectOn, spot)) === name;
  await undoRedo(page, 'the tree', holds, { befores, clip, changed });
}

/** The view, built anew once the open map changes shape, draws again: after a resize and its undo,
 *  and on a new sub-map and the main map its undo shows again. */
export async function rebuildViews(page: Page): Promise<void> {
  const rebuilt = async (what: string): Promise<void> => {
    await opens(page, editorOpen);
    await page.evaluate(() => window.__opennorthlandEditor?.idle());
    await assertDraws(page, what, await viewBox(page));
  };
  const before = await page.evaluate(mapSize);
  const grown = { width: before.width + GROWN_CELLS, height: before.height + GROWN_CELLS };
  await page.locator('.editor-status__size').click();
  const fields = page.locator('dialog .editor-resize__number');
  await fields.nth(0).fill(String(grown.width));
  await fields.nth(1).fill(String(grown.height));
  await page.locator('dialog .editor-resize__anchor[data-anchor="nw"]').click();
  await page.locator('dialog .on-button--primary').click();
  await page.waitForFunction((want) => {
    const terrain = window.__opennorthlandEditor?.model.main.terrain;
    return terrain?.width === want.width && terrain.height === want.height;
  }, grown);
  await rebuilt('the view of the grown map');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(
    (want) => window.__opennorthlandEditor?.model.main.terrain.width === want,
    before.width,
  );
  await rebuilt('the view of the resize undone');
  assert.deepEqual(await page.evaluate(mapSize), before, 'the undo gives the map its size back');

  const subMapsBefore = await page.evaluate(subMapIds);
  await openStage(page, STAGE_TABS.rules);
  await page
    .locator('.editor-rules')
    .getByRole('tab', { name: /^Mapy podrzędne/ })
    .click();
  await page.locator('.editor-submaps__add').click();
  await page.locator('dialog[open] .editor-first__nameinput').waitFor();
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    (taken) => {
      const subMap = new URL(location.href).searchParams.get('submap');
      return subMap !== null && !taken.includes(subMap);
    },
    subMapsBefore,
    { timeout: OPEN_TIMEOUT_MS },
  );
  // The view is compared on Teren, where the journey drew it.
  await openStage(page, STAGE_TABS.terrain);
  await rebuilt('the view of a new sub-map');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => new URL(location.href).searchParams.get('submap') === null, null, {
    timeout: OPEN_TIMEOUT_MS,
  });
  await openStage(page, STAGE_TABS.terrain);
  await rebuilt('the main map once the sub-map is undone');
  assert.deepEqual(await page.evaluate(subMapIds), subMapsBefore, 'the undo takes the sub-map off');
}

/** A stroke of ground over the middle of the view, trying grounds until one changes the map. */
export async function paintGround(page: Page): Promise<void> {
  await openStage(page, STAGE_TABS.terrain);
  const before = await laneHash(page, 'materials');
  await page.keyboard.press('b');
  for (const place of GROUND_TRIES) {
    await page.locator('.editor-palette__groups .editor-swatch').nth(place).click();
    await strokeMiddle(page);
    if ((await laneHash(page, 'materials')) !== before) break;
  }
  assert.notEqual(await laneHash(page, 'materials'), before, 'the stroke changes the ground');
}

/** „Nowa mapa” from „Moje mapy” over the copy's unsaved changes asks first, and „Zostań w edytorze”
 *  keeps the map as it was. */
export async function leavingAsks(page: Page): Promise<void> {
  const before = { state: await page.evaluate(shown), digest: await page.evaluate(mapDigest) };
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
  assert.equal((await page.evaluate(shown)).mapId, before.state.mapId, 'the editor stays on the map');
  assert.deepEqual(await page.evaluate(mapDigest), before.digest, 'the map keeps its unsaved changes');
}
