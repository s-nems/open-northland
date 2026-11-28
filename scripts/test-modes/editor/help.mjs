// The help's part of the editor pass: F1 opens the help with the keyboard in it, its pages turn,
// Reguły opens it on how rules run, Esc gives the keyboard back to its button, and „Otwórz Wiedzę”
// opens the game's Knowledge over the map.
import { holdsSoon, keyboardStays } from './steps.mjs';

/** The help's pages, as their tabs read. */
const PAGES = ['Mysz i klawisze', 'Etapy', 'Mapy i gra', 'Jak działają reguły'];
/** The points „Jak działają reguły” teaches. */
const RULE_POINTS = 5;
/** Knowledge reads the game's content as it first opens; a loaded machine takes longer. */
const KNOWLEDGE_TIMEOUT_MS = 120_000;

const helpOpen = () => document.querySelector('.editor-help:not([hidden])') !== null;
const keyboardInHelp = () => document.activeElement?.closest('.editor-help') !== null;
const keyboardOnHelpButton = () => document.activeElement?.classList.contains('editor-top__help') === true;
const shownPage = () =>
  [...document.querySelectorAll('.editor-help__page')]
    .find((page) => !page.hidden)
    ?.getAttribute('aria-label') ?? null;
const knowledgeRead = () => document.querySelector('.kn-window:not([hidden]) .kn-head') !== null;

export async function passHelp({ page, fail, shot, stageTab }) {
  await stageTab('terrain').click();
  await page.keyboard.press('F1');
  if (!(await holdsSoon(page, helpOpen))) {
    fail('help: F1 does not open the help');
    return;
  }
  if (!(await page.evaluate(keyboardInHelp))) fail('help: the help does not take the keyboard as it opens');
  const tabs = page.locator('.editor-help [role="tab"]');
  if ((await tabs.allTextContents()).join('|') !== PAGES.join('|'))
    fail(`help: the pages are not ${PAGES.join(', ')}`);
  if ((await page.evaluate(shownPage)) !== PAGES[0])
    fail('help: on Teren it does not open on the mouse and keys');
  await shot('help');
  for (const [at, name] of PAGES.entries()) {
    await tabs.nth(at).click();
    if ((await page.evaluate(shownPage)) !== name) fail(`help: the tab „${name}” does not show its page`);
  }
  await page.keyboard.press('Escape');
  if (await page.evaluate(helpOpen)) fail('help: Esc does not close the help');
  if (!(await page.evaluate(keyboardOnHelpButton)))
    fail('help: Esc does not give the keyboard back to its button');

  // On Reguły the help opens on how rules run.
  await stageTab('rules').click();
  await page.keyboard.press('F1');
  if ((await page.evaluate(shownPage)) !== PAGES[3])
    fail('help: on Reguły it does not open on how rules run');
  if ((await page.locator('.editor-help__page:not([hidden]) li').count()) !== RULE_POINTS)
    fail(`help: how rules run does not teach its ${RULE_POINTS} points`);
  await shot('help-rules');

  // „Otwórz Wiedzę”: the game's Knowledge over the map; Esc closes it back to the help's button.
  await page.locator('.editor-help__ways').getByRole('button', { name: 'Otwórz Wiedzę' }).click();
  const read = await page.waitForFunction(knowledgeRead, null, { timeout: KNOWLEDGE_TIMEOUT_MS }).then(
    () => true,
    () => false,
  );
  if (!read) fail('help: „Otwórz Wiedzę” does not open Knowledge with the game read');
  await keyboardStays(page, fail, 'help: Knowledge opened');
  await page.keyboard.press('Escape');
  if (await page.locator('.kn-window').isVisible()) fail('help: Esc does not close Knowledge');
  if (!(await page.evaluate(keyboardOnHelpButton)))
    fail('help: closed Knowledge does not give the keyboard back');
  await stageTab('terrain').click();
}
