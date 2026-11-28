// The pointer, single placing and the editor's menu in the editor pass: a tree of a family placed singly
// on the very node the pointer rests on, its next variant first taken with R, as one undo step; Esc
// putting the armed tool down for the pointer, then clearing the selection, then opening the menu, the
// right button putting a tool down; the gear opening the menu, whose settings change the interface scale
// at once. The map and the settings are left as they were found.
import { findNode, MOUSE_LINE, objectOn, SHOWN_PICKER } from './objects.mjs';
import { boxOf, frames } from './page.mjs';
import { holdsSoon, keyboardStays } from './steps.mjs';

const POINTER_TOOL = 0;
const PLACE_TOOL = 1;
const ERASE_TOOL = 2;
const TOOL = '.editor-objects__tool';
const MODE_PRESSED = '.editor-objects__block .on-segmented [aria-pressed="true"]';
const CHOSEN_TILE = `${SHOWN_PICKER} .editor-objects__tile[aria-selected="true"]`;
const ARMED = '.editor-mouse__armed';
const MENU_OPEN = '.on-system-backdrop:not([hidden]) .on-system-menu:not([hidden])';
const SETTINGS_OPEN = '.on-system-backdrop:not([hidden]) .on-system-settings:not([hidden])';
/** What search finds a tree of a family of several pictures by: its graphic's name, which no language
 *  translates. */
const FAMILY_SEARCH = 'beech 01';
/** The interface scale the setting is moved to, a step off any the pass starts with. */
const SCALE_STEP = 0.25;

/** The words the part reads in the page's language. */
async function toolWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const words = await editor.loadEditorMessages(i18n.currentLocale());
  const { objects } = words;
  return {
    places: i18n.formatMessage(objects.mouse.places, { kind: '' }),
    refused: i18n.formatMessage(objects.mouse.refused, { reason: '' }),
    single: objects.mode.single,
    place: objects.tools.place,
  };
}

/** The interface scale of the editor's plane. */
const hudScale = () =>
  Number(
    getComputedStyle(document.querySelector('.on-hud.editor') ?? document.body).getPropertyValue(
      '--hud-scale',
    ),
  );
const stepIs = (step) => window.__opennorthlandEditor.history.nextUndo === window[step];
const keepStep = (name) => {
  window[name] = window.__opennorthlandEditor.history.nextUndo;
};

/** A kind of a family placed singly, its next variant first: on the node the pointer rests on, one step. */
export async function passPlacing(pass) {
  const { page, fail, shot, result } = pass;
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const words = await page.evaluate(toolWords);
  await page.locator(TOOL).nth(PLACE_TOOL).click();
  const search = page.locator(`${SHOWN_PICKER} .editor-objects__search input`);
  await search.fill(FAMILY_SEARCH);
  await search.press('Enter');
  await search.fill('');
  // The keyboard leaves the search for the tile, where R is no letter typed.
  await page.locator(CHOSEN_TILE).focus();
  if ((await page.locator(MODE_PRESSED).textContent()) !== words.single)
    fail('placing: a single kind is not placed singly');
  const spot = await findNode(
    page,
    view,
    (line) => line.includes(words.places) && !line.includes(words.refused),
  );
  if (spot === null) {
    result.warnings.push('placing: no free node in view takes the tree');
    return;
  }
  // R shows the next picture of the family: the catalogue and the mouse line follow.
  const first = (await page.locator(`${CHOSEN_TILE} .editor-objects__label`).textContent()) ?? '';
  await page.mouse.move(spot.x, spot.y);
  await page.keyboard.press('r');
  await frames(page);
  const variant = (await page.locator(`${CHOSEN_TILE} .editor-objects__label`).textContent()) ?? '';
  const tip = (await page.locator(CHOSEN_TILE).getAttribute('data-tip')) ?? '';
  if (variant === first) fail('placing: R does not step to the next variant');
  if (!((await page.locator(MOUSE_LINE).textContent()) ?? '').includes(variant))
    fail('placing: the mouse line does not name the variant R chose');
  await page.evaluate(keepStep, 'placingStep');
  await page.mouse.click(spot.x, spot.y);
  if (
    !(await holdsSoon(
      page,
      ({ hx, hy }) => {
        const { terrain } = window.__opennorthlandEditor.model.main;
        return terrain.names.objects[terrain.lanes.objectType[hy * terrain.width * 2 + hx]] !== undefined;
      },
      spot,
    ))
  )
    fail('placing: a click places nothing on the node the pointer rests on');
  const placed = await page.evaluate(objectOn, spot);
  if (placed === null || !tip.includes(placed.name))
    fail(`placing: the click placed ${placed?.name ?? 'nothing'}, not the variant shown (${tip})`);
  await shot('placing-variant');
  // One click, one step, which undo takes back.
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, stepIs, 'placingStep'))) fail('placing: one click left more than one step');
  if ((await page.evaluate(objectOn, spot)) !== null) fail('placing: undo leaves the placed tree');
  await keyboardStays(page, fail, 'placing');
}

/** Esc and the right button: the armed tool goes down for the pointer, then the selection, then the
 *  menu opens; Esc in the menu closes it. */
export async function passLadder(pass) {
  const { page, fail, shot } = pass;
  const view = await boxOf(page, '.editor-view');
  if (view === null) return;
  const pointerPressed = async () =>
    (await page.locator(TOOL).nth(POINTER_TOOL).getAttribute('aria-pressed')) === 'true';
  // „Postaw” armed: the status bar names it, Esc puts it down.
  await page.locator(TOOL).nth(PLACE_TOOL).click();
  const words = await page.evaluate(toolWords);
  if (!((await page.locator(ARMED).textContent()) ?? '').includes(words.place))
    fail('ladder: the status bar does not name „Postaw” armed');
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.keyboard.press('Escape');
  if (!(await pointerPressed()) || (await page.locator(MENU_OPEN).count()) > 0)
    fail('ladder: Esc does not put „Postaw” down for the pointer alone');
  if (await page.locator(ARMED).isVisible()) fail('ladder: the status bar names a tool for the pointer');
  // The right button puts „Gumka” down and erases nothing.
  await page.locator(TOOL).nth(ERASE_TOOL).click();
  await page.evaluate(keepStep, 'ladderStep');
  await page.mouse.click(view.x + view.width / 2, view.y + view.height / 2, { button: 'right' });
  await frames(page);
  if (!(await pointerPressed())) fail('ladder: the right button does not put „Gumka” down');
  if (!(await page.evaluate(stepIs, 'ladderStep'))) fail('ladder: the right button made a step');
  // With the pointer and nothing selected, Esc opens the menu and Esc closes it.
  await page.keyboard.press('Escape');
  if (!(await holdsSoon(page, (open) => document.querySelector(open) !== null, MENU_OPEN)))
    fail('ladder: Esc with nothing to undo does not open the menu');
  await shot('ladder-menu');
  await page.keyboard.press('Escape');
  if ((await page.locator(MENU_OPEN).count()) > 0) fail('ladder: Esc does not close the menu');
  await keyboardStays(page, fail, 'ladder');
  // Teren: a brush armed by its letter goes down for the pointer.
  await pass.stageTab('terrain').click();
  await page.keyboard.press('b');
  await page.keyboard.press('Escape');
  if ((await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-tool')) !== 'pointer')
    fail('ladder: Esc does not put „Podłoże” down for the pointer');
  await pass.stageTab('objects').click();
}

/** The gear opens the menu; its settings change the interface scale at once, which is set back. */
export async function passMenu(pass) {
  const { page, fail, shot } = pass;
  await page.locator('.editor-top__menu').click();
  if (!(await holdsSoon(page, (open) => document.querySelector(open) !== null, MENU_OPEN))) {
    fail('menu: the gear does not open the menu');
    return;
  }
  await page.locator(`${MENU_OPEN} .on-system-menu__action`).nth(1).click();
  if (!(await holdsSoon(page, (open) => document.querySelector(open) !== null, SETTINGS_OPEN))) {
    fail('menu: „Ustawienia” does not open the settings');
    return;
  }
  const slider = page.locator(`${SETTINGS_OPEN} [data-settings-focus="ui-scale"]`);
  const before = await page.evaluate(hudScale);
  const factor = Number(await slider.inputValue());
  const set = (value) =>
    slider.evaluate((input, next) => {
      input.value = String(next);
      input.dispatchEvent(new Event('change'));
    }, value);
  await set(
    factor + (factor + SCALE_STEP <= Number(await slider.getAttribute('max')) ? SCALE_STEP : -SCALE_STEP),
  );
  if (
    !(await holdsSoon(
      page,
      ([read, was]) =>
        Number(getComputedStyle(document.querySelector('.on-hud.editor')).getPropertyValue('--hud-scale')) !==
        was,
      [null, before],
    ))
  )
    fail('menu: a new interface scale does not reach the editor at once');
  await shot('menu-settings');
  await set(factor);
  if (
    !(await holdsSoon(
      page,
      (was) =>
        Number(getComputedStyle(document.querySelector('.on-hud.editor')).getPropertyValue('--hud-scale')) ===
        was,
      before,
    ))
  )
    fail('menu: the interface scale did not come back');
  // Esc steps back to the menu, then closes it, and the keyboard returns to the gear.
  await page.keyboard.press('Escape');
  if ((await page.locator(MENU_OPEN).count()) === 0)
    fail('menu: Esc in the settings does not step back to the menu');
  await page.keyboard.press('Escape');
  await frames(page);
  if ((await page.locator('.on-system-backdrop:not([hidden])').count()) > 0)
    fail('menu: Esc does not close the menu');
  if (!(await page.evaluate(() => document.activeElement?.classList.contains('editor-top__menu') === true)))
    fail('menu: the keyboard does not return to the gear');
}
