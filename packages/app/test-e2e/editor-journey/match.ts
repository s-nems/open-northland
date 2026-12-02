import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { assertDraws, OPEN_TIMEOUT_MS } from './page.js';

/** Ticks the match must run past the first one read before the journey calls it running. */
const RUNNING_TICKS = 20;
const TICK_POLL_MS = 250;
/** Esc presses for the pause menu: the first may close the opening briefing. */
const MENU_TRIES = 6;
/** How long a press waits for the pause menu before the next one, ample on a loaded machine. */
const MENU_SHOWS_MS = 5_000;

/** Waits until the match took the menu's place, its address naming the map, its world has run a few
 *  ticks and it draws: the match boots behind the menu, its world running before the menu leaves. */
export async function runs(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      new URLSearchParams(window.location.search).has('map') &&
      document.querySelector('.main-menu__lobby') === null &&
      document.querySelector('.boot-card') === null &&
      window.__opennorthland !== undefined,
    null,
    { timeout: OPEN_TIMEOUT_MS },
  );
  const read = () =>
    page.evaluate(async () => {
      const perf = await window.__opennorthland?.perf();
      return { tick: perf?.tick ?? 0, paused: perf?.paused ?? true };
    });
  const tick = async () => (await read()).tick;
  // The map's opening briefing holds the match until the player closes it.
  if ((await read()).paused) await page.keyboard.press('Escape');
  const least = (await tick()) + RUNNING_TICKS;
  const until = Date.now() + OPEN_TIMEOUT_MS;
  while ((await tick()) < least) {
    assert.ok(Date.now() < until, `the match does not run ${RUNNING_TICKS} ticks`);
    await page.waitForTimeout(TICK_POLL_MS);
  }
  await assertDraws(page, 'the match');
}

/** Opens the match's pause menu. Each Esc is pressed only once the one before had its time to show the
 *  menu: a press while a slow machine still opens it would close it again. */
export async function openPauseMenu(page: Page): Promise<void> {
  const menu = page.locator('.on-system-menu');
  for (let tries = 0; tries < MENU_TRIES && !(await menu.isVisible()); tries++) {
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'visible', timeout: MENU_SHOWS_MS }).catch(() => undefined);
  }
}
