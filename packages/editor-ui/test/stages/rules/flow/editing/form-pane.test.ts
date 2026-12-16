// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buttonNamed,
  click,
  key,
  openRulesStage as open,
  ruleRow,
  stubRulesLayout,
} from '../../../../support/rules-stage.js';

/** Wide enough for the fixture's every column. */
const VIEW_WIDTH = 1200;
/** Longer after a click than any double click's wait, in ms. */
const PAST_DOUBLE_CLICK_MS = 1000;

beforeEach(() => {
  stubRulesLayout();
  // jsdom draws no canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW_WIDTH);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const form = () => document.querySelector<HTMLElement>('.editor-rules__opened');
const inPane = () => document.querySelector('.editor-flow-pane')?.contains(form()) === true;
const inStage = () => document.querySelector('.editor-rules__right')?.contains(form()) === true;
const card = (rule: string) =>
  document.querySelector<HTMLElement>(`.editor-flow__card[data-rule="${rule}"]`) as HTMLElement;
const windowShown = () => document.querySelector('.editor-flow-window')?.hasAttribute('hidden') === false;

describe('the rule form in the „Przebieg” window', () => {
  it('moves into the pane once a card opens a rule and back when the pane or the window closes', async () => {
    await open();
    const press = buttonNamed('Przebieg');
    click(press);
    expect(inStage()).toBe(true);
    // The list opening a rule leaves the form where it is.
    click(ruleRow(2));
    expect(inStage()).toBe(true);
    click(card('r3'));
    expect(inPane()).toBe(true);
    expect(form()?.querySelector('input')).not.toBeNull();
    // The list and the window keep one rule open.
    click(ruleRow(1));
    expect(card('r1').getAttribute('aria-current')).toBe('true');
    expect(inPane()).toBe(true);

    // Esc in a field takes the keyboard out of it; the next closes the pane before the window.
    key(form()?.querySelector('input') as HTMLElement, { key: 'Escape' });
    expect([inPane(), windowShown()]).toEqual([true, true]);
    expect(document.activeElement).toBe(document.querySelector('.editor-flow-window'));
    key(document.querySelector('.editor-flow-pane__close') as HTMLElement, { key: 'Escape' });
    expect([inStage(), windowShown()]).toEqual([true, true]);

    // Docked over the stage's panel for the map, the window keeps the form in its pane.
    click(card('r2'));
    click(buttonNamed('pokaż mapę'));
    expect(inPane()).toBe(true);
    click(buttonNamed('pokaż mapę'));
    expect(inPane()).toBe(true);
    click(press);
    expect(inStage()).toBe(true);
  });

  it("stays shown in the pane as the stage's panel shows another tab, and hides at home there", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    click(card('r3'));
    const placesTab = [...document.querySelectorAll('.editor-rules .on-tab')][1] as Element;
    click(placesTab);
    expect([inPane(), form()?.hidden]).toEqual([true, false]);
    key(document.querySelector('.editor-flow-pane__close') as HTMLElement, { key: 'Escape' });
    expect([inStage(), form()?.hidden]).toEqual([true, true]);
    click(buttonNamed('Przebieg'));
  });

  it("takes only a double click's second press on the pane its first click opened", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane') as HTMLElement;
    const heard = vi.fn();
    const field = () => form()?.querySelector('input') as HTMLElement;
    const press = (type: string, detail: number) =>
      field().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail }));
    // A single click on the pane right after a card opened it is the pane's own.
    click(card('r3'), { detail: 1 });
    pane.addEventListener('mousedown', heard);
    pane.addEventListener('click', heard);
    press('mousedown', 1);
    press('click', 1);
    expect([heard.mock.calls.length, pane.hidden]).toEqual([2, false]);
    key(field(), { key: 'Escape' });
    key(document.querySelector('.editor-flow-pane__close') as HTMLElement, { key: 'Escape' });
    expect(pane.hidden).toBe(true);
    // The second press of the card's double click closes the pane and shows the card's neighbourhood.
    heard.mockClear();
    click(card('r3'), { detail: 1 });
    press('mousedown', 2);
    expect([heard.mock.calls.length, pane.hidden]).toEqual([0, true]);
    expect(document.querySelector<HTMLElement>('.editor-flow__focus')?.hidden).toBe(false);
    key(card('r3'), { key: 'Escape' });
    click(buttonNamed('Przebieg'));
  });

  it("keeps a double click's second press from the pane from its pointerdown on, and lets a later press through", async () => {
    await open();
    click(buttonNamed('Przebieg'));
    const pane = document.querySelector<HTMLElement>('.editor-flow-pane') as HTMLElement;
    const grip = pane.querySelector<HTMLElement>('.editor-flow-pane__grip') as HTMLElement;
    const captured = vi.fn();
    grip.setPointerCapture = captured;
    const heard = vi.fn();
    for (const type of ['mousedown', 'click']) pane.addEventListener(type, heard);
    // A press as a browser sends it: a pointerdown without a click count, then the mouse events with one.
    const pressOn = (target: Element, count: number) => {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      for (const type of ['mousedown', 'click'])
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: count }));
    };
    // The second press of the card's double click lands on the grip: it takes no pointer, the pane closes.
    click(card('r3'), { detail: 1 });
    pressOn(grip, 2);
    expect([captured.mock.calls.length, heard.mock.calls.length, pane.hidden]).toEqual([0, 0, true]);
    key(card('r3'), { key: 'Escape' });
    // A single press right after the card opened the pane reaches its field.
    click(card('r3'), { detail: 1 });
    pressOn(form()?.querySelector('input') as HTMLElement, 1);
    expect([heard.mock.calls.length, pane.hidden]).toEqual([2, false]);
    // That press ended the card's double click: the next one on the grip takes the pointer.
    pressOn(grip, 1);
    expect([captured.mock.calls.length, pane.hidden]).toEqual([1, false]);
    // So does the first press past the double click's wait after a card opened the pane.
    key(form()?.querySelector('input') as HTMLElement, { key: 'Escape' });
    key(document.querySelector('.editor-flow-pane__close') as HTMLElement, { key: 'Escape' });
    click(card('r3'), { detail: 1 });
    const openedAt = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(openedAt + PAST_DOUBLE_CLICK_MS);
    pressOn(grip, 2);
    expect([captured.mock.calls.length, pane.hidden]).toEqual([2, false]);
    click(buttonNamed('Przebieg'));
  });
});
