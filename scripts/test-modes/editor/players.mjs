// The Gracze stage's part of the editor pass: a row per player of the map, the pointer over the map
// beside the panel, the other tabs, and a player's new name and control each undone and redone.
import { boxOf, frames, positionAt } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, undoRedo } from './steps.mjs';

const PLAYERS_TABS = ['roster', 'teams', 'room'];
/** A player's row; a missing seat number stands as a gap row between them. */
const PLAYER_ROW = '.editor-seat:not(.editor-seat--gap)';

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
