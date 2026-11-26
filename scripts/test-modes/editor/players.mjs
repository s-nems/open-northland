// The Gracze stage's part of the editor pass: a row per player of the map, the pointer over the map
// beside the panel, the other tabs, and a player's new name and control, a new player's start placed
// and the start moved, each undone and redone.
import { boxOf, frames, pointOfNode, positionAt } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

const PLAYERS_TABS = ['roster', 'teams', 'room'];
/** A player's row; a missing seat number stands as a gap row between them. */
const PLAYER_ROW = '.editor-seat:not(.editor-seat--gap)';
/** What lies over the map, where a click places nothing. */
const OVER_MAP = ['.editor-minimap-wrap', '.editor-viewbar', '.editor-toasts', '.editor-players'];
/** The points of the map a new start is tried on, a grid of the view; the zoom steps out first so the
 *  grid spans more than a start's gap to the others. */
const START_GRID = { columns: 7, rows: 5 };
const ZOOM_OUT_STEPS = 3;
/** Where the moved start is tried, in nodes off its headquarters: the nearest first. */
const MOVES = [
  [8, 0],
  [-8, 0],
  [0, 8],
  [0, -8],
  [8, 8],
  [-8, -8],
  [12, 4],
  [-12, -4],
];

/** The node of player `seat`'s headquarters, its first building, in the map; null without one. */
const headquartersOf = (seat) => {
  const { script } = window.__opennorthlandEditor.model.main;
  const building = script.units.find((unit) => unit.seat === seat && unit.kind === 'building');
  return building === undefined ? null : { hx: building.hx, hy: building.hy };
};

/** Whether player `seat`'s headquarters stands on `at`, as `want` says: else it stands on `from`, or
 *  nowhere for a start the step placed. */
const startStands = ({ seat, at, from, want }) => {
  const { script } = window.__opennorthlandEditor.model.main;
  const building = script.units.find((unit) => unit.seat === seat && unit.kind === 'building');
  const on = (node) => building !== undefined && building.hx === node.hx && building.hy === node.hy;
  return want ? on(at) : from === null ? building === undefined : on(from);
};

/** Whether the map holds `label` as player `seat`'s name, as `want` says, and its field shows the name
 *  the map holds. */
const playerNamed = ({ seat, label, want }) => {
  const { model } = window.__opennorthlandEditor;
  const entry = model.main.script.seats.find((each) => each.seat === seat);
  const held =
    entry?.name === undefined ? '' : (model.main.strings.texts[entry.name]?.[model.meta.language] ?? '');
  const field = document.querySelector(`[data-key="seat.${seat}.name"]`);
  return (held === label) === want && field?.value === held;
};

/** Whether the map holds the seats and lobby `written`, as `want` says, and player `seat`'s control
 *  shows `shown`: what it showed before the change while the change is undone. */
const controlWritten = ({ seat, written, shown, want }) => {
  const { script } = window.__opennorthlandEditor.model.main;
  const now = JSON.stringify({ seats: script.seats, lobby: script.lobby });
  const field = document.querySelector(`[data-key="seat.${seat}.control"]`)?.textContent ?? '';
  return (now === written) === want && field === shown[want ? 'after' : 'before'];
};

export async function passPlayers(pass) {
  const { page, result, fail, shot, stageTab, innerTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('players').click();
  await page.locator('.editor-players').waitFor();
  result.stageMs.players = Date.now() - openedAt;
  const rows = await page.locator(PLAYER_ROW).count();
  if (rows !== facts.seats) fail(`players: the roster lists ${rows} of ${facts.seats} players`);
  await shot('players');

  const view = await boxOf(page, '.editor-view');
  const at =
    view === null ? 'no map' : await positionAt(page, view.x + view.width / 2, view.y + view.height / 2);
  if (typeof at === 'string') fail(`players: „Pozycja” reads „${at}” over the map`);
  if (rows === 0) return;

  // A player's new name is one step.
  const seat = Number(await page.locator(PLAYER_ROW).first().getAttribute('data-seat'));
  const name = page.locator(`[data-key="seat.${seat}.name"]`);
  const renamed = { seat, label: `${(await name.inputValue()) || 'Gracz'}${CHANGED_SUFFIX}` };
  await name.fill(renamed.label);
  await name.press('Enter');
  if (!(await holdsSoon(page, playerNamed, { ...renamed, want: true })))
    fail('players: the typed name does not reach the map');
  await undoRedo(pass, 'players: a player name', 'players', playerNamed, renamed);

  // Another choice of who plays the player is one step.
  const control = page.locator(`[data-key="seat.${seat}.control"]`);
  const before = (await control.textContent()) ?? '';
  await control.click();
  const choice = page
    .locator(`[data-key="seat.${seat}.control"] ~ [role="listbox"] [role="option"]:not([disabled])`)
    .filter({ hasNotText: before })
    .first();
  if ((await choice.count()) === 0) fail(`players: player ${seat} offers no other control`);
  else {
    await choice.click();
    await frames(page);
    const written = await page.evaluate(() => {
      const { script } = window.__opennorthlandEditor.model.main;
      return JSON.stringify({ seats: script.seats, lobby: script.lobby });
    });
    const after = (await control.textContent()) ?? '';
    if (after === before) fail(`players: player ${seat}'s control still shows „${before}”`);
    await shot('players-control');
    await undoRedo(pass, 'players: a control', 'players', controlWritten, {
      seat,
      written,
      shown: { before, after },
    });
  }

  await passStart(pass);

  for (const tab of ['teams', 'room']) {
    await innerTab('.editor-players', PLAYERS_TABS, tab).click();
    await frames(page);
    await shot(`players-${tab}`);
  }

  // „Zmień w Regułach” opens Reguły and the trail leads back, the keyboard on a control each time.
  await page.locator('.editor-players__ending .editor-players__link').click();
  if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true')
    fail('players: „Zmień w Regułach” does not open Reguły');
  await keyboardStays(page, fail, 'players: „Zmień w Regułach” opened Reguły');
  await page.locator('.editor-trail__way:visible').first().click();
  await keyboardStays(page, fail, 'players: the trail led back from Reguły');
}

/** Whether `(x, y)` lies over the map and under none of what covers it. */
async function overMap(page, x, y) {
  for (const selector of OVER_MAP) {
    const box = await boxOf(page, selector);
    if (box !== null && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
      return false;
  }
  return true;
}

/** Click `points` in turn until player `seat`'s headquarters stands where one was clicked: that node, or
 *  null when every click was refused. */
async function clickUntilStands(page, seat, points) {
  for (const point of points) {
    if (point === null || !(await overMap(page, point.x, point.y))) continue;
    const before = await page.evaluate(headquartersOf, seat);
    const node = await positionAt(page, point.x, point.y);
    if (typeof node === 'string') continue;
    await page.mouse.click(point.x, point.y);
    await frames(page);
    const now = await page.evaluate(headquartersOf, seat);
    if (now !== null && (before === null || now.hx !== before.hx || now.hy !== before.hy)) return now;
  }
  return null;
}

/** „Dodaj gracza”, then the new player's start placed on the first open ground of the view with its kit
 *  as one step, then moved by „Przestaw” as one step, each read in the map and undone and redone. */
async function passStart(pass) {
  const { page, fail, shot } = pass;
  const add = page.locator('[data-key="roster.add"]');
  if ((await add.count()) === 0 || (await add.isDisabled())) return;
  const seatsOf = () => window.__opennorthlandEditor.model.main.script.seats.map((entry) => entry.seat);
  const before = await page.evaluate(seatsOf);
  await add.click();
  await frames(page);
  const seat = (await page.evaluate(seatsOf)).find((each) => !before.includes(each));
  if (seat === undefined) {
    fail('players: „Dodaj gracza” adds no player');
    return;
  }
  const zoom = page.locator('.editor-zoom .on-medallion');
  for (let step = 0; step < ZOOM_OUT_STEPS; step++) await zoom.first().click();
  // „Dodaj gracza” arms the new player's start already.
  const place = page.locator(`[data-key="seat.${seat}.place"]`);
  if ((await place.getAttribute('aria-pressed')) !== 'true') await place.click();
  const view = await boxOf(page, '.editor-view');
  const grid = [];
  for (let row = 1; row <= START_GRID.rows; row++) {
    for (let column = 1; column <= START_GRID.columns; column++) {
      grid.push({
        x: view.x + (view.width * column) / (START_GRID.columns + 1),
        y: view.y + (view.height * row) / (START_GRID.rows + 1),
      });
    }
  }
  const placed = await clickUntilStands(page, seat, grid);
  // Another player without a start would take the next click.
  await page.keyboard.press('Escape');
  if (placed === null) {
    fail(`players: no ground of the view takes player ${seat}'s start`);
  } else {
    await shot('players-start');
    await undoRedo(pass, 'players: a start', 'players', startStands, { seat, at: placed, from: null });
    await page.locator(`.editor-seat[data-seat="${seat}"] .editor-seat__start`).click();
    await page.locator('[data-key="start.place"]').click();
    const points = [];
    for (const [dx, dy] of MOVES)
      points.push(await pointOfNode(page, view, { hx: placed.hx + dx, hy: placed.hy + dy }));
    const moved = await clickUntilStands(page, seat, points);
    if (moved === null) fail(`players: player ${seat}'s start moves nowhere near it`);
    else {
      await shot('players-start-moved');
      await undoRedo(pass, 'players: a moved start', 'players', startStands, {
        seat,
        at: moved,
        from: placed,
      });
    }
  }
  for (let step = 0; step < ZOOM_OUT_STEPS; step++) await zoom.last().click();
  await frames(page);
}
