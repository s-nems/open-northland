// @vitest-environment jsdom

import { commitPlayersEdit, moveTask, planEdit, removeTask } from '@open-northland/editor/players';
import { commitTextEdit, renamePage } from '@open-northland/editor/texts';
import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { FLOW_METRICS } from '../../../../../src/editor/stages/rules/flow/layout.js';
import {
  FLOW_SCALE,
  NATURAL_SCALE,
  steppedScale,
} from '../../../../../src/editor/stages/rules/flow/scale.js';
import {
  buttonNamed,
  click,
  fakePlanGuest,
  flowScale,
  key,
  movePointer,
  openRulesStage as open,
  resetFlowView,
  ruleRow as row,
  rulesOf,
  searchRules,
  showFlowLevel,
  stubRulesLayout,
  twoPlansScript,
  unzoomFlow,
  VIEW_HEIGHT,
  zoomFlow,
} from '../../../support/rules-stage.js';

/** Wide enough for the fixture's every column. */
const VIEW_WIDTH = 1200;

beforeEach(() => {
  stubRulesLayout();
  // jsdom draws no canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW_WIDTH);
  // An opened plan's card scrolls into view.
  HTMLElement.prototype.scrollTo = () => {};
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const flowWindow = () => document.querySelector<HTMLElement>('.editor-flow-window');
const card = (rule: string) => document.querySelector<HTMLElement>(`.editor-flow__card[data-rule="${rule}"]`);
const shownRules = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-flow__card')].map((each) => each.dataset.rule).sort();
const dimRules = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-flow__card.is-dim')]
    .map((each) => each.dataset.rule)
    .sort();
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const backMarks = (kind: string) =>
  document.querySelectorAll(`.editor-flow__back[data-kind="${kind}"]`).length;
/** A script whose one folder holds `count` rules, all on at the start: one long column. */
function longColumn(count: number) {
  const rules = Array.from({ length: count }, (_, at) => ({
    id: `r${at + 1}`,
    active: true,
    require: 'all',
    conditions: [],
    actions: [],
  }));
  return ScriptSchema.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] });
}
const planCard = (seat: number) =>
  document.querySelector<HTMLElement>(`.editor-flow__plan[data-plan="${seat}"]`);
/** The seats whose plan cards show as the plan the pane holds. */
const markedPlans = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-flow__plan[aria-current="true"]')].map(
    (each) => each.dataset.plan,
  );
/** „Przebieg” opened at full cards at their natural size, which most of these tests read. */
function openCards(): HTMLButtonElement {
  const press = buttonNamed('Przebieg');
  click(press);
  unzoomFlow();
  showFlowLevel('full');
  return press;
}

describe('the „Przebieg” window', () => {
  it('shows the script in columns, opens a rule clicked on its card and follows the list', async () => {
    const { history } = await open();
    const press = buttonNamed('Przebieg');
    click(press);
    expect(flowWindow()?.hidden).toBe(false);
    expect(press.getAttribute('aria-pressed')).toBe('true');
    // The window first opens at the rows level, names alone.
    expect(document.querySelector('.editor-flow')?.getAttribute('data-level')).toBe('compact');
    showFlowLevel('full');
    // Every step column between the named ones is headed by its step's number alone.
    expect([...document.querySelectorAll('.editor-flow__heading')].map((head) => head.textContent)).toEqual([
      'Od początku',
      '2',
      '3',
      'Plany komputera',
    ]);
    // r1 switches r2 on and r2 switches r3 on: two arrows; r3 waited for by r4 runs back, a mark on each.
    expect(document.querySelectorAll('.editor-flow__arrow:not([data-kind="plan"])')).toHaveLength(2);
    expect(backMarks('waits')).toBe(2);
    expect(card('r5')?.querySelector('.editor-flow__loop')).not.toBeNull();

    const step = history.nextUndo;
    click(card('r3') as HTMLElement);
    expect(row(3).getAttribute('aria-current')).toBe('true');
    expect(card('r3')?.getAttribute('aria-current')).toBe('true');
    click(row(1));
    expect(card('r1')?.getAttribute('aria-current')).toBe('true');
    expect(card('r3')?.hasAttribute('aria-current')).toBe(false);

    // A new rule, on at the start, stands open in the first column at once; its undo takes it away.
    const cards = () => document.querySelectorAll('.editor-flow__card').length;
    const before = cards();
    click(buttonNamed('Dodaj regułę'));
    expect(cards()).toBe(before + 1);
    expect(document.querySelector('.editor-flow__card[aria-current="true"]')?.getAttribute('data-rule')).toBe(
      'r6',
    );
    history.undo();
    expect(cards()).toBe(before);
    expect(history.nextUndo).toBe(step);

    // Esc closes the pane a card opened, then the window, giving the keyboard back to „Przebieg”.
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane');
    key(card('r1') as HTMLElement, { key: 'Escape' });
    expect([pane?.hidden, flowWindow()?.hidden]).toEqual([true, false]);
    key(card('r1') as HTMLElement, { key: 'Escape' });
    expect(flowWindow()?.hidden).toBe(true);
    expect(document.activeElement).toBe(press);
    expect(press.getAttribute('aria-pressed')).toBe('false');
  });

  it('draws the links that switch rules off only while „wyłączenia” is on', async () => {
    await open();
    const press = openCards();
    expect(backMarks('off')).toBe(0);
    const toggle = buttonNamed('wyłączenia');
    click(toggle);
    // r3 switches r2 off, back to its column.
    expect(backMarks('off')).toBe(2);
    click(toggle);
    expect(backMarks('off')).toBe(0);
    click(press);
    expect(flowWindow()?.hidden).toBe(true);
  });

  it('lights a hovered card, its links and the rules at their other ends', async () => {
    await open();
    const press = openCards();
    // The window opened under a pointer that has not moved lights nothing.
    (card('r2') as HTMLElement).dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    expect(document.querySelectorAll('.editor-flow__card.is-lit')).toHaveLength(0);
    movePointer(card('r2') as HTMLElement);
    const lit = [...document.querySelectorAll<HTMLElement>('.editor-flow__card.is-lit')].map(
      (each) => each.dataset.rule,
    );
    expect(lit.sort()).toEqual(['r1', 'r2', 'r3']);
    // Its two links among the rules and its signal into seat 1's plan.
    expect(document.querySelectorAll('.editor-flow__arrow.is-lit')).toHaveLength(3);
    expect(document.querySelector('.editor-flow__plan-row')?.classList.contains('is-lit')).toBe(true);
    // r3's stub of the link r4 waits on lights r4 and the stub at its other end, which names its kind.
    const stub = card('r3')?.querySelector('[data-stub]') as HTMLElement;
    expect(stub.getAttribute('aria-label')).toBe('czeka na nią #4');
    stub.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    const litRules = [...document.querySelectorAll<HTMLElement>('.editor-flow__card.is-lit')];
    expect(litRules.map((each) => each.dataset.rule).sort()).toEqual(['r3', 'r4']);
    expect(card('r4')?.querySelector('[data-stub]')?.classList.contains('is-lit')).toBe(true);
    click(press);
  });

  it('opens a key to what it draws, which Esc closes before the window', async () => {
    await open();
    click(buttonNamed('Przebieg'));
    const help = buttonNamed('Objaśnienia');
    click(help);
    const legend = document.querySelector<HTMLElement>('.editor-flow__legend');
    expect(legend?.hidden).toBe(false);
    expect(legend?.querySelectorAll('.editor-flow__legend-row').length).toBeGreaterThan(8);
    key(legend as HTMLElement, { key: 'Escape' });
    expect([legend?.hidden, flowWindow()?.hidden]).toEqual([true, false]);
    expect(document.activeElement).toBe(help);
    click(buttonNamed('Przebieg'));
  });

  it('shows each computer plan beside the rules, a row lighting the rules that set its signal', async () => {
    await open();
    openCards();
    const plan = document.querySelector<HTMLElement>('.editor-flow__plan[data-plan="1"]');
    expect(plan?.querySelector('.editor-flow__plan-standing')?.textContent).toBe('stale: 1 × posiłki');
    const planRow = plan?.querySelector<HTMLElement>('.editor-flow__plan-row') as HTMLElement;
    expect(planRow.querySelector('.editor-flow__plan-tasks')?.textContent).toBe('1 × obrona');
    // The row reads what its condition tests: the signal r2 raises.
    expect(planRow.querySelector('.editor-flow__plan-when')?.textContent).toContain('„Atak”');
    // Each task has a line under its heading, read without when it runs, which its tip adds.
    const tasks = [...(plan?.querySelectorAll<HTMLElement>('.editor-flow__plan-task') ?? [])];
    expect(tasks.map((line) => [line.dataset.task, line.previousElementSibling?.className])).toEqual([
      ['1', 'editor-flow__plan-line editor-flow__plan-standing'],
      ['0', 'editor-flow__plan-line editor-flow__plan-row'],
    ]);
    const defend = tasks[1]?.textContent ?? '';
    expect(defend.startsWith('broń obszaru')).toBe(true);
    expect(tasks[1]?.dataset.tip?.endsWith(defend)).toBe(true);
    expect(tasks[1]?.dataset.tip).not.toBe(defend);
    expect(document.querySelectorAll('.editor-flow__arrow[data-kind="plan"]')).toHaveLength(1);
    movePointer(planRow);
    planRow.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    expect(document.querySelector('.editor-flow__card.is-lit')?.getAttribute('data-rule')).toBe('r2');
    click(buttonNamed('Przebieg'));
  });

  it('edits a plan clicked in the band in its pane, without leaving the stage', async () => {
    const guest = fakePlanGuest();
    const { opens, presences } = await open(undefined, undefined, undefined, undefined, guest);
    const press = openCards();
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane') as HTMLElement;
    const plan = () => document.querySelector<HTMLElement>('.editor-flow__plan[data-plan="1"]');
    click(plan()?.querySelector('.editor-flow__plan-row') as HTMLElement);
    // Seat 1's plan opens on the condition its row waits for, the stage and the window staying.
    expect(opens).toEqual([]);
    expect(pane.contains(guest.element)).toBe(true);
    expect(guest.shows).toEqual([{ seat: 1, path: ['conditions', 0] }]);
    expect(plan()?.getAttribute('aria-current')).toBe('true');
    expect(presences.at(-1)).toEqual({ kind: 'plan', seat: 1 });
    // A task's line opens the plan on that task, the line shown open in place of the row.
    const taskLine = () => plan()?.querySelector<HTMLElement>('.editor-flow__plan-task[data-task="0"]');
    click(taskLine() as HTMLElement);
    expect(guest.shows.at(-1)).toEqual({ seat: 1, path: ['tasks', 0] });
    expect(taskLine()?.getAttribute('aria-current')).toBe('true');
    expect(plan()?.querySelector('.editor-flow__plan-row')?.hasAttribute('aria-current')).toBe(false);
    // A rule's card swaps the pane back to the rule form; the plan editor goes home.
    click(card('r1') as HTMLElement);
    expect(guest.homeBox.contains(guest.element)).toBe(true);
    expect(pane.querySelector('.editor-rules__opened')).not.toBeNull();
    expect([plan()?.hasAttribute('aria-current'), presences.at(-1)]).toEqual([false, { kind: 'open' }]);
    expect(taskLine()?.hasAttribute('aria-current')).toBe(false);
    // The card's head opens the plan on the tab it shows; closing the window sends it home.
    click(plan()?.querySelector('.editor-flow__plan-head') as HTMLElement);
    expect(guest.shows.at(-1)).toEqual({ seat: 1, path: null });
    click(press);
    expect(guest.homeBox.contains(guest.element)).toBe(true);
    expect(presences.at(-1)).toEqual({ kind: 'closed' });
  });

  it("opens on a seat's plan from Gracze, and the plan goes home as the stage goes", async () => {
    const guest = fakePlanGuest();
    const { stage } = await open(undefined, undefined, undefined, undefined, guest);
    const opener = document.createElement('button');
    guest.element.append(opener);
    document.body.append(guest.homeBox);
    stage.openFlowPlan(1, opener);
    expect(flowWindow()?.hidden).toBe(false);
    expect(guest.shows).toEqual([{ seat: 1, path: null }]);
    expect(document.querySelector('.editor-flow-pane')?.contains(guest.element)).toBe(true);
    expect(document.querySelector('.editor-flow__plan[data-plan="1"]')?.getAttribute('aria-current')).toBe(
      'true',
    );
    // Another stage opening leaves the window open; Esc's ladder closes the pane, then the window, and
    // the keyboard goes back to the opener, at home again.
    stage.left();
    expect(flowWindow()?.hidden).toBe(false);
    const inWindow = flowWindow() as HTMLElement;
    key(inWindow, { key: 'Escape' });
    expect([guest.homeBox.contains(guest.element), flowWindow()?.hidden]).toEqual([true, false]);
    key(inWindow, { key: 'Escape' });
    expect(flowWindow()?.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);
    // Open again, the stage's end sends the plan editor home too.
    stage.openFlowPlan(1, opener);
    stage.dispose();
    expect(guest.homeBox.contains(guest.element)).toBe(true);
    document.body.replaceChildren();
    // The window, reopened over the next stage, closes for the tests after.
    await open();
    await nextFrame();
    click(buttonNamed('Przebieg'));
  });

  it('keeps a plan in the pane while its seat shows without a plan card, until Gracze shows no seat', async () => {
    const guest = fakePlanGuest();
    const { model, history, presences } = await open(undefined, undefined, undefined, undefined, guest);
    openCards();
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane') as HTMLElement;
    const lit = () => document.querySelector<HTMLElement>('.editor-flow')?.hasAttribute('data-lit');
    click(planCard(1)?.querySelector('.editor-flow__plan-head') as HTMLElement);
    expect([pane.contains(guest.element), lit()]).toEqual([true, true]);
    // Its last tasks deleted in the pane, seat 1 has no card; the stage draws its plan anew.
    const script = model.main.script;
    const plan = script.computer[0];
    if (plan === undefined) throw new Error('no plan in the fixture');
    commitPlayersEdit(model, history, planEdit(script, removeTask(removeTask(plan, 1), 0), 'taskRemove', 0));
    guest.select(1);
    expect(planCard(1)).toBeNull();
    expect([pane.contains(guest.element), presences.at(-1)]).toEqual([true, { kind: 'plan', seat: 1 }]);
    // No card is marked, and nothing on the board lights or dims for it.
    expect([markedPlans(), lit()]).toEqual([[], false]);
    // The whole map shown, the pane closes.
    guest.select(null);
    expect([guest.homeBox.contains(guest.element), presences.at(-1)]).toEqual([true, { kind: 'open' }]);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it("keeps a seat's plan from Gracze in the pane when it has no task that runs", async () => {
    const guest = fakePlanGuest();
    const { stage, presences } = await open(undefined, undefined, undefined, undefined, guest);
    const opener = document.createElement('button');
    guest.element.append(opener);
    document.body.append(guest.homeBox);
    // Seat 2 plays by the computer without a plan: no card.
    stage.openFlowPlan(2, opener);
    expect(document.querySelector('.editor-flow-pane')?.contains(guest.element)).toBe(true);
    expect([presences.at(-1), markedPlans()]).toEqual([{ kind: 'plan', seat: 2 }, []]);
    click(buttonNamed('Przebieg'));
  });

  it('narrows to the rules that name a place clicked on the map, until cleared', async () => {
    const { stage } = await open();
    click(row(2));
    // r2 names area a1, „Wioska”, centred on node (20, 22); the window is closed.
    expect(stage.placeClicked(20, 22)).toBe(false);
    click(buttonNamed('Przebieg'));
    expect(stage.placeClicked(60, 60)).toBe(false);
    expect(stage.placeClicked(20, 22)).toBe(true);
    expect(dimRules()).toEqual(['r1', 'r3', 'r4', 'r5']);
    const bar = [...document.querySelectorAll<HTMLElement>('.editor-flow__focus')].find(
      (each) => each.textContent === 'Wioska',
    );
    expect(bar?.hidden).toBe(false);
    click(bar?.querySelector('button') as HTMLElement);
    expect(dimRules()).toEqual([]);
    expect(bar?.hidden).toBe(true);
    click(buttonNamed('Przebieg'));
  });

  it('shows a level by its buttons and zooms it by the slider, − and + and the keys, both kept for the session', async () => {
    await open();
    const press = buttonNamed('Przebieg');
    click(press);
    resetFlowView();
    const flow = () => document.querySelector('.editor-flow');
    const pressed = () =>
      [...document.querySelectorAll('.editor-flow__levels [aria-pressed="true"]')].map((each) =>
        each.getAttribute('aria-label'),
      );
    // At 100 % the rows show at their size, names alone.
    expect([flow()?.getAttribute('data-level'), pressed(), flowScale()]).toEqual(['compact', ['Wiersze'], 1]);
    expect(card('r1')?.querySelector('.editor-rules__short')).toBeNull();
    // The zoom draws the level shown smaller or larger, never another level.
    zoomFlow(FLOW_SCALE.least);
    expect([flow()?.getAttribute('data-level'), flowScale()]).toEqual(['compact', FLOW_SCALE.least]);
    expect(buttonNamed('Oddal').getAttribute('aria-disabled')).toBe('true');
    // The overview draws its bars on a canvas, not as cards, smaller than rows at the same zoom.
    showFlowLevel('overview');
    expect([flow()?.getAttribute('data-level'), pressed()]).toEqual(['overview', ['Przegląd']]);
    expect(document.querySelectorAll('.editor-flow__card')).toHaveLength(0);
    expect(flowScale()).toBeLessThan(FLOW_SCALE.least);
    click(press);
    click(press);
    expect(flow()?.getAttribute('data-level')).toBe('overview');
    expect(buttonNamed('Oddal').getAttribute('aria-disabled')).toBe('true');
    // Ctrl + 0 goes back to 100 %, Ctrl + = a step nearer and − a step back, the level kept.
    showFlowLevel('full');
    unzoomFlow();
    key(flowWindow() as HTMLElement, { key: '=', ctrlKey: true });
    expect([flow()?.getAttribute('data-level'), flowScale()]).toEqual([
      'full',
      steppedScale(NATURAL_SCALE, 1),
    ]);
    expect(shownRules()).toHaveLength(5);
    click(buttonNamed('Oddal'));
    expect(flowScale()).toBe(NATURAL_SCALE);
    // An arrow key on the slider steps as + does.
    const slider = document.querySelector('.editor-flow__zoom-slider') as HTMLElement;
    key(slider, { key: 'ArrowRight' });
    expect([flow()?.getAttribute('data-level'), flowScale()]).toEqual([
      'full',
      steppedScale(NATURAL_SCALE, 1),
    ]);
    resetFlowView();
    click(press);
  });

  it("shows a rule's neighbourhood on a double click, and Esc leaves it before the window", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane');
    // The pane the first click opens closes on the double click, out of the neighbourhood's way.
    click(card('r1') as HTMLElement, { detail: 1 });
    expect(pane?.hidden).toBe(false);
    click(card('r1') as HTMLElement, { detail: 2 });
    (card('r1') as HTMLElement).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(pane?.hidden).toBe(true);
    // r2 is one link from r1 and r3 two; r4, waiting for r3, is three.
    expect(shownRules()).toEqual(['r1', 'r2', 'r3']);
    const bar = document.querySelector<HTMLElement>('.editor-flow__focus');
    expect(bar?.hidden).toBe(false);
    key(card('r1') as HTMLElement, { key: 'Escape' });
    expect(shownRules()).toHaveLength(5);
    expect(bar?.hidden).toBe(true);
    expect(flowWindow()?.hidden).toBe(false);
    // Enter on a card does what a double click does.
    key(card('r3') as HTMLElement, { key: 'Enter' });
    expect(row(3).getAttribute('aria-current')).toBe('true');
    expect(shownRules()).not.toContain('r5');
    // Enter left the pane open with the neighbourhood: Esc leaves the neighbourhood, then the pane.
    key(card('r3') as HTMLElement, { key: 'Escape' });
    expect([bar?.hidden, pane?.hidden, flowWindow()?.hidden]).toEqual([true, false, false]);
    key(card('r1') as HTMLElement, { key: 'Escape' });
    expect([pane?.hidden, flowWindow()?.hidden]).toEqual([true, false]);
    key(card('r1') as HTMLElement, { key: 'Escape' });
    expect(flowWindow()?.hidden).toBe(true);
  });

  it("opens the card pressed as the pane's field commits on blur, whose redraw takes the pressed node", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    click(card('r1') as HTMLElement);
    const name = document.querySelector<HTMLInputElement>('.editor-flow-window .editor-rule__name');
    if (name === null) throw new Error('the pane holds no rule form');
    name.focus();
    name.value = 'Nowa nazwa';
    const pressed = card('r3')?.firstElementChild as Element;
    const at = { clientX: 1, clientY: 1 };
    pressed.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...at }));
    // The press blurs the field, whose commit draws every card anew before the release.
    name.dispatchEvent(new Event('change'));
    expect(pressed.isConnected).toBe(false);
    name.blur();
    // The browser makes no click from a press whose node is gone.
    const released = card('r3')?.firstElementChild as Element;
    released.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, ...at }));
    expect(row(1).textContent).toContain('Nowa nazwa');
    expect(row(3).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(card('r3'));
    // A redraw a later commit makes keeps the keyboard on the card built anew.
    const focused = document.activeElement;
    name.value = 'Trzecia';
    name.dispatchEvent(new Event('change'));
    expect([focused?.isConnected, document.activeElement]).toEqual([false, card('r3')]);
    // The keyboard stays in the window: Esc closes the pane, then the window.
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane');
    key(document.activeElement as Element, { key: 'Escape' });
    expect([pane?.hidden, flowWindow()?.hidden]).toEqual([true, false]);
    key(document.activeElement as Element, { key: 'Escape' });
    expect(flowWindow()?.hidden).toBe(true);
  });

  it("dims what its search does not find, steps through the rest and takes the list's filter", async () => {
    await open();
    openCards();
    const input = document.querySelector<HTMLInputElement>('.editor-flow__search input') as HTMLInputElement;
    const count = () => document.querySelector('.editor-flow__count')?.textContent;
    input.value = '#3';
    input.dispatchEvent(new Event('input'));
    expect(dimRules()).toEqual(['r1', 'r2', 'r4', 'r5']);
    expect(count()).toBe('1');
    key(input, { key: 'Enter' });
    expect(card('r3')?.classList.contains('is-found')).toBe(true);
    expect(count()).toBe('1/1');
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(dimRules()).toEqual([]);

    // The search finds plan rows by what their condition tests too, after the rules, Enter stepping on.
    input.value = 'Atak';
    input.dispatchEvent(new Event('input'));
    const planRow = () => document.querySelector<HTMLElement>('.editor-flow__plan-row');
    expect(planRow()?.classList.contains('is-dim')).toBe(false);
    const ruleHits = shownRules().length - dimRules().length;
    for (let step = 0; step <= ruleHits; step += 1) key(input, { key: 'Enter' });
    expect(planRow()?.classList.contains('is-found')).toBe(true);
    input.value = 'obrona zzz';
    input.dispatchEvent(new Event('input'));
    expect(planRow()?.classList.contains('is-dim')).toBe(true);
    // A task is found by what it does; its row stays undimmed beside it.
    input.value = 'broń obszaru';
    input.dispatchEvent(new Event('input'));
    const defendLine = () => document.querySelector<HTMLElement>('.editor-flow__plan-task[data-task="0"]');
    expect([planRow()?.classList.contains('is-dim'), defendLine()?.classList.contains('is-dim')]).toEqual([
      false,
      false,
    ]);
    expect(
      document.querySelector('.editor-flow__plan-task[data-task="1"]')?.classList.contains('is-dim'),
    ).toBe(true);
    for (let step = 0; step <= shownRules().length - dimRules().length; step += 1)
      key(input, { key: 'Enter' });
    expect(defendLine()?.classList.contains('is-found')).toBe(true);
    input.value = '';
    input.dispatchEvent(new Event('input'));

    // The list's filter shows as a chip while the list has one, dimming what it hides, until its cross.
    const chip = () =>
      [...document.querySelectorAll<HTMLElement>('.editor-flow__focus')].find(
        (each) => each.textContent === 'filtr listy',
      );
    expect(chip()?.hidden).toBe(true);
    searchRules('#2');
    expect(chip()?.hidden).toBe(false);
    expect(dimRules()).toEqual(['r1', 'r3', 'r4', 'r5']);
    click(chip()?.querySelector('button') as HTMLElement);
    expect([chip()?.hidden, dimRules()]).toEqual([true, []]);
    // A filter set again after the list showed every rule is followed again.
    searchRules('');
    searchRules('#3');
    expect(chip()?.hidden).toBe(false);
    searchRules('');
    click(buttonNamed('Przebieg'));
  });

  it("follows a briefing page's new name in the card of a rule that shows it", async () => {
    const { model, history } = await open();
    openCards();
    // r1 shows page pg1, „Strona 1”.
    expect(card('r1')?.textContent).toContain('Strona 1');
    commitTextEdit(model, history, renamePage(model, null, 'pg1', 'Wstęp'));
    expect(card('r1')?.textContent).toContain('Wstęp');
    click(buttonNamed('Przebieg'));
  });

  it("hands the stage's keys on from inside the window, Ctrl + D duplicating the open rule", async () => {
    const { model } = await open();
    click(buttonNamed('Przebieg'));
    click(card('r2') as HTMLElement);
    const before = rulesOf(model).length;
    const press = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true });
    card('r2')?.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(rulesOf(model)).toHaveLength(before + 1);
    click(buttonNamed('Przebieg'));
  });

  it('lets go of what its pointer lit once another stage hides it', async () => {
    const { stage } = await open();
    click(buttonNamed('Przebieg'));
    movePointer(card('r2') as HTMLElement);
    expect(document.querySelectorAll('.editor-flow__card.is-lit').length).toBeGreaterThan(0);
    stage.left();
    expect(document.querySelectorAll('.editor-flow__card.is-lit')).toHaveLength(0);
    click(buttonNamed('Przebieg'));
  });

  it('gives the form back to the stage it leaves, and opens again over the next one', async () => {
    const { stage } = await open();
    click(buttonNamed('Przebieg'));
    click(card('r1') as HTMLElement);
    const form = document.querySelector('.editor-flow-pane__area')?.firstElementChild;
    expect(form).toBeInstanceOf(HTMLElement);
    stage.dispose();
    expect(form?.closest('.editor-flow-pane')).toBeNull();
    expect(stage.element.contains(form ?? null)).toBe(true);
    document.body.replaceChildren();

    await open();
    await nextFrame();
    expect(flowWindow()?.hidden).toBe(false);
    expect(buttonNamed('Przebieg').getAttribute('aria-pressed')).toBe('true');
    click(buttonNamed('Przebieg'));
    expect(flowWindow()?.hidden).toBe(true);
  });

  it('builds only the cards near the scrolled view of a long column', async () => {
    const LONG_COLUMN = 150;
    const rules = Array.from({ length: LONG_COLUMN }, (_, at) => ({
      id: `r${at + 1}`,
      active: true,
      require: 'all',
      conditions: [],
      actions: [],
    }));
    await open(ScriptSchema.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] }));
    openCards();
    // Zoomed out, the view holds more of the board.
    zoomFlow(steppedScale(NATURAL_SCALE, -1));
    const drawn = flowScale();
    const { cardHeight, rowGap, margin } = FLOW_METRICS.full;
    // The rows the view shows and its margin on both sides, one more each way for a row cut by an edge.
    const budget = Math.ceil((VIEW_HEIGHT / drawn + 2 * margin) / (cardHeight + rowGap)) + 2;
    const mounted = () => document.querySelectorAll('.editor-flow__card').length;
    expect(mounted()).toBeGreaterThan(0);
    expect(mounted()).toBeLessThanOrEqual(budget);

    const scroll = document.querySelector<HTMLElement>('.editor-flow__scroll') as HTMLElement;
    scroll.scrollTop = (LONG_COLUMN / 2) * (cardHeight + rowGap) * drawn;
    scroll.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(card('r1')).toBeNull();
    expect(card(`r${LONG_COLUMN / 2}`)).not.toBeNull();
    expect(mounted()).toBeLessThanOrEqual(budget);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it("keeps the card at the view's middle where it stood as the off links or the level change", async () => {
    const LONG_COLUMN = 150;
    const rules = Array.from({ length: LONG_COLUMN }, (_, at) => ({
      id: `r${at + 1}`,
      active: true,
      require: 'all',
      conditions: [],
      actions: [],
    }));
    await open(ScriptSchema.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] }));
    openCards();
    // Off its natural size, so a level switch keeps the zoom.
    zoomFlow(steppedScale(NATURAL_SCALE, 1));
    const scroll = document.querySelector<HTMLElement>('.editor-flow__scroll') as HTMLElement;
    const { pad, cardHeight, rowGap } = FLOW_METRICS.full;
    const step = cardHeight + rowGap;
    const scrolledTo = (LONG_COLUMN / 2) * step * flowScale();
    scroll.scrollTop = scrolledTo;
    scroll.dispatchEvent(new Event('scroll'));
    await nextFrame();
    // The card nearest the middle of the view, and where its middle stands on screen.
    const middle = `r${Math.floor(((scrolledTo + VIEW_HEIGHT / 2) / flowScale() - pad + rowGap / 2) / step) + 1}`;
    const onScreen = () => {
      const node = card(middle) as HTMLElement;
      const board = Number.parseFloat(node.style.top) + Number.parseFloat(node.style.height) / 2;
      return board * flowScale() - scroll.scrollTop;
    };
    const stood = onScreen();

    click(buttonNamed('wyłączenia'));
    expect([scroll.scrollTop, onScreen()]).toEqual([scrolledTo, stood]);
    showFlowLevel('compact');
    expect(flowScale()).toBe(steppedScale(NATURAL_SCALE, 1));
    expect(scroll.scrollTop).toBeLessThan(scrolledTo);
    expect(onScreen()).toBeCloseTo(stood);
    // A zoom keeps the open card in its place.
    click(card(middle) as HTMLElement);
    zoomFlow(steppedScale(NATURAL_SCALE, -1));
    expect(onScreen()).toBeCloseTo(stood);
    resetFlowView();
    // The window's toggles outlive the stage: off again for the next test.
    click(buttonNamed('wyłączenia'));
    click(buttonNamed('Przebieg'));
  });

  it('keeps the keyboard in the window when the card holding it is scrolled away', async () => {
    const LONG_COLUMN = 150;
    await open(longColumn(LONG_COLUMN));
    openCards();
    const scroll = document.querySelector<HTMLElement>('.editor-flow__scroll') as HTMLElement;
    const held = document.querySelector<HTMLElement>('.editor-flow__card') as HTMLElement;
    held.focus();
    // Down at the column's end.
    const { cardHeight, rowGap } = FLOW_METRICS.full;
    scroll.scrollTop = LONG_COLUMN * (cardHeight + rowGap);
    scroll.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(held.isConnected).toBe(false);
    // The view holds the keyboard, so the window's keys still zoom the flow, never the map.
    expect(document.activeElement).toBe(scroll);
    key(scroll, { key: '=', ctrlKey: true });
    expect(flowScale()).toBe(steppedScale(NATURAL_SCALE, 1));
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it('keeps the keyboard in the window when an undo takes out the rule whose card held it', async () => {
    const { history } = await open();
    openCards();
    const scroll = document.querySelector<HTMLElement>('.editor-flow__scroll') as HTMLElement;
    click(buttonNamed('Dodaj regułę'));
    const added = document.querySelector<HTMLElement>('.editor-flow__card[aria-current="true"]');
    added?.focus();
    expect(document.activeElement).toBe(added);
    history.undo();
    expect(document.activeElement).toBe(scroll);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it("draws the overview again in the same turn as its view's size changes, never left blank", async () => {
    /** What each resize observer watches, and what it tells. */
    const observed: { readonly target: Element; readonly callback: () => void }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(target: Element): void {
          observed.push({ target, callback: this.callback });
        }
        disconnect(): void {}
      },
    );
    vi.stubGlobal('Path2D', class {});
    const fills = vi.fn();
    const context = {
      setTransform() {},
      clearRect() {},
      setLineDash() {},
      stroke() {},
      strokeRect() {},
      fillRect: fills,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as ReturnType<HTMLCanvasElement['getContext']>,
    );
    await open();
    click(buttonNamed('Przebieg'));
    showFlowLevel('overview');
    const canvas = document.querySelector<HTMLCanvasElement>('.editor-flow__overview') as HTMLCanvasElement;
    expect(canvas.width).toBe(VIEW_WIDTH);
    const resize = () => {
      fills.mockClear();
      for (const { target, callback } of observed)
        if (target.classList.contains('editor-flow__scroll')) callback();
    };
    const NARROWER = VIEW_WIDTH / 2;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(NARROWER);
    resize();
    expect(canvas.width).toBe(NARROWER);
    expect(fills).toHaveBeenCalled();
    // The same size again leaves the canvas as it is drawn.
    resize();
    expect([canvas.width, fills.mock.calls.length]).toEqual([NARROWER, 0]);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it("marks the plan another seat's card opens in the pane in place of the first", async () => {
    await open(twoPlansScript());
    openCards();
    click(planCard(1)?.querySelector('.editor-flow__plan-head') as HTMLElement);
    expect(markedPlans()).toEqual(['1']);
    click(planCard(2)?.querySelector('.editor-flow__plan-head') as HTMLElement);
    expect(markedPlans()).toEqual(['2']);
    // The board lights the plan the pane holds.
    expect([planCard(1)?.classList.contains('is-lit'), planCard(2)?.classList.contains('is-lit')]).toEqual([
      false,
      true,
    ]);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it("keeps a task line marked open only while its plan's tasks stay, then marks its card", async () => {
    const { model, history } = await open();
    openCards();
    // Seat 1's task 0 defends under its row; task 1 spawns people at all times.
    const taskLine = (at: number) =>
      planCard(1)?.querySelector<HTMLElement>(`.editor-flow__plan-task[data-task="${at}"]`);
    click(taskLine(0) as HTMLElement);
    expect(taskLine(0)?.getAttribute('aria-current')).toBe('true');
    // An edit of a rule leaves the plan's tasks as they were.
    click(buttonNamed('Dodaj regułę'));
    expect(taskLine(0)?.getAttribute('aria-current')).toBe('true');
    history.undo();
    // Moved down, task 0 is another task: the line goes, the card stays marked.
    const script = model.main.script;
    const plan = script.computer[0];
    if (plan === undefined) throw new Error('no plan in the fixture');
    commitPlayersEdit(model, history, planEdit(script, moveTask(plan, 0, 1), 'taskMove', 0));
    expect(document.querySelectorAll('.editor-flow__plan-line[aria-current="true"]')).toHaveLength(0);
    expect(markedPlans()).toEqual(['1']);
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it('opens maximised between the bars over the whole map, restores with its button and leaves the dock as it maximises', async () => {
    // The frame and the map view are the page here: no bars, 1600 by 900.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1600);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(900);
    document.body.getBoundingClientRect = () => new DOMRect(0, 0, 1600, 900);
    const { stage } = await open();
    const press = buttonNamed('Przebieg');
    expect(stage.flowCoversMap()).toBe(false);
    click(press);
    const box = () => {
      const style = flowWindow()?.style;
      return [style?.left, style?.top, style?.width, style?.height];
    };
    const maximise = buttonNamed('Powiększ okno');
    const dock = buttonNamed('pokaż mapę');
    expect(box()).toEqual(['0px', '0px', '1600px', '900px']);
    expect([maximise.getAttribute('aria-pressed'), stage.flowCoversMap()]).toEqual(['true', true]);
    click(maximise);
    expect(box()).toEqual(['200px', '112.5px', '1200px', '675px']);
    expect([maximise.getAttribute('aria-pressed'), stage.flowCoversMap()]).toEqual(['false', false]);
    click(dock);
    expect(dock.getAttribute('aria-pressed')).toBe('true');
    click(maximise);
    expect([maximise.getAttribute('aria-pressed'), dock.getAttribute('aria-pressed')]).toEqual([
      'true',
      'false',
    ]);
    expect(box()).toEqual(['0px', '0px', '1600px', '900px']);
    // Back from maximised, the box it stood at free.
    click(maximise);
    expect(box()).toEqual(['200px', '112.5px', '1200px', '675px']);
    click(maximise);
    click(press);
    expect(stage.flowCoversMap()).toBe(false);
  });
});
