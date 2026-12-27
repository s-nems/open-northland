// @vitest-environment jsdom

import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { FLOW_METRICS } from '../../../../src/stages/rules/flow/layout.js';
import { NATURAL_SCALE, steppedScale } from '../../../../src/stages/rules/flow/scale.js';
import {
  buttonNamed,
  click,
  fakePlanGuest,
  flowScale,
  key,
  openRulesStage as open,
  resetFlowView,
  ruleRow as row,
  searchRules,
  showFlowLevel,
  stubRulesLayout,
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
    // The keyboard stays in the window: Esc closes the pane, then the window. An input method's Esc in a
    // field of the pane drops its candidates and nothing more.
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane');
    const field = pane?.querySelector<HTMLInputElement>('input') as HTMLInputElement;
    field.focus();
    key(field, { key: 'Escape', isComposing: true });
    expect([pane?.hidden, document.activeElement]).toEqual([false, field]);
    key(field, { key: 'Escape' });
    expect(document.activeElement).not.toBe(field);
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
});
