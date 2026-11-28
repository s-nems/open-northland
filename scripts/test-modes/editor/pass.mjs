// One map's pass through the editor: open it, read the help and every landed stage with the map's own
// content, make a change in each as an author would, undo and redo it, find a rule's marks on the map,
// follow the Check stage's rows of a draft to their fixes, show a sub-map and add one, save the copy
// the pass worked on into the library and play it, and press „Zagraj” on a draft.
import { resolve } from 'node:path';
import { seedHarnessSettings } from '../../browser/harness-settings.mjs';
import { passCheck } from './check.mjs';
import { passHelp } from './help.mjs';
import { passHerds } from './herds.mjs';
import { passObjects } from './objects.mjs';
import { passOwned } from './owned.mjs';
import { boxOf, positionAt } from './page.mjs';
import { passPlay } from './play.mjs';
import { passPlayers } from './players.mjs';
import { passRegion } from './region.mjs';
import { passRules, ruleNamed } from './rules.mjs';
import { passSave } from './save.mjs';
import { passScatter } from './scatter.mjs';
import { passSelect } from './select.mjs';
import { holdsSoon, keyboardStays, PASS_LOCALE, STEP_TIMEOUT_MS } from './steps.mjs';
import { passSubMaps } from './sub-maps.mjs';
import { passBrushes, passResize } from './terrain.mjs';
import { passKind, passTexts } from './texts.mjs';
import { passLadder, passMenu, passPlacing } from './tools.mjs';

/** The editor's stages in the order of their tabs. */
const STAGE_TABS = ['terrain', 'objects', 'players', 'rules', 'texts', 'check'];
/** A 650 x 650 map opens in seconds; a loaded machine takes far longer. */
const OPEN_TIMEOUT_MS = 180_000;
/** The pointer's second spot, away from the first, in px. */
const POINTER_MOVE_PX = { x: 120, y: 70 };
/** Nodes in from the map's edge a place the pass looks for stands: the edge's nodes read off the map. */
const EDGE_MARGIN_NODES = 4;
/** The line the loading card logs as each of its steps begins. */
const BOOT_PHASE_LINE = /^\[boot\] phase \{phase: (\w+)\}/;
/** The steps the pass made: a rule's name, a text and an upload. */
const PASS_STEPS = 3;

/** What the map holds, read through the editor's debug handle, and the rule whose place the pass finds
 *  on the map: the first rule that names a point, else an area or a square, at least `margin` nodes in
 *  from the map's edge, where „Pozycja” names the node under the pointer. */
function readMap(margin) {
  const { model } = window.__opennorthlandEditor;
  const script = model.main.script;
  const rules = script.folders.flatMap((folder) => folder.rules);
  const kinds = ['point', 'area', 'square'];
  // The half-cell lattice has two nodes a cell each way.
  const nodes = { width: model.main.terrain.width * 2, height: model.main.terrain.height * 2 };
  const inside = ({ hx, hy }) =>
    hx >= margin && hy >= margin && hx < nodes.width - margin && hy < nodes.height - margin;
  const places = script.places.filter(inside).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  let marked = null;
  for (const place of places) {
    const index = rules.findIndex((rule) => JSON.stringify(rule).includes(`":"${place.id}"`));
    if (index >= 0) {
      marked = { number: index + 1, id: rules[index].id, place };
      break;
    }
  }
  const { assets } = model.meta;
  return {
    rules: rules.length,
    seats: script.seats.length,
    cells: { width: model.main.terrain.width, height: model.main.terrain.height },
    marked,
    groups: script.groups.length,
    // „Odprawy” lists the main map's pages, then each sub-map's under its title.
    pages: [model.main, ...model.subMaps.values()].reduce(
      (count, scope) => count + scope.briefing.pages.length,
      0,
    ),
    assets: assets.length,
    held: assets.filter((asset) => model.assetFiles.get(asset.id) !== undefined).length,
    picture: assets.find((asset) => asset.type === 'image/png')?.id ?? null,
    recording: assets.find((asset) => asset.type === 'audio/ogg')?.id ?? null,
    addons: Object.entries(script.modules)
      .filter(([, form]) => form !== null && form !== undefined)
      .map(([name]) => name),
  };
}

/** What a map's pass found, filled as it goes: `lastStep` names where it is. */
export function mapResult(mapId) {
  return {
    mapId,
    lastStep: 'opening',
    openMs: null,
    phases: [],
    stageMs: {},
    facts: null,
    steps: [],
    failures: [],
    errors: [],
    warnings: [],
  };
}

/**
 * Opens `mapId` in the editor at `origin` in a fresh page of `browser` and works it through into
 * `result`; every check that fails is a line of `failures`, and the page's errors a line of `errors`.
 */
export async function passMap(browser, { origin, mapId, shots, viewport }, result) {
  // A context of its own: the library the save step fills is this map's alone, and goes with it.
  const context = await browser.newContext({ viewport, locale: PASS_LOCALE });
  await seedHarnessSettings(context);
  const page = await context.newPage();
  let openedAt = Date.now();
  page.on('console', (message) => {
    const phase = BOOT_PHASE_LINE.exec(message.text());
    // The save step opens the map a second time; the steps reported are the first opening's.
    if (phase !== null && result.openMs === null)
      result.phases.push({ phase: phase[1], ms: Date.now() - openedAt });
    if (message.type() === 'error') result.errors.push(message.text());
    if (message.type() === 'warning') result.warnings.push(message.text());
  });
  page.on('pageerror', (error) => result.errors.push(`${error.message}\n${error.stack ?? ''}`));
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  const pass = {
    page,
    result,
    fail: (message) => result.failures.push(message),
    /** Where the shot `name` of this map is kept. */
    shotFile: (name) => resolve(shots, `${mapId}-${name}.png`),
    shot: (name) => {
      result.lastStep = name;
      return page.screenshot({ path: pass.shotFile(name) });
    },
    stageTab: (stage) => page.locator('.editor-stages__tab').nth(STAGE_TABS.indexOf(stage)),
    innerTab: (root, tabs, tab) => page.locator(`${root} .editor-tabs .on-tab`).nth(tabs.indexOf(tab)),
    facts: null,
    renamed: null,
  };
  try {
    openedAt = Date.now();
    await page.goto(
      `${origin}/?${new URLSearchParams({ editor: mapId, fullscreen: 'off', weather: 'clear' })}`,
    );
    await page.waitForFunction(
      () =>
        document.querySelector('.boot-card') === null &&
        document.querySelector('.editor-status') !== null &&
        window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    result.openMs = Date.now() - openedAt;
    pass.facts = await page.evaluate(readMap, EDGE_MARGIN_NODES);
    result.facts = pass.facts;
    for (const [step, run] of [
      ['terrain', passTerrain],
      ['help', passHelp],
      ['brushes', passBrushes],
      ['region', passRegion],
      ['resize', passResize],
      ['objects', passObjects],
      ['placing', passPlacing],
      ['scatter', passScatter],
      ['ladder', passLadder],
      ['menu', passMenu],
      ['players', passPlayers],
      ['rules', passRules],
      ['texts', passTexts],
      ['check', passCheck],
      ['undo across', passUndoAcross],
      ['kind', passKind],
      ['herds', passHerds],
      ['owned', passOwned],
      ['select', passSelect],
      ['sub-maps', passSubMaps],
      ['save', passSave],
      ['play', passPlay],
    ]) {
      result.lastStep = step;
      await run(pass);
    }
  } catch (error) {
    pass.fail(`stopped: ${error.message.split('\n')[0]}`);
    await pass.shot('stopped').catch(() => undefined);
  } finally {
    await context.close();
  }
}

/** The pointer reaches the map through every layer over it, „Pozycja” and the hex line follow, and the
 *  size line gives cells and the hexes „Pozycja” counts. */
async function passTerrain({ page, fail, shot, facts }) {
  const { width, height } = facts.cells;
  const sizes = await page.locator('.editor-status__item').allTextContents();
  // The half-cell lattice has two nodes a cell each way.
  if (
    !sizes.some(
      (text) => text.includes(`${width} x ${height}`) && text.includes(`${width * 2} x ${height * 2}`),
    )
  )
    fail(`terrain: no size line gives ${width} x ${height} cells and ${width * 2} x ${height * 2} hexes`);
  const view = await boxOf(page, '.editor-view');
  if (view === null) {
    fail('terrain: the map view does not show');
    return;
  }
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const first = await positionAt(page, centre.x, centre.y);
  const second = await positionAt(page, centre.x + POINTER_MOVE_PX.x, centre.y + POINTER_MOVE_PX.y);
  if (typeof first === 'string' || typeof second === 'string')
    fail(`terrain: „Pozycja” reads „${first}” and „${second}” over the map`);
  else if (first.hx === second.hx && first.hy === second.hy)
    fail('terrain: „Pozycja” does not follow the pointer');
  if (((await page.locator('.editor-hexline').textContent()) ?? '').trim() === '')
    fail('terrain: the hex line is empty over the map');
  await shot('terrain');
}

/** Undoing back to the rule's new name from Teksty i pliki opens Reguły on it, and the trail leads back. */
async function passUndoAcross(pass) {
  const { page, fail, shot, stageTab, renamed } = pass;
  if (renamed === null) return;
  for (let step = 0; step < PASS_STEPS; step++) await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, ruleNamed, { ...renamed, want: false })))
    fail('undo across: the rule keeps its new name');
  if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true')
    fail('undo across: undoing a step of Reguły does not open Reguły');
  if ((await page.locator('.editor-trail__way:visible').count()) === 0)
    fail('undo across: no trail leads back');
  const name = page.locator('.editor-rule__name:visible');
  if ((await name.count()) === 0 || (await name.inputValue()) !== renamed.original)
    fail('undo across: Reguły does not open the rule the step changed');
  await keyboardStays(page, fail, 'undo across');
  await shot('undo-across');
  await page.locator('.editor-trail__way:visible').first().click();
  await keyboardStays(page, fail, 'undo across: the trail led back');
}
