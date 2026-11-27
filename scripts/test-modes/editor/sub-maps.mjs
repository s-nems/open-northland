// The sub-maps' part of the editor pass. On a map with sub-maps: the top bar's switch shows the first
// one, a rule added there is undone from the main map, which shows the sub-map again and says so, and
// the switch leads back. On a map without one: „Dodaj mapę podrzędną” adds one and shows it, its undo
// shows the main map, which names the step undone, the redo lists it again, its row takes a
// description, and „Usuń” deletes it while it shows after its question, which leaves the map as it was
// and offers „Cofnij” on the main map.
import { holdsSoon, keyboardStays } from './steps.mjs';

/** The place of the Reguły stage's „Dodatki” tab. */
const ADDONS_TAB = 4;
/** A view built anew on another scope opens in seconds; a loaded machine takes far longer. */
const REBUILT_TIMEOUT_MS = 180_000;
/** What the pass writes as a new sub-map's description. */
const DESCRIPTION = 'Ciemna grota pod górą.';

/** The view stands again after a switch, its debug handle idle: the boot card has gone. */
async function rebuilt(page) {
  await page.waitForFunction(
    () =>
      document.querySelector('.boot-card') === null &&
      document.querySelector('.editor-status') !== null &&
      window.__opennorthlandEditor !== undefined,
    null,
    { timeout: REBUILT_TIMEOUT_MS },
  );
  await page.evaluate(() => window.__opennorthlandEditor.idle());
}

/** The view of `subMap`, null for the main map, has replaced the one before: the address names it once
 *  the old view is gone, which happens a task after the step that asked, then the new one stands. */
async function shows(page, subMap) {
  await page.waitForFunction((id) => new URL(location.href).searchParams.get('submap') === id, subMap, {
    timeout: REBUILT_TIMEOUT_MS,
  });
  await rebuilt(page);
}

/** What the map holds of its sub-maps: their ids and each one's size and rule count. */
const subMapFacts = () => {
  const { model } = window.__opennorthlandEditor;
  return model.meta.subMaps.map(({ id }) => {
    const scope = model.subMaps.get(id);
    return {
      id,
      cells: scope === undefined ? null : `${scope.terrain.width} x ${scope.terrain.height}`,
      rules: scope?.script.folders.reduce((count, folder) => count + folder.rules.length, 0) ?? 0,
    };
  });
};

/** Picks entry `at` of the switch's menu, 0 the main map, which shows `subMap`. */
async function switchTo(page, at, subMap) {
  await page.locator('.editor-scope').click();
  await page.locator('.editor-scope__item').nth(at).click();
  await shows(page, subMap);
}

async function openAddons(page, stageTab) {
  await stageTab('rules').click();
  await page.locator('.editor-rules .editor-tabs .on-tab').nth(ADDONS_TAB).click();
}

export async function passSubMaps(pass) {
  const { page } = pass;
  const before = await page.evaluate(subMapFacts);
  if (before.length > 0) await passSwitch(pass, before[0]);
  else await passAdding(pass);
}

/** A map with sub-maps: the switch, a step undone from the other scope, and the way back. */
async function passSwitch({ page, fail, shot, stageTab }, first) {
  if (!(await page.locator('.editor-scope').isVisible()))
    fail('sub-maps: the map has sub-maps and no switch');
  await switchTo(page, 1, first.id);
  const size = (await page.locator('.editor-status__item').first().textContent()) ?? '';
  if (!size.includes(first.cells))
    fail(`sub-maps: the size line reads „${size}”, not the sub-map's ${first.cells}`);
  await shot('sub-map');
  await stageTab('rules').click();
  await page.getByRole('button', { name: 'Dodaj regułę' }).click();
  const added = await page.evaluate(subMapFacts);
  if (added[0]?.rules !== first.rules + 1) fail('sub-maps: „Dodaj regułę” added no rule to the sub-map');
  await switchTo(page, 0, null);
  // The undo of the sub-map's step shows that sub-map again and says so.
  await page.keyboard.press('Control+z');
  await shows(page, first.id);
  const toast = (await page.locator('.editor-toast').allTextContents()).join(' ');
  if (!toast.includes('mapa podrzędna')) fail(`sub-maps: the undo shows no word of the sub-map: „${toast}”`);
  const undone = await page.evaluate(subMapFacts);
  if (undone[0]?.rules !== first.rules) fail('sub-maps: the undo left the rule in the sub-map');
  await keyboardStays(page, fail, 'sub-maps: undone in the sub-map');
  await shot('sub-map-undone');
  await switchTo(page, 0, null);
}

/** A map without sub-maps: add one, undo it from inside it, redo it, delete it. */
async function passAdding({ page, fail, shot, stageTab }) {
  await openAddons(page, stageTab);
  await page.locator('.editor-submaps__add').click();
  await page.waitForSelector('dialog[open] .editor-first__nameinput');
  await shot('sub-map-add');
  await page.keyboard.press('Enter');
  await shows(page, 's1');
  const added = await page.evaluate(subMapFacts);
  if (added.length !== 1) fail(`sub-maps: „Dodaj mapę podrzędną” left ${added.length} sub-maps`);
  if (!(await page.locator('.editor-scope').isVisible())) fail('sub-maps: the new sub-map shows no switch');
  await keyboardStays(page, fail, 'sub-maps: added');
  await shot('sub-map-added');
  // Its undo takes the sub-map shown off: the main map shows and names the step undone.
  await page.keyboard.press('Control+z');
  await shows(page, null);
  const toast = (await page.locator('.editor-toast').allTextContents()).join(' ');
  if (!toast.includes('Cofnięto: nowa mapa podrzędna'))
    fail(`sub-maps: the main map does not name the step undone: „${toast}”`);
  if (await page.locator('.editor-scope').isVisible()) fail('sub-maps: the switch stays without a sub-map');
  await page.keyboard.press('Control+Shift+z');
  if (!(await holdsSoon(page, () => window.__opennorthlandEditor.model.subMaps.size === 1)))
    fail('sub-maps: the redo does not list the sub-map again');
  await openAddons(page, stageTab);
  const description = page.locator('.editor-submaps__description').first();
  await description.fill(DESCRIPTION);
  await description.press('Tab');
  const described = (want) => {
    const { meta } = window.__opennorthlandEditor.model;
    return meta.subMaps[0]?.description?.[meta.language] === want;
  };
  if (!(await holdsSoon(page, described, DESCRIPTION)))
    fail('sub-maps: the description field wrote no description in the map language');
  await keyboardStays(page, fail, 'sub-maps: described');
  // Deleted while it shows, the main map shows and says so with „Cofnij”.
  await switchTo(page, 1, 's1');
  await openAddons(page, stageTab);
  await page.locator('.editor-submaps__remove').first().click();
  const asked = (await page.locator('dialog[open]').textContent()) ?? '';
  if (!asked.includes('Zniknie jej teren')) fail(`sub-maps: the question names no terrain: „${asked}”`);
  await page.locator('dialog[open] .on-button--primary').click();
  await shows(page, null);
  if ((await page.evaluate(() => window.__opennorthlandEditor.model.subMaps.size)) !== 0)
    fail('sub-maps: „Usuń mapę podrzędną” leaves the sub-map');
  const said = page.locator('.editor-toast').filter({ hasText: 'Usunięto mapę podrzędną' });
  if ((await said.getByRole('button', { name: 'Cofnij' }).count()) === 0)
    fail('sub-maps: the main map says no „Cofnij” for the sub-map deleted while it showed');
  await keyboardStays(page, fail, 'sub-maps: deleted');
  await shot('sub-map-deleted');
}
