// The Reguły stage's part of the editor pass: the rule list, the other tabs, every add-on form, a
// rule's mark on its place, and a rule's new name undone and redone.
import { boxOf, frames, markPixelsNear, pointOfNode, positionAt } from './page.mjs';
import { CHANGED_SUFFIX, holdsSoon, keyboardStays, SETTLE_FRAMES, undoRedo } from './steps.mjs';

const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'];
/** How far from its node a mark's diamond is looked for, and the least of its pixels that counts. */
const MARK_RADIUS_PX = 12;
const MIN_MARK_PIXELS = 6;
/** The opened rule's slots the pass tries for one whose list has an entry chosen. */
const SLOTS_TRIED = 8;
/** The entries a slot's list keeps in view however short its room (slots.css). */
const SLOT_LIST_ROWS = 5;

/** Whether the map holds rule `id` named `label`, as `want` says, and the rule's open name field shows
 *  the name the map holds. */
export const ruleNamed = ({ id, label, want }) => {
  const held = window.__opennorthlandEditor.model.main.script.folders
    .flatMap((folder) => folder.rules)
    .find((rule) => rule.id === id)?.label;
  const field = [...document.querySelectorAll('.editor-rule__name')].find(
    (node) => node.offsetParent !== null,
  );
  return (held === label) === want && field?.value === held;
};

export async function passRules(pass) {
  const { page, result, fail, shot, stageTab, innerTab, facts } = pass;
  const openedAt = Date.now();
  await stageTab('rules').click();
  await page.locator('.editor-rules__row').first().waitFor();
  result.stageMs.rules = Date.now() - openedAt;
  // „Zmień w Regułach” of the Gracze stage left the list filtered to the rules that end the match.
  const clear = page.locator('.editor-rules__countactions .editor-rules__link:visible');
  if ((await clear.count()) === 1) await clear.click();
  const listed = (await page.locator('.editor-rules__summary').textContent()) ?? '';
  if (!listed.startsWith(String(facts.rules)))
    fail(`rules: the list says „${listed}” of ${facts.rules} rules`);
  await shot('rules');
  await passRowTip(pass);
  await passSearch(pass);
  await passFolders(pass);
  await passEnding(pass);
  await passEndingChoice(pass);
  await passRecipe(pass);
  await passAttitudeRecipe(pass);

  // The map pane shows the marks; a narrow window opens with it hidden.
  if ((await boxOf(page, '.editor-view')) === null) await page.keyboard.press('m');
  const pane = await boxOf(page, '.editor-view');
  if (pane === null) {
    fail('rules: the map pane does not open');
    return;
  }
  const at = await positionAt(page, pane.x + pane.width / 2, pane.y + pane.height / 2);
  if (typeof at === 'string') fail(`rules: „Pozycja” reads „${at}” over the map pane`);

  // The other tabs list what the map holds; the first group and signal chosen show on the map.
  const groups = await page.locator('.editor-rules .editor-tabs .on-tab .on-tab__count').nth(2).textContent();
  if (Number(groups) !== facts.groups) fail(`rules: „Grupy” counts ${groups} of ${facts.groups}`);
  for (const tab of ['groups', 'signals']) {
    await innerTab('.editor-rules', RULES_TABS, tab).click();
    const first = page.locator('.editor-things__row:visible').first();
    if ((await first.count()) > 0) await first.click();
    await frames(page);
    await shot(`rules-${tab}`);
  }
  await passAddons(pass);
  await passRuleMarks(pass, pane);
  await passGoals(pass);
  await passFlip(pass);
}

/** Whether a tooltip on the page shows `text`. */
const tipShows = (text) =>
  [...document.body.children].some((node) => node.textContent === text && node.checkVisibility());

/** UI.md "Rule list": the pointer resting on a rule's row shows its whole sentence. */
async function passRowTip({ page, fail }) {
  const row = page.locator('.editor-rules__row').first();
  const sentence = await row.getAttribute('aria-description');
  const box = await row.boundingBox();
  if (sentence === null || box === null) {
    fail('rules: the first rule row has no sentence to show');
    return;
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  if (!(await holdsSoon(page, tipShows, sentence)))
    fail('rules: a rule row shows no tooltip with its sentence');
  await page.mouse.move(box.x + box.width / 2, box.y - box.height);
}

/** The first „gracz n” a rule's sentence holds, or null. */
const seatPhrase = () => {
  for (const row of document.querySelectorAll('.editor-rules__row')) {
    const found = /gracz \d+/.exec(row.getAttribute('aria-description') ?? '');
    if (found !== null) return found[0];
  }
  return null;
};

/** A seat named in the search finds the rules that name it whichever form of its name it takes, and
 *  every row it leaves marks the seat where its sentence names it. */
async function passSearch({ page, fail, shot }) {
  const phrase = await page.evaluate(seatPhrase);
  if (phrase === null) return;
  const seat = phrase.replace('gracz ', '');
  const search = page.locator('.editor-rules__tools input[type="search"]');
  const rowsFor = async (query) => {
    await search.fill(query);
    await frames(page);
    return page.locator('.editor-rules__row').count();
  };
  const counts = [await rowsFor(`gracza ${seat}`), await rowsFor(phrase)];
  if (counts[0] !== counts[1])
    fail(`rules: „gracza ${seat}” finds ${counts[0]} rules and „${phrase}” ${counts[1]}`);
  const marks = await page
    .locator('.editor-rules__row')
    .evaluateAll((rows) => rows.map((row) => row.querySelector('mark')?.textContent ?? null));
  const unmarked = marks.filter((mark) => mark === null || !mark.startsWith(`${seat} `)).length;
  if (marks.length === 0 || unmarked > 0)
    fail(`rules: the search „${phrase}” leaves ${marks.length} rows, ${unmarked} without the seat marked`);
  await shot('rules-search');
  await search.fill('');
  // Esc leaves the empty field for the list.
  await search.press('Escape');
}

/** The list of the slot popover open shows at least {@link SLOT_LIST_ROWS} of its entries. */
async function slotListRoom({ page, fail, shot }) {
  const open = '.editor-slot-menu:not([hidden])';
  const count = await page.locator(`${open} .editor-choices__entry`).count();
  const list = await boxOf(page, `${open} .editor-choices__list`);
  const entry = await boxOf(page, `${open} .editor-choices__entry`);
  if (list === null || entry === null) return;
  const shown = Math.floor((list.height + 1) / entry.height);
  if (shown < Math.min(count, SLOT_LIST_ROWS))
    fail(`rules: a slot's list shows ${shown} of its ${count} entries`);
  // The popover keeps inside the opened rule's column, the map shown or not.
  const popover = await boxOf(page, open);
  const column = await boxOf(page, '.editor-rules__right');
  if (popover !== null && column !== null) {
    const out = Math.max(column.x - popover.x, popover.x + popover.width - (column.x + column.width));
    if (out > 1) fail(`rules: a slot's popover stands ${Math.round(out)} px out of the rule's column`);
  }
  await shot('rules-slot-list');
}

/** The labels of the main map's folders. */
const folderLabels = () =>
  window.__opennorthlandEditor.model.main.script.folders.map((folder) => folder.label ?? null);

/** „Nowy folder” puts the keyboard in the new folder's name, Enter names it, and two undos take both
 *  steps back. */
async function passFolders({ page, fail, shot }) {
  const before = JSON.stringify(await page.evaluate(folderLabels));
  await page.locator('.editor-rules__tools .on-button', { hasText: 'Nowy folder' }).click();
  const field = page.locator('.editor-rules__folder-field');
  if (!(await field.evaluate((node) => node === document.activeElement).catch(() => false))) {
    fail('rules: „Nowy folder” does not put the keyboard in its name');
    return;
  }
  await field.fill(`Folder${CHANGED_SUFFIX}`);
  await field.press('Enter');
  const labels = await page.evaluate(folderLabels);
  if (labels.at(-1) !== `Folder${CHANGED_SUFFIX}`) fail(`rules: the new folder is named „${labels.at(-1)}”`);
  await shot('rules-folder');
  await keyboardStays(page, fail, 'rules: a folder named');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  if (JSON.stringify(await page.evaluate(folderLabels)) !== before)
    fail('rules: undoing the new folder and its name leaves the folders changed');
}

/** How the map's match ends and how many of its rules give a win or a defeat. */
const endingOf = () => {
  const { model } = window.__opennorthlandEditor;
  const verdicts = new Set(['MissionWon', 'MissionFailed']);
  const rules = model.main.script.folders.flatMap((folder) => folder.rules);
  return {
    choice: model.meta.ending.choice,
    verdicts: rules.filter((rule) => rule.actions.some((line) => verdicts.has(line.op))).length,
  };
};

/** While the map's own rules end the match, the line over the tabs counts the rules that give a win or
 *  a defeat and „Pokaż je” lists exactly those. */
async function passEnding({ page, fail, shot }) {
  const { choice, verdicts } = await page.evaluate(endingOf);
  if (choice !== 'ownRules' || verdicts === 0) return;
  const show = page.locator('.editor-rules__ending .editor-rules__link:visible');
  if ((await show.count()) === 0) {
    fail(`rules: the ending line offers no „Pokaż je” for the ${verdicts} rules that end the match`);
    return;
  }
  await show.click();
  const listed = (await page.locator('.editor-rules__summary').textContent()) ?? '';
  if (!listed.includes(` ${verdicts} `)) fail(`rules: „Pokaż je” lists „${listed}” of ${verdicts} rules`);
  await shot('rules-ending');
  await page.locator('.editor-rules__countactions .editor-rules__link:visible').last().click();
}

/** The main map's ending and the folders and goal table rows it stands on. */
const endingState = () => {
  const { model } = window.__opennorthlandEditor;
  const { script } = model.main;
  return JSON.stringify({
    ending: model.meta.ending,
    folders: script.folders.length,
    goals: script.goals ?? [],
  });
};
/** Picks the choice of the dropdown keyed `key` whose label starts with `label`. */
async function pickChoice(page, key, label) {
  await page.locator(`[data-key="${key}"]`).click();
  await page
    .locator(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`, { hasText: label })
    .first()
    .click();
}
/** The labels of the main map's ending choices, as the Gracze stage words them. */
const ENDING_LABELS = {
  eliminate: { skirmish: 'Ostatni na mapie', scenario: 'Pokonanie rywali' },
  goods: 'Towary',
  inhabitants: 'Mieszkańcy',
  soldiers: 'Mieszkańcy',
  timeLimit: 'Limit czasu',
  ownRules: 'Własne reguły',
};

/** „Jak kończy się gra” takes another choice, which writes what it writes as one step and opens its
 *  detail, and the choice the map had back, which leaves the ending, its folders and rows as they were. */
async function passEndingChoice({ page, fail, shot }) {
  const kind = await page.evaluate(() => window.__opennorthlandEditor.model.meta.kind);
  const before = await page.evaluate(endingState);
  const { choice } = JSON.parse(before).ending;
  const back = choice === 'eliminate' ? ENDING_LABELS.eliminate[kind] : ENDING_LABELS[choice];
  const other =
    kind === 'scenario' && choice !== 'timeLimit'
      ? 'Limit czasu'
      : choice === 'goods'
        ? 'Mieszkańcy'
        : 'Towary';
  await pickChoice(page, 'ending.choice', other);
  const changed = await page.evaluate(endingState);
  if (changed === before) fail(`rules: choosing „${other}” leaves how the match ends as it was`);
  if ((await page.locator('.editor-rules__ending-detail:visible').count()) === 0)
    fail(`rules: choosing „${other}” does not open the ending's detail`);
  await shot('rules-ending-choice');
  await keyboardStays(page, fail, 'rules: an ending chosen');
  await pickChoice(page, 'ending.choice', back);
  const after = await page.evaluate(endingState);
  if (after !== before) fail(`rules: choosing „${back}” again leaves ${after} for ${before}`);
}

/** Takes the main map's first briefing page away, as another stage would, or puts `held` back. */
const swapPages = (held) => {
  const { model } = window.__opennorthlandEditor;
  const { briefing } = model.main;
  const next = held ?? { ...briefing, pages: briefing.pages.slice(1) };
  model.setDocument(null, 'briefing', next, ['texts']);
  return held === null ? briefing : null;
};

/** A page the form holds that leaves the map reads as not chosen: „Utwórz reguły” waits and says so, so
 *  no rule names it; back on the map, the form takes it again. */
async function passGonePage({ page, fail }) {
  const first = await page.evaluate(() => window.__opennorthlandEditor.model.main.briefing.pages[0]?.label);
  if (first === undefined) return;
  await pickChoice(page, 'recipe.opening.page', first);
  const held = await page.evaluateHandle(swapPages, null);
  const waits = await page.locator('.editor-recipe__create').getAttribute('aria-disabled');
  const said = (await page.locator('.editor-recipe__missing').textContent()) ?? '';
  if (waits !== 'true' || !said.includes('strona odprawy'))
    fail(
      `rules: a page gone from the map leaves „Utwórz reguły” ${waits === 'true' ? 'waiting' : 'open'} with „${said}”`,
    );
  await page.evaluate(swapPages, held);
}

/** The count of the main map's rules. */
const ruleCount = () =>
  window.__opennorthlandEditor.model.main.script.folders.reduce(
    (count, folder) => count + folder.rules.length,
    0,
  );
/** Whether the map holds `count` rules, as `want` says. */
const holdsRules = ({ count, want }) =>
  (window.__opennorthlandEditor.model.main.script.folders.reduce(
    (all, folder) => all + folder.rules.length,
    0,
  ) ===
    count) ===
  want;

/** „Gotowe reguły” writes „Odprawa na start” from its form as one step: its rule opens in the list, and an
 *  undo and a redo take it back and forth. The pass saves the map with it. */
async function passRecipe(pass) {
  const { page, fail, shot } = pass;
  const before = await page.evaluate(ruleCount);
  await page.locator('.editor-rules__tools .on-button', { hasText: 'Gotowe reguły' }).click();
  if ((await page.locator('.editor-recipes__card:visible').count()) === 0) {
    fail('rules: „Gotowe reguły” shows no recipes');
    return;
  }
  await shot('rules-recipes');
  await page.locator('.editor-recipes__card[data-recipe="opening"]').click();
  await passGonePage(pass);
  await pickChoice(page, 'recipe.opening.page', 'Nowa strona odprawy');
  await page.locator('[data-key="recipe.opening.page.body"]').fill(`Odprawa${CHANGED_SUFFIX}`);
  if ((await page.locator('.editor-recipe__preview li:visible').count()) !== 1)
    fail('rules: „Odprawa na start” previews no rule');
  await shot('rules-recipe-form');
  await page.locator('.editor-recipe__create').click();
  if (!(await holdsSoon(page, holdsRules, { count: before + 1, want: true }))) {
    fail('rules: „Utwórz reguły” wrote no rule');
    return;
  }
  const row = page.locator('.editor-rules__row[aria-current="true"]');
  if (((await row.textContent()) ?? '').includes('Odprawa na start') === false)
    fail('rules: the rule the recipe wrote does not open in the list');
  await keyboardStays(page, fail, 'rules: a recipe written');
  await shot('rules-recipe-made');
  await undoRedo(pass, 'rules: a recipe', 'rules', holdsRules, { count: before + 1 });
  // The recipe's new page stays with its rule, and „Odprawy” lists it.
  pass.facts.pages += 1;
}

/** „Zmiana stosunku” writes its rule between two seats of the map with its form's defaults as one step,
 *  and an undo and a redo take it back and forth; a map of fewer than two seats asks for players first. */
async function passAttitudeRecipe(pass) {
  const { page, fail, shot } = pass;
  const before = await page.evaluate(ruleCount);
  await page.locator('.editor-rules__tools .on-button', { hasText: 'Gotowe reguły' }).click();
  await page.locator('.editor-recipes__card[data-recipe="attitude"]').click();
  if ((await page.locator('.editor-recipe__players:visible').count()) > 0) return;
  if ((await page.locator('.editor-recipe__preview li:visible').count()) !== 1)
    fail('rules: „Zmiana stosunku” previews no rule with its defaults');
  await shot('rules-recipe-attitude');
  await page.locator('.editor-recipe__create').click();
  if (!(await holdsSoon(page, holdsRules, { count: before + 1, want: true }))) {
    fail('rules: „Zmiana stosunku” wrote no rule');
    return;
  }
  await keyboardStays(page, fail, 'rules: the attitude recipe written');
  await undoRedo(pass, 'rules: the attitude recipe', 'rules', holdsRules, { count: before + 1 });
}

/** The numbers of the first rule shown in the mission objectives without a text and of the first whose
 *  text starts with „@”, null for none. */
const goalRules = () => {
  const { model } = window.__opennorthlandEditor;
  const rules = model.main.script.folders.flatMap((folder) => folder.rules);
  const text = (rule) =>
    rule.goalText === undefined ? '' : (model.main.strings.texts[rule.goalText]?.[model.meta.language] ?? '');
  const number = (found) => (found < 0 ? null : found + 1);
  return {
    blank: number(rules.findIndex((rule) => rule.visible && rule.goalText === undefined)),
    marked: number(rules.findIndex((rule) => text(rule).trim().startsWith('@'))),
  };
};

/** A rule shown in the mission objectives without a text says the player sees nothing of it, and one
 *  whose text starts with „@” says how the game prints it. */
async function passGoals({ page, fail, shot }) {
  const { blank, marked } = await page.evaluate(goalRules);
  const search = page.locator('.editor-rules__tools input[type="search"]');
  for (const [number, selector, what] of [
    [blank, '.editor-rule__goalwarning', 'an objective without a text'],
    [marked, '.editor-rule__goaltext .editor-note:has-text("@")', 'an objective text led by „@”'],
  ]) {
    if (number === null) continue;
    await search.fill(`#${number}`);
    await page.locator('.editor-rules__row').first().click();
    if ((await page.locator(`${selector}:visible`).count()) === 0)
      fail(`rules: rule #${number} does not explain ${what}`);
    await shot(`rules-goal-${number}`);
  }
  await search.fill('');
  await search.press('Escape');
}

/** The number of the first rule with a briefing page shown, whose line flips whether the book opens
 *  on it, and that line's replay flag; null without one. */
const briefingRule = () => {
  const rules = window.__opennorthlandEditor.model.main.script.folders.flatMap((folder) => folder.rules);
  for (const [at, rule] of rules.entries()) {
    const line = rule.actions.findIndex((action) => action.op === 'PlayCutscene');
    if (line >= 0) return { number: at + 1, id: rule.id, line, replay: rules[at].actions[line].replay };
  }
  return null;
};
/** Whether line `line` of rule `id` holds the replay flag `replay`. */
const replayHolds = ({ id, line, replay }) =>
  window.__opennorthlandEditor.model.main.script.folders
    .flatMap((folder) => folder.rules)
    .find((rule) => rule.id === id)?.actions[line]?.replay === replay;

/** A flip chip names what it switches to, and its press says how the line reads now. */
async function passFlip({ page, fail, shot }) {
  const found = await page.evaluate(briefingRule);
  if (found === null) return;
  const search = page.locator('.editor-rules__tools input[type="search"]');
  await search.fill(`#${found.number}`);
  await page.locator('.editor-rules__row').first().click();
  const chip = page.locator(`[data-focus="actions:${found.line}:flip:replay"]`);
  const label = ((await chip.textContent()) ?? '').trim();
  if (label === '' || label === 'zamień')
    fail(`rules: the flip chip of rule #${found.number} reads „${label}”`);
  await chip.click();
  const toast = ((await page.locator('.editor-toast').last().textContent()) ?? '').trim();
  if (!toast.startsWith('Linia brzmi teraz')) fail(`rules: a flip says „${toast}”`);
  await shot('rules-flip');
  await page.keyboard.press('Control+z');
  if (!(await holdsSoon(page, replayHolds, found))) fail('rules: undoing a flip leaves the line flipped');
  await search.fill('');
  await search.press('Escape');
}

/** Every add-on of „Dodatki” opens its form. */
async function passAddons({ page, fail, shot, innerTab }) {
  await innerTab('.editor-rules', RULES_TABS, 'addons').click();
  const rows = page.locator('.editor-addons__row');
  const count = await rows.count();
  if (count === 0) fail('rules: „Dodatki” lists no add-on');
  for (let index = 0; index < count; index++) {
    await rows.nth(index).click();
    await frames(page);
    const form = ((await page.locator('.editor-addons__detail').textContent()) ?? '').trim();
    if (form === '') fail(`rules: add-on ${index + 1} of „Dodatki” opens no form`);
    await shot(`rules-addon-${index + 1}`);
  }
}

/** „Miejsca” is one list that takes the column's height, and its search finds a place by where it
 *  lies; the place chosen comes into view; the rule that names it, opened, draws its mark on that node;
 *  and the rule's new name is one step. */
async function passRuleMarks(pass, pane) {
  const { page, fail, shot, innerTab, facts } = pass;
  const marked = facts.marked;
  if (marked === null) return;
  await innerTab('.editor-rules', RULES_TABS, 'places').click();
  const column = await boxOf(page, '.editor-rules__left');
  const list = await boxOf(page, '.editor-things__scroll:visible');
  if (column === null || list === null || list.height < column.height / 2)
    fail(
      `rules: „Miejsca” lists in ${Math.round(list?.height ?? 0)} px of a ${Math.round(column?.height ?? 0)} px column`,
    );
  const placeSearch = page.locator('.editor-things:visible input[type="search"]');
  await placeSearch.fill(`${marked.place.hx}, ${marked.place.hy}`);
  const placeRow = page.locator(`.editor-things__row[data-id="${marked.place.id}"]`);
  if ((await placeRow.count()) === 0) {
    fail(`rules: the search of „Miejsca” does not find ${marked.place.hx}, ${marked.place.hy}`);
    return;
  }
  await shot('rules-places-search');
  await placeRow.click();
  await placeSearch.fill('');
  await frames(page, SETTLE_FRAMES);
  await innerTab('.editor-rules', RULES_TABS, 'rules').click();
  await frames(page, SETTLE_FRAMES);
  const before = await page.screenshot({ clip: pane });
  await frames(page, SETTLE_FRAMES);
  const beforeAgain = await page.screenshot({ clip: pane });
  const search = page.locator('.editor-rules__tools input[type="search"]');
  await search.fill(`#${marked.number}`);
  await page.locator(`.editor-rules__row[data-rule="${marked.id}"]`).click();
  const name = page.locator('.editor-rule__name:visible');
  await name.waitFor();
  await frames(page, SETTLE_FRAMES);
  const after = await page.screenshot({ clip: pane });
  await shot('rules-opened');
  const node = { hx: marked.place.hx, hy: marked.place.hy };
  const point = await pointOfNode(page, pane, node);
  if (point === null)
    fail(`rules: place ${marked.place.id} at ${node.hx}, ${node.hy} is not under the map pane`);
  else if (
    (await markPixelsNear(page, [before, beforeAgain], after, pane, point, MARK_RADIUS_PX)) < MIN_MARK_PIXELS
  )
    fail(`rules: rule #${marked.number} draws no mark at its place ${marked.place.id}`);

  const original = await name.inputValue();
  pass.renamed = { id: marked.id, label: `${original}${CHANGED_SUFFIX}`, original };
  await name.fill(pass.renamed.label);
  await name.press('Enter');
  if (!(await holdsSoon(page, ruleNamed, { ...pass.renamed, want: true })))
    fail('rules: the typed rule name does not reach the map');
  await undoRedo(pass, 'rules: the rule name', 'rules', ruleNamed, pass.renamed);

  // A slot's entry chosen again is no step: the name stays the next undo.
  const slots = page.locator('.editor-rule:visible [data-focus*=":slot:"]');
  for (let at = 0; at < Math.min(await slots.count(), SLOTS_TRIED); at++) {
    await slots.nth(at).click();
    const chosen = page.locator(
      '.editor-slot-menu:not([hidden]) .editor-choices__entry[aria-pressed="true"]',
    );
    if ((await chosen.count()) === 0) {
      await page.keyboard.press('Escape');
      continue;
    }
    await slotListRoom(pass);
    // A filled slot is named by what it is as well as by what it holds: „grupa: 81”.
    const named = (await slots.nth(at).getAttribute('aria-label')) ?? '';
    if (!named.includes(': ')) fail(`rules: a slot is named „${named}”, not by what it is`);
    await chosen.first().click();
    const next = await page.evaluate(() => window.__opennorthlandEditor.history.nextUndo?.name.key);
    if (next !== 'rules.steps.label') fail(`rules: choosing a slot's entry again made the step ${next}`);
    break;
  }
  await passUsesTrail(pass, marked.number);
  await search.fill('');
}

/** The open rule's „Używa:” link opens what it names on its tab and leaves a trail whose way back
 *  opens the rule again. */
async function passUsesTrail({ page, fail, shot, renamed }, number) {
  // The links of „Używa:” name a place or a group; those of the rules start with their number.
  const link = page.locator('.editor-rule__links .editor-link:visible').filter({ hasNotText: /^#/ }).first();
  if ((await link.count()) === 0) {
    fail(`rules: rule #${number} offers no „Używa:” link`);
    return;
  }
  await link.click();
  const way = page.locator('.editor-trail__way:visible').last();
  if (!((await way.textContent()) ?? '').includes(`#${number}`)) {
    fail(`rules: the „Używa:” link of rule #${number} leaves no trail back to it`);
    return;
  }
  await shot('rules-uses-trail');
  await way.click();
  if (!(await holdsSoon(page, ruleNamed, { ...renamed, want: true })))
    fail(`rules: the trail does not lead back to rule #${number}`);
  await keyboardStays(page, fail, 'rules: the trail led back to the rule');
}
