// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanGuest } from '../../../../../src/editor/stages/rules/flow/editing/form-pane.js';
import { FLOW_SCALE } from '../../../../../src/editor/stages/rules/flow/scale.js';
import { DETAIL_TAB, openDetailTab, openPlayersStage } from '../../../support/players-stage.js';
import {
  click,
  key,
  openRulesStage,
  stubRulesLayout,
  unzoomFlow,
  zoomFlow,
} from '../../../support/rules-stage.js';

/** Wide enough for the fixture's every column. */
const VIEW_WIDTH = 1200;

beforeEach(() => {
  stubRulesLayout();
  // jsdom draws no canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW_WIDTH);
  HTMLElement.prototype.scrollTo = () => {};
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const flowWindow = () => document.querySelector<HTMLElement>('.editor-flow-window');
const pane = () => document.querySelector<HTMLElement>('.editor-flow-pane');
/** The selected player's detail, which the pane borrows. */
let detail: HTMLElement | null = null;
const atHome = () => detail?.parentElement?.classList.contains('editor-players__side') === true;
const inPane = () => pane()?.contains(detail) === true;
const planCard = (seat: number) =>
  document.querySelector<HTMLElement>(`.editor-flow__plan[data-plan="${seat}"]`);

/** The Reguły and Gracze stages over the rules fixture's one map, linked as the shell links them. */
async function openBoth() {
  let host: PlanGuest | null = null;
  const lent = (): PlanGuest => {
    if (host === null) throw new Error('the Players stage is not open yet');
    return host;
  };
  const rules = await openRulesStage(undefined, undefined, undefined, undefined, {
    get element() {
      return lent().element;
    },
    home: () => lent().home(),
    show: (seat, path) => lent().show(seat, path),
    popover: () => lent().popover(),
  });
  const players = await openPlayersStage({}, 'scenario', {
    on: { model: rules.model, history: rules.history },
    openFlow: (seat, opener) => rules.stage.openFlowPlan(seat, opener),
  });
  host = players.stage.planHost;
  detail = host.element;
  return { rules, players };
}

describe('the plan editor in „Przebieg”', () => {
  it('opens from Gracze on the seat, survives a stage switch and goes home as the window closes', async () => {
    const { rules, players } = await openBoth();
    players.stage.openSeat(1);
    openDetailTab(DETAIL_TAB.tasks);
    const opener = document.querySelector<HTMLElement>(
      '.editor-players__pane:not([hidden]) .editor-plan__flow',
    );
    if (opener === null) throw new Error('no „Przebieg” in the plan');
    click(opener);
    expect(flowWindow()?.hidden).toBe(false);
    expect(inPane()).toBe(true);
    expect(planCard(1)?.getAttribute('aria-current')).toBe('true');
    // The pane shows a tab of the plan's lines.
    const open = detail?.querySelector('.on-tab[aria-selected="true"]')?.textContent;
    expect(open).toMatch(/^Zadania/);

    // Gracze to Reguły and back: the window and its pane stay.
    players.stage.left();
    rules.stage.opened();
    rules.stage.left();
    players.stage.opened();
    expect([flowWindow()?.hidden, inPane()]).toEqual([false, true]);

    // Esc closes the pane, then the window; the detail is home and the keyboard back on its opener.
    key(flowWindow() as HTMLElement, { key: 'Escape' });
    expect([atHome(), flowWindow()?.hidden]).toEqual([true, false]);
    key(flowWindow() as HTMLElement, { key: 'Escape' });
    expect(flowWindow()?.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);
  });

  it("edits a plan row's condition there as the stage's own step, and gives both editors back", async () => {
    const { rules } = await openBoth();
    rules.stage.openFlowPlan(1, document.body);
    zoomFlow(FLOW_SCALE.most);
    click(planCard(1)?.querySelector('.editor-flow__plan-row') as HTMLElement);
    // The row's condition, the plan's first, is lit and holds the keyboard.
    const line = detail?.querySelector<HTMLElement>('[data-line="conditions:0:line"]');
    expect(line?.contains(document.activeElement)).toBe(true);
    expect(inPane()).toBe(true);

    // A rule's card swaps the pane to the rule form; the detail is home.
    click(document.querySelector('.editor-flow__card[data-rule="r1"]') as HTMLElement);
    expect(atHome()).toBe(true);
    expect(pane()?.querySelector('.editor-rules__opened')).not.toBeNull();
    // The plan again, then the window's close: each editor back in its stage.
    click(planCard(1)?.querySelector('.editor-flow__plan-head') as HTMLElement);
    expect(inPane()).toBe(true);
    unzoomFlow();
    click(flowWindow()?.querySelector('.on-window__close') as HTMLElement);
    expect(flowWindow()?.hidden).toBe(true);
    expect(atHome()).toBe(true);
    expect(rules.stage.element.contains(document.querySelector('.editor-rules__opened'))).toBe(true);
  });
});
