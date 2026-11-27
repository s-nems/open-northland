// The Check stage's part of the editor pass: its rows agree with the tabs and the status bar, a draft
// made by deleting a player that rules name lists what blocks play and „Zagraj” refuses it with those
// rows, each row's way lands on the field to fill with the keyboard there and the trail back to the
// list, closing the trail leaves the keyboard on the stage, and filling the fields empties the list
// without a reload, so „Zagraj” offers the match. The pass then takes its steps back.
import { frames } from './page.mjs';
import { PLAYERS_TABS } from './players.mjs';
import { holdsSoon, keyboardStays } from './steps.mjs';

/** The emptied fields the pass fills; a draft with more has each of these filled and checked to
 *  take one finding off the list, and is not filled to the end. */
const MOST_FIXES = 12;
const BLOCKING_ROWS = '.editor-check__list[data-section="blocks"] > li';
/** The most rows „Zagraj”'s refusal lists, as the editor shows them. */
const REFUSAL_ROWS = 10;
const PLAY_DIALOG = 'dialog.editor-dialog[open]';

/** The player the fewest player fields of the rules name, at least one; null when none names one.
 *  Its deletion empties those fields. */
const namedSeat = () => {
  const { script } = window.__opennorthlandEditor.model.main;
  const lines = script.folders
    .flatMap((folder) => folder.rules)
    .flatMap((rule) => [...rule.conditions, ...rule.actions]);
  const fields = (seat) =>
    lines.reduce(
      (count, line) =>
        count +
        Object.entries(line).filter(([key, value]) => /[pP]layer$/.test(key) && value === seat).length,
      0,
    );
  const named = script.seats
    .map((entry) => ({ seat: entry.seat, fields: fields(entry.seat) }))
    .filter((entry) => entry.fields > 0)
    .sort((a, b) => a.fields - b.fields);
  return named[0]?.seat ?? null;
};

/** How many fields of the rules' lines are empty. */
const emptyFields = () =>
  window.__opennorthlandEditor.model.main.script.folders
    .flatMap((folder) => folder.rules)
    .flatMap((rule) => [...rule.conditions, ...rule.actions])
    .reduce((count, line) => count + Object.values(line).filter((value) => value === null).length, 0);

const seatListed = ({ seat, want }) =>
  window.__opennorthlandEditor.model.main.script.seats.some((entry) => entry.seat === seat) === want;

/** Waits until the map's check has read the map as it stands. */
const settled = (page) => page.evaluate(() => window.__opennorthlandEditor.idle());

/** What the list, the Check tab and the status bar count: the rows of each section. */
const counts = () => {
  const rows = (section) =>
    document.querySelectorAll(`.editor-check__list[data-section="${section}"] > li`).length;
  const tab = document.querySelectorAll('.editor-stages__tab')[5]?.querySelector('.editor-mark');
  return {
    blocks: rows('blocks'),
    warnings: rows('warning'),
    tabState: tab instanceof HTMLElement ? tab.dataset.state : null,
    tabCount: tab?.textContent ?? '',
    summary: document.querySelector('.editor-summary')?.textContent ?? '',
  };
};

/** Presses „Zagraj” and reads the dialog it opens: its title and the rows of a refusal. Esc closes
 *  the dialog again. */
async function playDialog(page) {
  await page.keyboard.press('F5');
  const dialog = page.locator(PLAY_DIALOG);
  await dialog.waitFor();
  const read = await dialog.evaluate((node) => ({
    title: node.getAttribute('aria-label') ?? '',
    rows: node.querySelectorAll('.editor-refusals__row').length,
  }));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  return read;
}

export async function passCheck(pass) {
  const { page, fail, shot, stageTab, innerTab } = pass;
  await stageTab('check').click();
  await settled(page);
  await frames(page);
  const before = await page.evaluate(counts);
  if (before.blocks > 0 && before.tabState !== 'blocking')
    fail(`check: ${before.blocks} blocking rows, the tab reads ${before.tabState}`);
  if (before.blocks === 0 && before.warnings > 0 && before.tabCount !== String(before.warnings))
    fail(`check: ${before.warnings} warning rows, the tab counts ${before.tabCount}`);
  await shot('check');

  const seat = await page.evaluate(namedSeat);
  if (seat === null) return;
  await stageTab('players').click();
  await innerTab('.editor-players', PLAYERS_TABS, 'roster').click();
  await page.locator(`[data-key="seat.${seat}.remove"]`).click();
  await page.locator('.editor-dialog .on-button--primary').click();
  if (!(await holdsSoon(page, seatListed, { seat, want: false }))) {
    fail(`check: player ${seat} stays after „Usuń gracza”`);
    return;
  }
  await settled(page);
  await stageTab('check').click();
  await frames(page);
  const draft = await page.evaluate(counts);
  if (draft.blocks === 0) fail(`check: deleting player ${seat}, whom rules name, blocks nothing`);
  await shot('check-draft');
  const refused = await playDialog(page);
  if (refused.rows !== Math.min(draft.blocks, REFUSAL_ROWS))
    fail(`check: „Zagraj” lists ${refused.rows} rows (${refused.title}), Sprawdzenie ${draft.blocks}`);

  const emptied = await page.evaluate(emptyFields);
  let fills = 0;
  for (let tries = 0; tries < MOST_FIXES && (await page.locator(BLOCKING_ROWS).count()) > 0; tries++) {
    const row = page.locator(BLOCKING_ROWS).first();
    const fold = row.locator('.editor-check__actions .on-button[aria-expanded]');
    if ((await fold.count()) > 0 && (await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    const way = row.locator('.editor-check__actions .on-button--primary, .editor-check__link').first();
    if ((await way.count()) === 0) {
      fail(
        `check: the blocking row „${await row.locator('.editor-check__text span').textContent()}” leads nowhere`,
      );
      break;
    }
    await way.click();
    await frames(page);
    if ((await stageTab('rules').getAttribute('aria-selected')) !== 'true') {
      fail('check: the way to an emptied field does not open Reguły');
      break;
    }
    await keyboardStays(page, fail, 'check: a blocking row led to its rule');
    if (await page.evaluate(() => document.activeElement?.classList.contains('editor-trail__text')))
      fail('check: a blocking row led to its rule with the keyboard on the trail, not the field');
    const trail = (await page.locator('.editor-trail').textContent()) ?? '';
    if (!trail.includes('Sprawdzenie'))
      fail(`check: the trail reads „${trail}”, not the walk of Sprawdzenie`);
    if (tries === 0) await shot('check-way');
    const empty = page.locator('.editor-rule:visible [data-focus*=":slot:"][data-empty]').first();
    if ((await empty.count()) === 0) {
      fail('check: the rule a blocking row opened shows no empty field');
      break;
    }
    await empty.click();
    await page.locator('.editor-slot-menu:not([hidden]) .editor-choices__entry').first().click();
    fills += 1;
    await settled(page);
    const left = await page.evaluate(emptyFields);
    if (left !== emptied - fills)
      fail(`check: ${left} fields stay empty after ${fills} of ${emptied} were filled`);
    if (tries === 0) {
      // Closed, the trail leaves the keyboard on the stage it was on.
      await page.locator('.editor-trail__close').click();
      await keyboardStays(page, fail, 'check: the trail closed');
      await stageTab('check').click();
    } else {
      await page.locator('.editor-trail__way:visible', { hasText: 'Wróć do listy' }).click();
      if ((await stageTab('check').getAttribute('aria-selected')) !== 'true')
        fail('check: „Wróć do listy” does not lead back to Sprawdzenie');
      await keyboardStays(page, fail, 'check: back to the list');
    }
    await frames(page);
  }
  const fixed = await page.evaluate(counts);
  if (emptied <= MOST_FIXES) {
    if (fixed.blocks > 0) fail(`check: ${fixed.blocks} blocking rows stay after ${fills} fields were filled`);
    else if (before.blocks === 0) {
      const offered = await playDialog(page);
      if (offered.rows > 0 || !offered.title.includes('Zagraj na tej mapie'))
        fail(`check: once nothing blocks play „Zagraj” opens „${offered.title}” with ${offered.rows} rows`);
    }
  }
  await shot('check-fixed');

  // The pass leaves the map as it found it: the fills, then the deletion, taken back.
  for (let step = 0; step <= fills; step++) await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, seatListed, { seat, want: true })))
    fail(`check: undoing the fills and the deletion does not bring player ${seat} back`);
  await settled(page);
  await stageTab('check').click();
  await frames(page);
  const back = await page.evaluate(counts);
  if (back.blocks !== before.blocks)
    fail(`check: ${back.blocks} blocking rows after the undos, ${before.blocks} before`);
}
