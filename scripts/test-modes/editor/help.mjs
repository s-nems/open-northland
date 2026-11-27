// The help's part of the editor pass: F1 opens the help with the keyboard in it, its pages turn,
// Reguły opens it on how rules run, Esc gives the keyboard back to its button, „Otwórz Wiedzę” opens
// the game's Knowledge over the map, and „Pokaż wskazówki etapów” brings back the hint card of every
// side stage, which „Rozumiem” dismisses again for good.
import { holdsSoon, keyboardStays } from './steps.mjs';

/** Where the editor keeps the hint cards a viewer dismissed, and every stage that has one. */
const DISMISSED_KEY = 'open-northland.editor.dismissedHints';
const HINT_STAGES = ['terrain', 'objects', 'players', 'check'];
/** The help's pages, as their tabs read. */
const PAGES = ['Mysz i klawisze', 'Etapy', 'Mapy i gra', 'Jak działają reguły'];
/** The points „Jak działają reguły” teaches. */
const RULE_POINTS = 5;
/** Knowledge reads the game's content as it first opens; a loaded machine takes longer. */
const KNOWLEDGE_TIMEOUT_MS = 120_000;

/** Runs in the page before its scripts: a viewer who has read every hint card, so the pass's other
 *  steps meet none over the map. */
export function seedDismissedHints({ key, stages }) {
  try {
    window.localStorage.setItem(key, JSON.stringify(stages));
  } catch {
    // about:blank has no storage.
  }
}

/** `context` is a Playwright browser context. */
export function startWithHintsRead(context) {
  return context.addInitScript(seedDismissedHints, { key: DISMISSED_KEY, stages: HINT_STAGES });
}

const helpOpen = () => document.querySelector('.editor-help:not([hidden])') !== null;
const keyboardInHelp = () => document.activeElement?.closest('.editor-help') !== null;
const keyboardOnHelpButton = () => document.activeElement?.classList.contains('editor-top__help') === true;
const shownPage = () =>
  [...document.querySelectorAll('.editor-help__page')]
    .find((page) => !page.hidden)
    ?.getAttribute('aria-label') ?? null;
const hintShows = () => {
  const card = document.querySelector('.editor-hint');
  return card instanceof HTMLElement && !card.hidden && card.getBoundingClientRect().width > 0;
};
const knowledgeRead = () => document.querySelector('.kn-window:not([hidden]) .kn-head') !== null;
const dismissed = (key) => JSON.parse(window.localStorage.getItem(key) ?? '[]');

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
  await page.locator('.editor-help__ways button').nth(1).click();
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

  // „Pokaż wskazówki etapów” brings every side stage's card back; „Rozumiem” dismisses each for good.
  await page.keyboard.press('F1');
  await page.locator('.editor-help__ways button').first().click();
  await keyboardStays(page, fail, 'help: the hints shown again');
  if ((await page.evaluate(dismissed, DISMISSED_KEY)).length !== 0)
    fail('help: „Pokaż wskazówki etapów” keeps a card dismissed');
  if (await page.evaluate(hintShows)) fail('help: a wide stage shows a hint card');
  for (const stage of HINT_STAGES) {
    await stageTab(stage).click();
    if (!(await holdsSoon(page, hintShows))) {
      fail(`help: ${stage} shows no hint card after „Pokaż wskazówki etapów”`);
      continue;
    }
    if (stage === 'terrain') await shot('hint');
    await page.locator('.editor-hint__dismiss').click();
    if (await page.evaluate(hintShows)) fail(`help: „Rozumiem” leaves the hint card of ${stage}`);
    await keyboardStays(page, fail, `help: the hint card of ${stage} dismissed`);
    if (!(await page.evaluate(dismissed, DISMISSED_KEY)).includes(stage))
      fail(`help: the dismissal of ${stage}'s hint card is not kept`);
  }
  await stageTab('terrain').click();
}
