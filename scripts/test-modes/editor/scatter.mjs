// The brush of „Postaw” in the editor pass: the fifteen presets under „Mieszanki” of their chips, the
// brush refused for „Budynki i ludzie”, „Las” taken up with the brush, a stroke of it sowing as one step
// that undo takes back byte for byte, a stroke Esc cancels leaving no step, a click on water sowing
// nothing with the reason said, `[` narrowing the brush, and the keyboard kept off the page body.
import { CHIP, findNode, findWater, SHOWN_PICKER } from './objects.mjs';
import { boxOf, frames } from './page.mjs';
import { holdsSoon, idle, keyboardStays, undoRedo } from './steps.mjs';

const PLACE_TOOL = 1;
/** The presets „Postaw” lists among its mixes (UI.md "Catalogue"). */
const PRESETS = 15;
/** The way „Postaw” places that its switch shows pressed. */
const MODE_PRESSED = '.editor-objects__block .on-segmented [aria-pressed="true"]';
const BRUSH_MODE = '.editor-objects__block .on-segmented button:nth-child(2)';
/** How far and in how many moves a stroke drags, in px. */
const STROKE_PX = { x: 90, y: 40 };
const STROKE_STEPS = 8;
/** Presses of `[` that narrow the brush from its 7 cells to one. */
const NARROWING_PRESSES = 6;
const NARROWEST = '1';

/** The stage's words in the page's language. */
async function scatterWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const all = await editor.loadEditorMessages(i18n.currentLocale());
  const words = all.objects;
  const { scatter } = words;
  const onWater = i18n.formatMessage(scatter.grows, {
    things: scatter.presets.forest.things,
    where: scatter.where.water,
  });
  return {
    chips: ['trees', 'rocks', 'deposits', 'animals', 'fish'].map((id) => words.categories[id].label),
    owned: words.categories.owned.label,
    trees: words.categories.trees.label,
    forest: scatter.presets.forest.label,
    scatters: i18n.formatMessage(words.mouse.scatters, { preset: scatter.presets.forest.label }),
    refused: i18n.formatMessage(words.mouse.scatterRefused, { reason: '' }),
    onWater: i18n.formatMessage(words.mouse.scatterRefused, { reason: onWater }),
    nothingOnWater: i18n.formatMessage(scatter.nothing, { reason: onWater }),
    cancelled: scatter.cancelled,
    mixes: words.mixes,
    brush: words.mode.brush,
  };
}

/** A sum over the main map's object lanes and the next undo step, to compare what a step changed. */
const objectsHeld = () => {
  const { model, history } = window.__opennorthlandEditor;
  const { lanes, names } = model.main.terrain;
  let sum = names.objects.length;
  for (const lane of [lanes.objectType, lanes.objectLevel])
    for (let at = 0; at < lane.length; at++) sum = (sum * 31 + lane[at]) >>> 0;
  const step = history.nextUndo;
  return { sum, step: step === null ? null : { key: step.name.key, params: step.name.params } };
};
/** Whether the object lanes sum to `sum`, as `want` says. */
const lanesSum = ({ sum, want }) => {
  const { lanes, names } = window.__opennorthlandEditor.model.main.terrain;
  let held = names.objects.length;
  for (const lane of [lanes.objectType, lanes.objectLevel])
    for (let at = 0; at < lane.length; at++) held = (held * 31 + lane[at]) >>> 0;
  return (held === sum) === want;
};

export async function passScatter(pass) {
  const { page, fail, shot, result, stageTab } = pass;
  await stageTab('objects').click();
  await page.locator('.editor-objects').waitFor();
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const words = await page.evaluate(scatterWords);

  // The presets under „Mieszanki” of their chips; „Budynki i ludzie” refuses the brush.
  let listed = 0;
  const mixes = page
    .locator(`${SHOWN_PICKER} .editor-objects__heading`, { hasText: words.mixes })
    .locator('xpath=following-sibling::div[1]')
    .locator('.editor-objects__tile');
  for (const label of words.chips) {
    await page.locator(CHIP, { hasText: label }).click();
    listed += await mixes.count();
  }
  if (listed !== PRESETS) fail(`scatter: the chips list ${listed} presets, not ${PRESETS}`);
  await page.locator(CHIP, { hasText: words.owned }).click();
  if ((await page.locator(BRUSH_MODE).getAttribute('aria-disabled')) !== 'true')
    fail('scatter: „Budynki i ludzie” does not refuse the brush');

  // A stroke of „Las”, which a preset takes up with the brush: one step, taken back byte for byte.
  await page.locator(CHIP, { hasText: words.trees }).click();
  await page.locator(`${SHOWN_PICKER} .editor-objects__tile`, { hasText: words.forest }).first().click();
  if ((await page.locator(MODE_PRESSED).textContent()) !== words.brush)
    fail('scatter: „Las” is not placed with the brush');
  const spot = await findNode(
    page,
    view,
    (line) => line.includes(words.scatters) && !line.includes(words.refused),
  );
  if (spot === null) result.warnings.push('scatter: no node in view takes „Las”');
  else {
    const before = await page.evaluate(objectsHeld);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + STROKE_PX.x, spot.y + STROKE_PX.y, { steps: STROKE_STEPS });
    await page.mouse.up();
    await idle(page);
    const after = await page.evaluate(objectsHeld);
    if (after.step?.key !== 'objects.steps.scatter' || after.sum === before.sum)
      fail('scatter: a stroke of „Las” sowed no step');
    else {
      await shot('scatter-stroke');
      await undoRedo(pass, 'scatter: a stroke', 'objects', lanesSum, { sum: after.sum });
      await page.keyboard.press('Control+z');
      if (!(await holdsSoon(page, lanesSum, { sum: before.sum, want: true })))
        fail('scatter: undo does not give back the object lanes byte for byte');
      await page.keyboard.press('Control+Shift+z');
    }
    await keyboardStays(page, fail, 'scatter: a stroke');

    // A stroke Esc cancels: no step.
    const held = await page.evaluate(objectsHeld);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + STROKE_PX.x, spot.y, { steps: STROKE_STEPS });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await frames(page);
    const cancelled = await page.evaluate(objectsHeld);
    if (cancelled.sum !== held.sum || JSON.stringify(cancelled.step) !== JSON.stringify(held.step))
      fail('scatter: a stroke Esc cancelled left a change');
    if (!(await page.locator('.editor-toast', { hasText: words.cancelled }).count()))
      fail('scatter: a cancelled stroke says nothing');
    await keyboardStays(page, fail, 'scatter: a cancelled stroke');
  }

  // `[` narrows the brush to one cell; a click on water sows nothing and says why.
  for (let press = 0; press < NARROWING_PRESSES; press++) await page.keyboard.press('[');
  const size = await page.locator('.editor-objects__scatter .editor-slider output').first().textContent();
  if (size !== NARROWEST) fail(`scatter: [ narrowed the brush to ${size}, not ${NARROWEST}`);
  const water = await findWater(pass, view, (line) => line.includes(words.onWater));
  if (water === null) result.warnings.push('scatter: no water found to refuse „Las” on');
  else {
    const held = await page.evaluate(objectsHeld);
    await page.mouse.click(water.x, water.y);
    await frames(page);
    if (JSON.stringify((await page.evaluate(objectsHeld)).step) !== JSON.stringify(held.step))
      fail('scatter: a click on water made a step');
    if (!(await page.locator('.editor-toast', { hasText: words.nothingOnWater }).count()))
      fail('scatter: a click on water does not say why nothing was sown');
    await shot('scatter-water');
  }
  for (let press = 0; press < NARROWING_PRESSES; press++) await page.keyboard.press(']');
  await keyboardStays(page, fail, 'scatter: a click on water');
}
