// The Obiekty stage's animals, shoals, eraser and find in the editor pass, after every stage's steps, so
// the herd, the shoal and the view it moves leave them as they were: a herd placed as units in one
// step, which the hex line (the world the walking and building layer draws) names, „Gumka” taking the herd
// off in one step with the ground untouched and the hex line following, Space + drag moving the view with
// the eraser chosen, a shoal refused on land and placed on water, and „Znajdź na mapie” showing a
// category's first object without changing the tool.
import { CHIP, findNode, findWater } from './objects.mjs';
import { boxOf, frames, positionAt } from './page.mjs';
import { holdsSoon, idle, keyboardStays, undoRedo } from './steps.mjs';

/** „Postaw” and „Gumka” among the stage's tool tiles. */
const PLACE_TOOL = 1;
const ERASE_TOOL = 2;
const MOUSE_LINE = '.editor-mouse';
const HEX_LINE = '.editor-hexline';
/** How far and in how many moves a stroke of the eraser drags, in px. */
const STROKE_PX = { x: 24, y: 12 };
const STROKE_STEPS = 4;
/** How far the Space grab drags the view, in px. */
const SPACE_DRAG_PX = { x: 140, y: 80 };

/** The stage's words in the page's language. */
async function herdWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const all = await editor.loadEditorMessages(i18n.currentLocale());
  const words = all.objects;
  return {
    animals: words.categories.animals.label,
    fish: words.categories.fish.label,
    trees: words.categories.trees.label,
    places: i18n.formatMessage(words.mouse.places, { kind: '' }),
    refused: i18n.formatMessage(words.mouse.refused, { reason: '' }),
    fishOnLand: i18n.formatMessage(words.mouse.refused, { reason: words.refusals.fishOnWater }),
    erases: words.mouse.erases,
    moves: all.shell.mouse.moves,
    build: all.shell.hexStates.build,
  };
}

/** What the map holds now: its animal units, its shoals and a sum over its ground lanes. */
const held = () => {
  const { model, history } = window.__opennorthlandEditor;
  const { terrain, script } = model.main;
  let ground = 0;
  for (const lane of [terrain.lanes.groundA, terrain.lanes.groundB, terrain.lanes.elevation])
    for (let at = 0; at < lane.length; at++) ground = (ground * 31 + lane[at]) >>> 0;
  const step = history.nextUndo;
  return {
    animals: script.units.filter((unit) => unit.kind === 'animal').length,
    shoals: terrain.fish.length,
    ground,
    step: step === null ? null : { key: step.name.key, params: step.name.params },
  };
};

/** Whether the map holds `animals` animal units, as `want` says. */
const holdsAnimals = ({ animals, want }) =>
  (window.__opennorthlandEditor.model.main.script.units.filter((unit) => unit.kind === 'animal').length ===
    animals) ===
  want;
/** Whether the map holds `shoals` shoals, as `want` says. */
const holdsShoals = ({ shoals, want }) =>
  (window.__opennorthlandEditor.model.main.terrain.fish.length === shoals) === want;

export async function passHerds(pass) {
  const { page, fail, shot, result, stageTab } = pass;
  await stageTab('objects').click();
  await page.locator('.editor-objects').waitFor();
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const words = await page.evaluate(herdWords);
  const placesHere = (line) => line.includes(words.places) && !line.includes(words.refused);

  // A herd: N animal units in one step, with „Postaw” placing singly, which P takes up whatever way it
  // placed before.
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  await page.keyboard.press('p');
  await page.locator(CHIP, { hasText: words.animals }).click();
  // A hex where buildings may stand has nothing that keeps it, so the hex line names what stands there.
  const open = (line, hexLine) => placesHere(line) && hexLine.endsWith(words.build);
  let spot = await findNode(page, view, open);
  const minimap = await boxOf(page, '.editor-minimap__map');
  // Without such ground in view, the minimap takes the view to the map's middle.
  if (spot === null && minimap !== null) {
    await page.mouse.click(minimap.x + minimap.width / 2, minimap.y + minimap.height / 2);
    await frames(page);
    spot = await findNode(page, view, open);
  }
  let herd = null;
  if (spot === null) fail('herds: no node in view takes a herd');
  else {
    const before = await page.evaluate(held);
    await page.mouse.click(spot.x, spot.y);
    await idle(page);
    const after = await page.evaluate(held);
    const count = after.step?.params.count;
    if (after.step?.key !== 'objects.steps.herd' || typeof count !== 'number' || count < 1)
      fail('herds: a click makes no herd step');
    else if (after.animals !== before.animals + count)
      fail(`herds: a herd of ${count} placed ${after.animals - before.animals} animal units`);
    else {
      herd = { ...spot, label: String(after.step.params.kind) };
      // The hex line reads the world the walking and building layer draws: it names the animal there.
      await positionAt(page, spot.x, spot.y);
      const line = (await page.locator(HEX_LINE).textContent()) ?? '';
      if (!line.includes(herd.label))
        fail(`herds: the hex line reads „${line}” over the ${herd.label} placed there`);
      await shot('herds-herd');
      await undoRedo(pass, 'herds: a herd', 'objects', holdsAnimals, { animals: after.animals });
    }
  }

  // „Gumka” takes the herd off in one step and leaves the ground; the hex line follows. „Wszystko” takes
  // buildings and people too, whose groups and links it asks about first: the stroke takes animals alone.
  await page.locator('.editor-objects__tool').nth(ERASE_TOOL).click();
  await page.locator('.editor-objects__eraser .editor-objects__filter', { hasText: words.animals }).click();
  if (herd !== null) {
    await positionAt(page, herd.x, herd.y);
    if (!((await page.locator(MOUSE_LINE).textContent()) ?? '').includes(words.erases))
      fail('herds: the mouse line does not say the eraser erases');
    const before = await page.evaluate(held);
    await page.mouse.down();
    await page.mouse.move(herd.x + STROKE_PX.x, herd.y + STROKE_PX.y, { steps: STROKE_STEPS });
    await frames(page);
    await shot('herds-eraser-marks');
    await page.mouse.up();
    await idle(page);
    const after = await page.evaluate(held);
    if (after.step?.key !== 'objects.steps.erase') fail('herds: a stroke of the eraser makes no step');
    else if (after.animals >= before.animals) fail('herds: a stroke over the herd erased no animal');
    if (after.ground !== before.ground) fail('herds: the eraser changed the ground');
    await positionAt(page, herd.x, herd.y);
    if (((await page.locator(HEX_LINE).textContent()) ?? '').includes(herd.label))
      fail(`herds: the hex line still names the ${herd.label} the eraser took off`);
    await shot('herds-erased');
    if (after.step?.key === 'objects.steps.erase')
      await undoRedo(pass, 'herds: a stroke of the eraser', 'objects', holdsAnimals, {
        animals: after.animals,
      });
  }
  await keyboardStays(page, fail, 'herds: a stroke of the eraser');

  // Space + drag with the eraser chosen moves the view and erases nothing.
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const before = await page.evaluate(held);
  const from = await positionAt(page, centre.x, centre.y);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(centre.x + SPACE_DRAG_PX.x, centre.y + SPACE_DRAG_PX.y, { steps: STROKE_STEPS });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const to = await positionAt(page, centre.x, centre.y);
  if (typeof from !== 'string' && typeof to !== 'string' && from.hx === to.hx && from.hy === to.hy)
    fail('herds: Space + drag with the eraser does not move the view');
  if (JSON.stringify((await page.evaluate(held)).step) !== JSON.stringify(before.step))
    fail('herds: Space + drag with the eraser made a step');

  // A shoal: refused on land, placed on water. The chip takes „Postaw” up again.
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  await page.keyboard.press('p');
  await page.locator(CHIP, { hasText: words.fish }).click();
  const land = await findNode(page, view, (line) => line.includes(words.fishOnLand));
  if (land !== null) {
    const before = await page.evaluate(held);
    await page.mouse.click(land.x, land.y);
    await frames(page);
    const after = await page.evaluate(held);
    if (after.shoals !== before.shoals || JSON.stringify(after.step) !== JSON.stringify(before.step))
      fail('herds: a shoal refused on land made a step');
    await shot('herds-shoal-land');
  }
  const water = await findWater(pass, view, placesHere);
  if (water === null) result.warnings.push('herds: no water found to place a shoal on');
  else {
    const before = await page.evaluate(held);
    await page.mouse.click(water.x, water.y);
    if (!(await holdsSoon(page, holdsShoals, { shoals: before.shoals + 1, want: true })))
      fail('herds: a click on water places no shoal');
    else await undoRedo(pass, 'herds: a shoal', 'objects', holdsShoals, { shoals: before.shoals + 1 });
  }
  await keyboardStays(page, fail, 'herds: a shoal');

  // „Znajdź na mapie”: a category's first object, with „Postaw” still chosen.
  const foot = page.locator('.editor-objects__foot');
  await foot.locator('.on-res-select-btn').click();
  const trees = foot.locator('[role="option"]', { hasText: words.trees }).first();
  if ((await trees.count()) === 0) result.warnings.push('herds: the map lists no trees to find');
  else {
    await trees.click();
    await frames(page);
    const at = (await foot.locator('.editor-objects__found').textContent()) ?? '';
    if (!/^1\D+\d+/.test(at)) fail(`herds: finding trees shows „${at}”`);
    if ((await page.locator('.editor-objects__tool').nth(PLACE_TOOL).getAttribute('aria-pressed')) !== 'true')
      fail('herds: finding changed the tool');
    await shot('herds-found');
  }
  await keyboardStays(page, fail, 'herds: finding');
}
