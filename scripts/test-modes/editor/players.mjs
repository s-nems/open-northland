// The Gracze stage's part of the editor pass: a row per player of the map, the pointer over the map
// beside the panel, the other tabs, and a player's new name and control, a new player's start placed
// and the start moved, a trade offer added in a player's building and the new player deleted, each
// undone and redone; the comparison of the starts read against the map.
import { boxOf, frames, pointOfNode, positionAt, zoomScale } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

/** The tabs of the Gracze stage; the roster holds the players' names. */
export const PLAYERS_TABS = ['roster', 'teams', 'room'];
/** A player's row; a missing seat number stands as a gap row between them. */
const PLAYER_ROW = '.editor-seat:not(.editor-seat--gap)';
/** What lies over the map, where a click places nothing. */
const OVER_MAP = ['.editor-minimap', '.editor-legend', '.editor-armed', '.editor-toasts', '.editor-players'];
const ZOOM_OUT_STEPS = 3;
/** Screen px between neighbouring nodes at zoom 1 (page.mjs). */
const NODE_STEP_PX = { x: 34, y: 19 };
/** A new start is looked for over a grid of the view, hovered point by point until the left button's
 *  hint says a click places it rather than why not; then over the views the minimap jumps to, round
 *  the map's places with room for a start's gap, those nearest the buildings first, which stand on land
 *  where the farthest is often open sea. */
const SCAN_GRID = { columns: 16, rows: 10 };
const OPEN_PLACES_TRIED = 6;
const OPEN_PLACE_STEP_CELLS = 12;
const OPEN_PLACE_MARGIN_CELLS = 12;
const OPEN_PLACE_ROOM_HEXES = 40;
/** Where the moved start is tried, in nodes off its headquarters: rings outward in eight directions,
 *  then the view's grid a new start is looked for over, for a start boxed in by what stands round it. */
const MOVE_RINGS = [4, 6, 8, 10, 12];
const MOVE_DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];

/** The nodes of a coarse grid of the map's cells, `margin` cells in from its edge and at least `room`
 *  hexes from every building, the least roomy first; each with its share of the map across and down for
 *  the minimap. */
const openPlaces = ({ step, margin, room }) => {
  const { model } = window.__opennorthlandEditor;
  const { width, height } = model.main.terrain;
  const buildings = model.main.script.units.filter((unit) => unit.kind === 'building');
  // Hexes between two nodes of the half-cell lattice, whose odd rows stand half a node east.
  const hexes = (a, b) => {
    const dy = Math.abs(a.hy - b.hy);
    return dy + Math.max(0, Math.abs(a.hx - b.hx) - dy / 2);
  };
  const places = [];
  for (let row = margin; row < height - margin; row += step) {
    for (let col = margin; col < width - margin; col += step) {
      const node = { hx: 2 * col + (row & 1), hy: 2 * row };
      const space = Math.min(Infinity, ...buildings.map((building) => hexes(building, node)));
      if (space >= room) places.push({ space, across: (col + 0.5) / width, down: (row + 0.5) / height });
    }
  }
  return places.sort((a, b) => a.space - b.space);
};

/** What the status bar says the left button does. */
const leftHint = () => document.querySelector('.editor-mouse .editor-mouse__hint')?.textContent ?? '';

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

/** How many trade offers the map holds, as `want` says: `count` with the step, one fewer undone. */
const offersHeld = ({ count, want }) => {
  const { groups } = window.__opennorthlandEditor.model.main.script;
  const held = groups.reduce((sum, group) => sum + (group.trades?.length ?? 0), 0);
  return held === (want ? count : count - 1);
};

/** Whether player `seat` is gone from the map and its row from the roster, as `want` says, and none of
 *  its units stays where it is gone. */
const seatDeleted = ({ seat, want }) => {
  const { script } = window.__opennorthlandEditor.model.main;
  const listed = script.seats.some((entry) => entry.seat === seat);
  const owns = script.units.some((unit) => unit.seat === seat);
  const row = document.querySelector(`.editor-seat[data-seat="${seat}"]`) !== null;
  return want ? !listed && !owns && !row : listed && row;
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
    // The control goes back as a step of its own: a map whose only person seat a computer took is
    // a draft the game would not start, and the save step plays the copy.
    await control.click();
    await page
      .locator(`[data-key="seat.${seat}.control"] ~ [role="listbox"] [role="option"]`)
      .filter({ hasText: before })
      .first()
      .click();
    await frames(page);
    if (((await control.textContent()) ?? '') !== before)
      fail(`players: player ${seat}'s control does not go back to „${before}”`);
  }

  const added = await passStart(pass);
  await passOffer(pass);
  if (added !== null) await passDelete(pass, added);
  await passUnfilled(pass);
  await passPlan(pass);
  await passCompare(pass);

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

/** Hover `points` in turn, and click each where the left button's hint reads `ready`, until player
 *  `seat`'s headquarters stands anew: its node, or null when no point takes it. A point under what
 *  covers the map is skipped. */
async function clickUntilStands(page, seat, ready, points) {
  const covers = [];
  for (const selector of OVER_MAP) {
    const box = await boxOf(page, selector);
    if (box !== null) covers.push(box);
  }
  const covered = ({ x, y }) =>
    covers.some((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
  for (const point of points) {
    if (covered(point)) continue;
    await page.mouse.move(point.x, point.y);
    await frames(page, 1);
    if ((await page.evaluate(leftHint)) !== ready) continue;
    const before = await page.evaluate(headquartersOf, seat);
    await page.mouse.click(point.x, point.y);
    await frames(page);
    const now = await page.evaluate(headquartersOf, seat);
    if (now !== null && (before === null || now.hx !== before.hx || now.hy !== before.hy)) return now;
  }
  return null;
}

/** The screen points `offsets` nodes off `centre` at the view's zoom. */
async function pointsRound(page, centre, offsets) {
  const scale = await zoomScale(page);
  return offsets.map(([dx, dy]) => ({
    x: centre.x + dx * NODE_STEP_PX.x * scale,
    y: centre.y + dy * NODE_STEP_PX.y * scale,
  }));
}

/** „Dodaj ofertę w budynku…” of the first player that owns a building adds the offer in its first
 *  building as one step, undone, redone and undone again, so the map is left as it was; at the game's
 *  limit of offers the control is refused. */
async function passOffer(pass) {
  const { page, fail, shot } = pass;
  const seat = await page.evaluate(
    () =>
      window.__opennorthlandEditor.model.main.script.units.find(
        (unit) => unit.kind === 'building' && unit.seat !== 'wild',
      )?.seat ?? null,
  );
  if (seat === null) return;
  await page.locator(`[data-key="seat.${seat}.number"]`).click();
  const add = page.locator('[data-key="offers.add"]');
  await add.scrollIntoViewIfNeeded();
  if (await add.isDisabled()) return;
  const before = await page.evaluate(() =>
    window.__opennorthlandEditor.model.main.script.groups.reduce(
      (sum, group) => sum + (group.trades?.length ?? 0),
      0,
    ),
  );
  await add.click();
  await page
    .locator('[data-key="offers.add"] ~ [role="listbox"] [role="option"]:not([disabled])')
    .first()
    .click();
  if (!(await holdsSoon(page, offersHeld, { count: before + 1, want: true }))) {
    fail(`players: „Dodaj ofertę w budynku…” adds no offer for player ${seat}`);
    return;
  }
  await keyboardStays(page, fail, 'players: an offer added');
  await shot('players-offer');
  await undoRedo(pass, 'players: a trade offer', 'players', offersHeld, { count: before + 1 });
  // A building in no group took a group of its own; the stages after this one count the map's groups.
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, offersHeld, { count: before + 1, want: false })))
    fail('players: the trade offer stays after its undo');
}

/** The computer seat whose plan holds the most lines, else any seat the computer runs; null without one. */
const plannedSeat = () => {
  const { script } = window.__opennorthlandEditor.model.main;
  const lines = (seat) => {
    const plan = script.computer.find((row) => row.seat === seat);
    return plan === undefined ? -1 : plan.conditions.length + plan.tasks.length;
  };
  // The computer runs a seat no person may take: one of type computer whose lobby row, where it has
  // one, offers the computer and no person.
  const computers = script.seats
    .filter((entry) => {
      const row = script.lobby?.offers.find((offer) => offer.seat === entry.seat);
      const allowed = row?.allowed ?? ['computer'];
      return entry.type === 'computer' && allowed.includes('computer') && !allowed.includes('human');
    })
    .map((entry) => entry.seat)
    .sort((a, b) => lines(b) - lines(a));
  return computers[0] ?? null;
};

/** Whether seat `seat`'s plan reads otherwise than `before` as `want` says. */
const planWritten = ({ seat, before, want }) => {
  const plan = window.__opennorthlandEditor.model.main.script.computer.find((row) => row.seat === seat);
  return (JSON.stringify(plan ?? null) !== before) === want;
};

/**
 * „Plan komputera”: a computer seat's plan opens in the wide layout with a line per condition and task,
 * a flag flipped on its first line is one step, undone and redone, Esc closes a slot's popover alone
 * and „Wróć do listy graczy” brings back the seat's detail, the keyboard on a control each time.
 */
async function passPlan(pass) {
  const { page, fail, shot } = pass;
  const seat = await page.evaluate(plannedSeat);
  if (seat === null) return;
  await page.locator(`[data-key="seat.${seat}.number"]`).click();
  const opener = page.locator('[data-key="detail.plan"]');
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  const plan = page.locator('.editor-plan');
  if (!(await plan.isVisible())) {
    fail(`players: player ${seat}'s plan does not open`);
    return;
  }
  if ((await page.locator('.editor-frame').getAttribute('data-layout')) !== 'wide')
    fail('players: the plan does not take the wide layout');
  await keyboardStays(page, fail, 'players: the plan opened');
  const counts = await page.evaluate((own) => {
    const held = window.__opennorthlandEditor.model.main.script.computer.find((row) => row.seat === own);
    return {
      held: held === undefined ? 0 : held.conditions.length + held.tasks.length,
      drawn: document.querySelectorAll('.editor-plan .editor-rule__line').length,
    };
  }, seat);
  if (counts.drawn !== counts.held) fail(`players: the plan draws ${counts.drawn} of ${counts.held} lines`);
  await shot('players-plan');

  const flip = plan.locator('.editor-option--flip').first();
  if ((await flip.count()) > 0) {
    const before = await page.evaluate(
      (own) =>
        JSON.stringify(
          window.__opennorthlandEditor.model.main.script.computer.find((row) => row.seat === own) ?? null,
        ),
      seat,
    );
    await flip.click();
    if (!(await holdsSoon(page, planWritten, { seat, before, want: true })))
      fail(`players: a flag of player ${seat}'s plan changes nothing`);
    await keyboardStays(page, fail, 'players: a flag of the plan flipped');
    await undoRedo(pass, 'players: a flag of the plan', 'players', planWritten, { seat, before });
    await page.keyboard.press('Control+z');
    if (!(await holdsSoon(page, planWritten, { seat, before, want: false })))
      fail('players: the plan keeps its flag after its undo');
  }

  const slot = plan.locator('.editor-slot').first();
  if ((await slot.count()) > 0) {
    await slot.click();
    await page.keyboard.press('Escape');
    if (await page.locator('.editor-slot-menu:visible').count())
      fail("players: Esc leaves a plan slot's popover open");
    if (!(await plan.isVisible())) fail("players: Esc on a slot's popover closes the plan");
    await keyboardStays(page, fail, "players: Esc closed a plan slot's popover");
  }

  await page.locator('.editor-plan [data-focus="plan.back"]').click();
  if (await plan.isVisible()) fail('players: „Wróć do listy graczy” leaves the plan open');
  if ((await page.locator('.editor-frame').getAttribute('data-layout')) !== 'side')
    fail('players: the side layout does not come back with the list');
  await keyboardStays(page, fail, 'players: back from the plan');
}

/** What „Porównanie startów” shows: a row per player with the player's number and its value cells,
 *  each with its column, its value and whether it is marked. */
const comparisonShown = () => {
  const rows = [...document.querySelectorAll('.editor-compare tbody tr')];
  // A value leads with its digits, grouped by spaces; a cell of words alone, as „brak rywala”, has none.
  const number = (text) => {
    const digits = text.match(/^\d[\d\s\u00a0\u202f]*/)?.[0];
    return digits === undefined ? Number.NaN : Number(digits.replace(/[\s\u00a0\u202f]/g, ''));
  };
  return rows.map((row) => ({
    seat: Number(row.getAttribute('data-seat')),
    picked: row.querySelector('.editor-compare__pick') !== null,
    values: [...row.querySelectorAll('td:not(.editor-compare__why)')].map((cell) => ({
      column: cell.getAttribute('data-column'),
      value: number(cell.querySelector('b')?.textContent ?? ''),
      marked: cell.getAttribute('data-low') === 'true',
    })),
  }));
};

/**
 * „Porównanie startów” from its button under the list: the wide layout with a row per player, where a
 * column's mark stands on its lowest value, a row's player selects it and shows the map, and „Wróć do
 * listy graczy” brings back the list, the keyboard on a control each time.
 */
async function passCompare(pass) {
  const { page, result, fail, shot, facts } = pass;
  const opener = page.locator('[data-key="roster.compare"]');
  await opener.scrollIntoViewIfNeeded();
  const openedAt = Date.now();
  await opener.click();
  const compare = page.locator('.editor-compare');
  if (!(await compare.isVisible())) {
    fail('players: „Porównanie startów” does not open');
    return;
  }
  result.stageMs.compare = Date.now() - openedAt;
  if ((await page.locator('.editor-frame').getAttribute('data-layout')) !== 'wide')
    fail('players: the comparison does not take the wide layout');
  await keyboardStays(page, fail, 'players: the comparison opened');
  const rows = await page.evaluate(comparisonShown);
  if (rows.length !== facts.seats)
    fail(`players: the comparison lists ${rows.length} of ${facts.seats} players`);
  const measured = rows.filter((row) => row.values.length > 0);
  // The deposits mark each good apart, so their sum's lowest says nothing of their marks.
  const columns = (measured[0]?.values ?? []).map((cell) => cell.column).filter((id) => id !== 'deposits');
  for (const column of columns) {
    const cells = measured.flatMap((row) => row.values.filter((cell) => cell.column === column));
    const marked = cells.filter((cell) => cell.marked);
    const lowest = Math.min(...cells.filter((cell) => !Number.isNaN(cell.value)).map((cell) => cell.value));
    if (marked.some((cell) => cell.value !== lowest))
      fail(`players: column ${column} of the comparison marks a value above its lowest, ${lowest}`);
  }
  await shot('players-compare');

  const picked = rows.find((row) => row.picked);
  if (picked !== undefined) {
    await page.locator(`[data-key="compare.seat.${picked.seat}"]`).click();
    await frames(page);
    if (
      (await page.locator(`.editor-compare tr[data-seat="${picked.seat}"]`).getAttribute('aria-current')) !==
      'true'
    )
      fail(`players: a click on player ${picked.seat} of the comparison does not select it`);
    if (!(await page.locator('.editor-view').isVisible()))
      fail(`players: a click on player ${picked.seat} of the comparison does not show the map`);
    await keyboardStays(page, fail, 'players: a player of the comparison picked');
    await shot('players-compare-map');
  }

  await page.locator('[data-key="compare.back"]').click();
  if (await compare.isVisible()) fail('players: „Wróć do listy graczy” leaves the comparison open');
  if ((await page.locator('.editor-frame').getAttribute('data-layout')) !== 'side')
    fail('players: the side layout does not come back from the comparison');
  if (!(await page.evaluate(() => document.activeElement?.getAttribute('data-key') === 'roster.compare')))
    fail('players: the keyboard does not return to „Porównanie startów”');
}

/** The new player's x deletes it, with its start, after the question that names what goes, as one step,
 *  undone and redone. */
async function passDelete(pass, seat) {
  const { page, fail, shot } = pass;
  await page.locator(`[data-key="seat.${seat}.remove"]`).click();
  const asked = page.locator('.editor-dialog');
  if ((await asked.count()) === 0) fail(`players: deleting player ${seat} with a start asks nothing`);
  else {
    await shot('players-delete');
    await asked.locator('.on-button--primary').click();
  }
  if (!(await holdsSoon(page, seatDeleted, { seat, want: true }))) {
    fail(`players: player ${seat} stays after „Usuń gracza”`);
    return;
  }
  await keyboardStays(page, fail, 'players: a player deleted');
  await undoRedo(pass, 'players: a deleted player', 'players', seatDeleted, { seat });
}

/** The first player a rule's line names as its player; null when no rule names one. */
const namedSeat = () => {
  const { script } = window.__opennorthlandEditor.model.main;
  const rules = script.folders.flatMap((folder) => folder.rules);
  const names = (rule, seat) =>
    [...rule.conditions, ...rule.actions].some((line) => line.op !== 'raw' && line.player === seat);
  return script.seats.find((entry) => rules.some((rule) => names(rule, entry.seat)))?.seat ?? null;
};

/** How many rules hold a typed line with a field left empty. */
const emptyRules = () => {
  const { script } = window.__opennorthlandEditor.model.main;
  return script.folders
    .flatMap((folder) => folder.rules)
    .filter((rule) =>
      [...rule.conditions, ...rule.actions].some(
        (line) => line.op !== 'raw' && Object.values(line).includes(null),
      ),
    ).length;
};

/** Deleting a player that rules name: the toast leads to Reguły listing the rules left to fill in, the
 *  trail back to Gracze, and an undo brings the player back. */
async function passUnfilled(pass) {
  const { page, fail, shot, stageTab } = pass;
  const seat = await page.evaluate(namedSeat);
  if (seat === null) return;
  await page.locator(`[data-key="seat.${seat}.remove"]`).click();
  await page.locator('.editor-dialog .on-button--primary').click();
  if (!(await holdsSoon(page, seatDeleted, { seat, want: true }))) {
    fail(`players: player ${seat} stays after „Usuń gracza”`);
    return;
  }
  const emptyAfter = await page.evaluate(emptyRules);
  const toFill = page.locator('.editor-toast__action', { hasText: `(${emptyAfter})` });
  if ((await toFill.count()) === 0) {
    fail(`players: the toast after deleting player ${seat} does not lead to ${emptyAfter} rules to fill in`);
  } else {
    await shot('players-unfilled-toast');
    await toFill.click();
    if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true')
      fail('players: the way to the rules to fill in does not open Reguły');
    const listed = (await page.locator('.editor-rules__summary').textContent()) ?? '';
    if (!listed.includes(` ${emptyAfter} `))
      fail(`players: Reguły lists „${listed}” of the ${emptyAfter} rules to fill in`);
    await keyboardStays(page, fail, 'players: the rules to fill in opened');
    await shot('players-unfilled-rules');
    // The rules stage's own pass reads the whole list.
    await page.locator('.editor-rules__countactions .editor-rules__link:visible').last().click();
    await page.locator('.editor-trail__way:visible').first().click();
    if ((await stageTab('players').getAttribute('aria-selected')) !== 'true')
      fail('players: the trail from the rules to fill in does not lead back to Gracze');
    if ((await page.locator('[data-key="roster.unfilled"]:visible').count()) === 0)
      fail('players: no standing line leads to the rules to fill in');
  }
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, seatDeleted, { seat, want: false })))
    fail(`players: an undo does not bring player ${seat} back`);
  await keyboardStays(page, fail, 'players: the deleted player undone');
}

/** „Dodaj gracza”, then the new player's start placed on open ground with its kit as one step, then
 *  moved by „Przestaw” as one step, each read in the map and undone and redone. The new player's
 *  number, or null when the roster takes no player. */
async function passStart(pass) {
  const { page, fail, shot } = pass;
  const add = page.locator('[data-key="roster.add"]');
  if ((await add.count()) === 0 || (await add.isDisabled())) return null;
  const seatsOf = () => window.__opennorthlandEditor.model.main.script.seats.map((entry) => entry.seat);
  const before = await page.evaluate(seatsOf);
  await add.click();
  await frames(page);
  const seat = (await page.evaluate(seatsOf)).find((each) => !before.includes(each));
  if (seat === undefined) {
    fail('players: „Dodaj gracza” adds no player');
    return null;
  }
  const zoom = page.locator('.editor-zoom .on-medallion');
  for (let step = 0; step < ZOOM_OUT_STEPS; step++) await zoom.first().click();
  // „Dodaj gracza” arms the new player's start already; off the map the hint says what a click does.
  const place = page.locator(`[data-key="seat.${seat}.place"]`);
  if ((await place.getAttribute('aria-pressed')) !== 'true') await place.click();
  const ready = await page.evaluate(leftHint);
  const view = await boxOf(page, '.editor-view');
  const grid = [];
  for (let row = 1; row <= SCAN_GRID.rows; row++) {
    for (let column = 1; column <= SCAN_GRID.columns; column++) {
      grid.push({
        x: view.x + (view.width * column) / (SCAN_GRID.columns + 1),
        y: view.y + (view.height * row) / (SCAN_GRID.rows + 1),
      });
    }
  }
  const places = await page.evaluate(openPlaces, {
    step: OPEN_PLACE_STEP_CELLS,
    margin: OPEN_PLACE_MARGIN_CELLS,
    room: OPEN_PLACE_ROOM_HEXES,
  });
  let placed = await clickUntilStands(page, seat, ready, grid);
  for (const open of places.slice(0, OPEN_PLACES_TRIED)) {
    if (placed !== null) break;
    const minimap = await boxOf(page, '.editor-minimap__map');
    if (minimap === null) break;
    await page.mouse.click(minimap.x + open.across * minimap.width, minimap.y + open.down * minimap.height);
    await frames(page);
    placed = await clickUntilStands(page, seat, ready, grid);
  }
  // A player has a start when it has a headquarters: while a row still offers „Postaw start”, the chain
  // arms that player, and the next click would take it.
  if (placed !== null) {
    const offered = await page.locator('.editor-seat__place:visible').count();
    const armedRows = await page.locator('.editor-seat__place[aria-pressed="true"]').count();
    if (offered > 0 && armedRows !== 1)
      fail(`players: the placing chain stops while ${offered} rows offer „Postaw start”`);
  }
  // Esc ends the chain where it still waits for a click; with nothing armed it would open the menu.
  if ((await page.locator('.editor-armed:not([hidden])').count()) > 0) await page.keyboard.press('Escape');
  if (placed === null) {
    fail(`players: no ground the views show takes player ${seat}'s start`);
  } else {
    await shot('players-start');
    await undoRedo(pass, 'players: a start', 'players', startStands, { seat, at: placed, from: null });
    await page.locator(`.editor-seat[data-seat="${seat}"] .editor-seat__start`).click();
    await page.locator('[data-key="start.place"]').click();
    const moving = await page.evaluate(leftHint);
    const at = await pointOfNode(page, view, placed);
    const moves = MOVE_RINGS.flatMap((ring) => MOVE_DIRECTIONS.map(([dx, dy]) => [dx * ring, dy * ring]));
    const round = at === null ? [] : await pointsRound(page, at, moves);
    const moved = await clickUntilStands(page, seat, moving, [...round, ...grid]);
    if (moved === null) fail(`players: player ${seat}'s start moves nowhere`);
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
  return placed === null ? null : seat;
}
