// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buttonNamed,
  click,
  fakePlanGuest,
  movePointer,
  openRulesStage as open,
  resetFlowView,
  showFlowLevel,
  stubRulesLayout,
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

const flow = () => document.querySelector<HTMLElement>('.editor-flow') as HTMLElement;
const lit = () => flow().hasAttribute('data-lit');
const board = () => document.querySelector('.editor-flow__scroll') as HTMLElement;
const card = (rule: string) =>
  document.querySelector<HTMLElement>(`.editor-flow__card[data-rule="${rule}"]`) as HTMLElement;
const litRules = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-flow__card.is-lit')]
    .map((each) => each.dataset.rule)
    .sort();
const hover = (node: HTMLElement) => {
  movePointer(node);
  node.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
};
const leave = () =>
  document.querySelector('.editor-flow__canvas')?.dispatchEvent(new MouseEvent('pointerleave'));

describe('the lighting of the „Przebieg” board', () => {
  it("keeps a clicked card's links lit, a hover showing its own until the pointer leaves, until a click on the empty board", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    showFlowLevel('full');
    expect(lit()).toBe(false);

    hover(card('r2'));
    click(card('r2'));
    leave();
    // r1 switches r2 on, r2 r3 and raises seat 1's signal: lit as on a hover.
    expect(lit()).toBe(true);
    expect(litRules()).toEqual(['r1', 'r2', 'r3']);
    expect(document.querySelectorAll('.editor-flow__arrow.is-lit')).toHaveLength(3);

    hover(card('r4'));
    expect(litRules()).toEqual(['r3', 'r4']);
    leave();
    expect(litRules()).toEqual(['r1', 'r2', 'r3']);

    // The empty board lets go, the rule staying open; a hover still lights.
    click(board());
    expect([lit(), litRules()]).toEqual([false, []]);
    expect(card('r2').getAttribute('aria-current')).toBe('true');
    hover(card('r4'));
    expect(litRules()).toEqual(['r3', 'r4']);
    leave();
    expect(lit()).toBe(false);
    // A click on the open card lights it again, though the selection stays; a double click's second
    // click on the board lets nothing go.
    click(card('r2'));
    click(board(), { detail: 2 });
    leave();
    expect(litRules()).toEqual(['r1', 'r2', 'r3']);

    // r4 waits for r3 across a stub pair: both stubs stay lit while r4 is open.
    click(card('r4'));
    leave();
    expect(litRules()).toEqual(['r3', 'r4']);
    for (const rule of ['r3', 'r4'])
      expect(card(rule).querySelector('[data-stub]')?.classList.contains('is-lit')).toBe(true);
    // The window's level outlives the stage: back at rows for the next test.
    resetFlowView();
    click(buttonNamed('Przebieg'));
  });

  it('keeps the plan the pane holds lit with the rules that set its signal', async () => {
    const guest = fakePlanGuest();
    await open(undefined, undefined, undefined, undefined, guest);
    click(buttonNamed('Przebieg'));
    const plan = document.querySelector<HTMLElement>('.editor-flow__plan[data-plan="1"]') as HTMLElement;
    click(plan);
    leave();
    expect(lit()).toBe(true);
    expect(litRules()).toEqual(['r2']);
    expect(plan.classList.contains('is-lit')).toBe(true);
    click(buttonNamed('Przebieg'));
  });
});
