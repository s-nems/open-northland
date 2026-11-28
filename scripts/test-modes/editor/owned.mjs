// The Obiekty stage's buildings and people in the editor pass: with „Postaw” on „Budynki i ludzie” a
// house and a woman placed for the map's first player, each undone and redone; „Zaznacz” selects the
// house, gives it to the next player, moves it by its position and drags it, never drawn on both
// nodes; „Gumka” on „Budynki i ludzie” takes the woman off; then every step of the part is undone, so the
// stages after it find the map as it was.
import { CHIP, findNode, SHOWN_PICKER } from './objects.mjs';
import { boxOf, frames, pointOfNode } from './page.mjs';
import { DRAG_STEPS, holdsSoon, idle, keyboardStays, undoRedo } from './steps.mjs';

const POINTER_TOOL = 0;
const PLACE_TOOL = 1;
const ERASE_TOOL = 2;
/** What search finds the house and the woman by: their content slugs, which no language names. */
const HOUSE_SEARCH = 'home level 00';
const WOMAN_SEARCH = 'woman';
/** Nodes east the house is moved by its position field, then away by a drag of „Zaznacz”. */
const MOVE_NODES = 4;
const DRAG_NODES = 4;
/** The ways a drag of the house is tried in, as node steps: west, east, down and up the view. */
const DRAG_WAYS = [
  [-1, 0],
  [1, 0],
  [0, 1],
  [0, -1],
];
/** Undo steps the part takes back at most. */
const MOST_STEPS = 20;

/** The stage's words in the page's language. */
async function stageWords() {
  const i18n = await import('/src/i18n/index.ts');
  const editor = await import('/src/i18n/editor/index.ts');
  const words = (await editor.loadEditorMessages(i18n.currentLocale())).objects;
  return {
    places: i18n.formatMessage(words.mouse.places, { kind: '' }),
    refused: i18n.formatMessage(words.mouse.refused, { reason: '' }),
    owned: words.categories.owned.label,
    noPlayers: words.options.noPlayersUnit,
  };
}

/** The last unit of the map, or null. */
const lastUnit = () => window.__opennorthlandEditor.model.main.script.units.at(-1) ?? null;

/** Whether the map holds unit `id` as `fields` say, as `want` says. */
const unitHeld = ({ id, fields, want }) => {
  const unit = window.__opennorthlandEditor.model.main.script.units.find((each) => each.id === id);
  const held = unit !== undefined && Object.entries(fields).every(([key, value]) => unit[key] === value);
  return held === want;
};

/** How the view draws the units of two nodes, `from` and `to`, sampled each frame until
 *  {@link stopWatching}. */
const watchNodes = ({ from, to }) => {
  const debug = window.__opennorthlandEditor;
  const watch = { frames: [], on: true };
  const sample = () => {
    if (!watch.on) return;
    watch.frames.push([debug.unitsAt(from.hx, from.hy), debug.unitsAt(to.hx, to.hy)]);
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  window.__editorPassWatch = watch;
};

/** The frames {@link watchNodes} sampled. */
const stopWatching = () => {
  const watch = window.__editorPassWatch;
  watch.on = false;
  return watch.frames;
};

/** Where unit `id` stands now. */
const standing = (id) => {
  const unit = window.__opennorthlandEditor.model.main.script.units.find((each) => each.id === id);
  return unit === undefined ? null : { hx: unit.hx, hy: unit.hy };
};

/** Drag the selected house `id` by „Zaznacz” {@link DRAG_NODES} nodes, the first way of
 *  {@link DRAG_WAYS} whose node is in view and takes it: until the world is rebuilt every frame draws it
 *  on one of the two nodes only, and then on the new one. A house no way takes is noted, not failed. */
async function dragHouse({ page, fail, result }, view, id) {
  for (const [dx, dy] of DRAG_WAYS) {
    const from = await page.evaluate(standing, id);
    if (from === null) return;
    const to = { hx: from.hx + dx * DRAG_NODES, hy: from.hy + dy * DRAG_NODES };
    const [start, end] = [await pointOfNode(page, view, from), await pointOfNode(page, view, to)];
    if (start === null || end === null) continue;
    await page.evaluate(watchNodes, { from, to });
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: DRAG_STEPS });
    await page.mouse.up();
    const dragged = await holdsSoon(page, unitHeld, { id, fields: to, want: true });
    if (dragged) await idle(page);
    const watched = await page.evaluate(stopWatching);
    if (!dragged) continue;
    const twice = watched.filter(
      ([there, here]) => there.entities + there.held + here.entities + here.held > 1,
    );
    if (twice.length > 0) fail(`owned: the dragged house was drawn on both nodes in ${twice.length} frames`);
    const [, last] = watched.at(-1) ?? [];
    if (last?.entities !== 1) fail('owned: the dragged house is not drawn on its new node');
    await keyboardStays(page, fail, 'owned: the drag');
    return;
  }
  result.warnings.push('owned: no drag of the house landed on a node in view that takes it');
}

/** Choose the kind search finds first for `query` in the catalogue of „Postaw”. */
async function chooseFound(page, query) {
  const search = page.locator(`${SHOWN_PICKER} .editor-objects__search input`);
  await search.fill(query);
  await search.press('Enter');
  await search.fill('');
}

/** Place the chosen kind on the first node in view the mouse line says it takes, the view taken to the
 *  map's middle by the minimap where none in view does; the unit, or null. */
async function placeChosen({ page, fail }, view, words, what) {
  const before = await page.evaluate(lastUnit);
  const takes = (line) => line.includes(words.places) && !line.includes(words.refused);
  let spot = await findNode(page, view, takes);
  const minimap = await boxOf(page, '.editor-minimap__map');
  if (spot === null && minimap !== null) {
    await page.mouse.click(minimap.x + minimap.width / 2, minimap.y + minimap.height / 2);
    await frames(page);
    spot = await findNode(page, view, takes);
  }
  if (spot === null) {
    fail(`owned: no node in view takes ${what}`);
    return null;
  }
  await page.mouse.click(spot.x, spot.y);
  const placed = await holdsSoon(
    page,
    (id) => window.__opennorthlandEditor.model.main.script.units.at(-1)?.id !== id,
    before?.id ?? null,
  );
  if (!placed) {
    fail(`owned: a click places no ${what}`);
    return null;
  }
  return { ...spot, unit: await page.evaluate(lastUnit) };
}

export async function passOwned(pass) {
  const { page, fail, shot, stageTab, facts } = pass;
  await stageTab('objects').click();
  await page.locator('.editor-objects').waitFor();
  await page.evaluate(() => {
    window.__editorPassOwnedStart = window.__opennorthlandEditor.history.nextUndo;
  });
  await page.locator('.editor-objects__tool').nth(PLACE_TOOL).click();
  const words = await page.evaluate(stageWords);
  await page.locator(CHIP, { hasText: words.owned }).click();
  const view = await boxOf(page, '.editor-view');
  if (view === null) {
    fail('owned: the map view does not show');
    return;
  }
  const owners = page.locator('.editor-objects__options .editor-objects__owner');
  if (facts.seats === 0) {
    if ((await page.locator('.editor-objects__options', { hasText: words.noPlayers }).count()) === 0)
      fail('owned: with no players the options do not lead to the Players stage');
    return;
  }
  if ((await owners.count()) !== facts.seats) fail('owned: the owner chips are not the map’s players');
  const seat = Number(await owners.first().textContent());

  // A house of the first player, one undo step.
  await chooseFound(page, HOUSE_SEARCH);
  const house = await placeChosen(pass, view, words, 'a house');
  await shot('owned-house');
  if (house !== null) {
    if (house.unit.kind !== 'building' || house.unit.seat !== seat)
      fail(`owned: the house is ${JSON.stringify(house.unit)}, not a building of player ${seat}`);
    await undoRedo(pass, 'owned: a house', 'objects', unitHeld, { id: house.unit.id, fields: { seat } });
  }
  // A woman beside it.
  await chooseFound(page, WOMAN_SEARCH);
  const woman = await placeChosen(pass, view, words, 'a woman');
  if (woman !== null && (woman.unit.kind !== 'person' || woman.unit.seat !== seat))
    fail(`owned: the woman is ${JSON.stringify(woman.unit)}, not a person of player ${seat}`);
  await keyboardStays(page, fail, 'owned: placing');

  // „Zaznacz”: the house's properties; another owner and a move, each one undo step.
  if (house !== null) {
    await page.locator('.editor-objects__tool').nth(POINTER_TOOL).click();
    // The view may have moved since the house was placed.
    const at = (await pointOfNode(page, view, house.unit)) ?? house;
    await page.mouse.click(at.x, at.y);
    await frames(page);
    const props = page.locator('.editor-objects__props:visible');
    if ((await props.count()) === 0) fail('owned: the pointer shows no properties of the house');
    else {
      await shot('owned-properties');
      const chips = props.locator('.editor-objects__owner');
      if ((await chips.count()) > 1) {
        const next = Number(await chips.nth(1).textContent());
        await chips.nth(1).click();
        if (!(await holdsSoon(page, unitHeld, { id: house.unit.id, fields: { seat: next }, want: true })))
          fail('owned: the house did not take its new owner');
        else
          await undoRedo(pass, 'owned: the house’s owner', 'objects', unitHeld, {
            id: house.unit.id,
            fields: { seat: next },
          });
      }
      const x = props.locator('input[data-key="unit.x"]');
      const hx = house.unit.hx + MOVE_NODES;
      await x.fill(String(hx));
      await x.press('Enter');
      const moved = await holdsSoon(page, unitHeld, { id: house.unit.id, fields: { hx }, want: true });
      const said = (await props.locator('[role="status"]:visible').allTextContents()).join(' ');
      if (!moved && said.trim() === '') fail('owned: a typed position neither moved the house nor said why');
      await dragHouse(pass, view, house.unit.id);
      await keyboardStays(page, fail, 'owned: the house’s properties');
    }
  }

  // „Gumka” on „Budynki i ludzie” takes the woman off, as one step.
  if (woman !== null) {
    await page.locator('.editor-objects__tool').nth(ERASE_TOOL).click();
    await page.locator('.editor-objects__eraser .editor-objects__filter', { hasText: words.owned }).click();
    const at = (await pointOfNode(page, view, woman.unit)) ?? woman;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 2, at.y + 1);
    await page.mouse.up();
    // A house the woman's brush also covered asks first; the pass takes both.
    const all = page.locator('dialog[open] .on-button--primary').first();
    if ((await page.locator('dialog[open]').count()) > 0 && (await all.count()) > 0) await all.click();
    if (!(await holdsSoon(page, unitHeld, { id: woman.unit.id, fields: {}, want: false })))
      fail('owned: „Gumka” on „Budynki i ludzie” left the woman');
    await keyboardStays(page, fail, 'owned: the eraser');
    await shot('owned-erased');
  }

  // Every step of this part undone.
  for (let step = 0; step < MOST_STEPS; step++) {
    const back = await page.evaluate(
      () => window.__opennorthlandEditor.history.nextUndo === window.__editorPassOwnedStart,
    );
    if (back) break;
    await page.keyboard.press('Control+z');
    await frames(page);
  }
  if (house !== null && !(await holdsSoon(page, unitHeld, { id: house.unit.id, fields: {}, want: false })))
    fail('owned: undoing the part leaves the house');
}
