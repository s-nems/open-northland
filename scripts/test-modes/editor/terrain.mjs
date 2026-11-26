// The Teren stage's part of the editor pass: a brush armed, a stroke of ground and one of height each
// undone and redone in the model, Space grabbing the view after a slider was touched, and the keyboard
// kept off the page body.
import { boxOf, frames, positionAt } from './page.mjs';
import { holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

/** How far a stroke drags, in screen px. */
const DRAG_PX = { x: 90, y: 30 };
const DRAG_STEPS = 6;
/** The grounds tried in turn until one changes the ground under the stroke: places in the palette. */
const GROUND_TRIES = [5, 0, 12];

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
