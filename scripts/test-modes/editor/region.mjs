// The „Zaznacz” part of the editor pass: a region of the Teren stage copied, pasted and moved, each
// undone, and the keyboard kept off the page body.
import { boxOf, frames } from './page.mjs';
import { DRAG_STEPS, holdsSoon, idle, keyboardStays, undoRedo } from './steps.mjs';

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
