// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { LEFT_HELD } from '../../../../../../src/editor/controls/pointer-buttons.js';
import type { FlowLevel } from '../../../../../../src/editor/stages/rules/flow/layout.js';
import { NATURAL_SCALE, steppedScale } from '../../../../../../src/editor/stages/rules/flow/scale.js';
import {
  buttonNamed,
  click,
  key,
  movePointer,
  openRulesStage as open,
  resetFlowView,
  rulesOf,
  showFlowLevel,
  stubRulesLayout,
  zoomFlow,
} from '../../../../support/rules-stage.js';

/** Wide enough for the fixture's every column. */
const VIEW_WIDTH = 1200;
const VIEW_HEIGHT = 600;
/** Client px past the drag threshold. */
const PAST_THRESHOLD = 12;

beforeEach(() => {
  stubRulesLayout();
  // jsdom draws no canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW_WIDTH);
  HTMLElement.prototype.setPointerCapture = () => {};
});
afterEach(() => {
  // The window's open state, level and zoom outlive a stage: back at rows at 100 % and closed here, the
  // next test's stage, of this file or another, opens without it.
  const press = buttonNamed('Przebieg');
  if (press.getAttribute('aria-pressed') === 'true') {
    resetFlowView();
    click(press);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The levels that edit, each zoomed off its natural size: every gesture makes the same edit at both. */
const EDITING_LEVELS: readonly { readonly level: FlowLevel; readonly scale: number }[] = [
  { level: 'full', scale: steppedScale(NATURAL_SCALE, 1) },
  { level: 'compact', scale: steppedScale(NATURAL_SCALE, -1) },
];

/** The flow window open over the fixture, or `script`, at `level` and `scale`, whose cards carry the
 *  editing tools. jsdom lays out nothing: the grid's board px are client px, and the scrolled view
 *  covers the top left of the page. */
async function openFlow({ level, scale }: (typeof EDITING_LEVELS)[number], script?: ScriptDocument) {
  const opened = await open(script);
  click(buttonNamed('Przebieg'));
  showFlowLevel(level);
  zoomFlow(scale);
  const scroll = document.querySelector<HTMLElement>('.editor-flow__scroll');
  if (scroll === null) throw new Error('the window shows no flow');
  scroll.getBoundingClientRect = () => new DOMRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  return { ...opened, scroll };
}

function card(rule: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`.editor-flow__card[data-rule="${rule}"]`);
  if (found === null) throw new Error(`no card of ${rule}`);
  return found;
}
/** The middle of rule `rule`'s card in client px. */
function middle(rule: string): { readonly clientX: number; readonly clientY: number } {
  const node = card(rule);
  const left = Number.parseFloat(node.style.left);
  const top = Number.parseFloat(node.style.top);
  return {
    clientX: left + Number.parseFloat(node.style.width) / 2,
    clientY: top + Number.parseFloat(node.style.height) / 2,
  };
}
/** No button held, as on a release or a hover. */
const NO_BUTTONS = 0;
const pointer = (
  type: string,
  target: EventTarget,
  at: { clientX: number; clientY: number },
  buttons = type === 'pointerup' ? NO_BUTTONS : LEFT_HELD,
) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, buttons, ...at }),
  );
const hover = (rule: string) => {
  movePointer(card(rule));
  card(rule).dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
};
const ruleOf = (model: Awaited<ReturnType<typeof open>>['model'], id: string) => {
  const found = rulesOf(model).find((rule) => rule.id === id);
  if (found === undefined) throw new Error(`no rule ${id}`);
  return found;
};

describe.each(EDITING_LEVELS)('editing the „Przebieg” flow at $level', (viewed) => {
  it('adds the rule that follows a card with „Potem…”, off at the start and opened, in one step', async () => {
    const { model, history } = await openFlow(viewed);
    const step = history.nextUndo;
    hover('r2');
    click(buttonNamed('Potem…'));
    expect(ruleOf(model, 'r2').actions.at(-1)).toEqual({ kind: 'switchOnRule', rule: 'r6' });
    expect(ruleOf(model, 'r6').active).toBeUndefined();
    expect(card('r6').getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.editor-flow-pane .editor-rules__opened')).not.toBeNull();
    // The keyboard waits in the new rule's name.
    expect(document.querySelector('.editor-flow-pane')?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBeInstanceOf(HTMLInputElement);
    history.undo();
    expect(rulesOf(model).map((rule) => rule.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(history.nextUndo).toBe(step);
  });

  it('draws a link from a card to another and asks which, the band cancelled by Esc or empty room', async () => {
    const { model, history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    const draw = (to: { clientX: number; clientY: number }): void => {
      hover('r4');
      const handle = document.querySelector('.editor-flow__link-handle');
      if (handle === null) throw new Error('no handle over the card');
      pointer('pointerdown', handle, middle('r4'));
      pointer('pointermove', scroll, to);
      pointer('pointerup', scroll, to);
    };
    const entries = () =>
      [...document.querySelectorAll<HTMLButtonElement>('.editor-flow__link-entry')].map(
        (entry) => `${entry.textContent}${entry.disabled ? ' (drawn)' : ''}`,
      );

    draw(middle('r2'));
    expect(entries()).toEqual(['włącza', 'wyłącza', 'pokazuje jako cel', 'czeka na']);
    click(buttonNamed('czeka na'));
    // r4 waits for r2: its condition, which the flow reads as a link from r2 to r4.
    expect(ruleOf(model, 'r4').conditions.at(-1)).toEqual({ kind: 'ruleLastHeld', rule: 'r2' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newLink');
    expect(document.querySelector('.editor-flow__link-menu')).toBeNull();
    history.undo();
    expect(history.nextUndo).toBe(step);

    // A drawn link that switches a rule off shows at once: the flow draws such links from then on.
    const offToggle = buttonNamed('wyłączenia');
    expect(offToggle.getAttribute('aria-pressed')).toBe('false');
    draw(middle('r2'));
    click(buttonNamed('wyłącza'));
    expect(offToggle.getAttribute('aria-pressed')).toBe('true');
    history.undo();
    click(offToggle);

    // To itself a rule only switches itself on or off; one it already waits for stands drawn.
    draw(middle('r4'));
    expect(entries()).toEqual(['włącza', 'wyłącza']);
    key(document.querySelector('.editor-flow__link-entry') as HTMLElement, { key: 'Escape' });
    draw(middle('r3'));
    expect(entries()).toContain('czeka na (drawn)');
    key(document.querySelector('.editor-flow__link-entry') as HTMLElement, { key: 'Escape' });
    expect(document.querySelector('.editor-flow-window')?.hasAttribute('hidden')).toBe(false);

    // A drop past every card, or Esc during the drag, draws nothing.
    draw({ clientX: 1100, clientY: 500 });
    expect(document.querySelector('.editor-flow__link-menu')).toBeNull();
    hover('r4');
    pointer('pointerdown', document.querySelector('.editor-flow__link-handle') as HTMLElement, middle('r4'));
    pointer('pointermove', scroll, middle('r2'));
    key(document.body, { key: 'Escape' });
    expect(document.querySelector('.editor-flow__band')).toBeNull();
    pointer('pointerup', scroll, middle('r2'));
    expect(document.querySelector('.editor-flow__link-menu')).toBeNull();
    expect(history.nextUndo).toBe(step);
  });

  it('selects an arrow and takes out the line behind it with Delete, never from a field', async () => {
    const { model, history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    // r1 switches r2 on and r2 r3: the two forward arrows select; the plan arrow does not.
    const hits = () => [...document.querySelectorAll('.editor-flow__hit')];
    expect(hits()).toHaveLength(2);
    click(hits()[0] as Element);
    expect(document.querySelectorAll('.editor-flow__arrow.is-selected')).toHaveLength(1);
    expect(document.querySelector<HTMLElement>('.editor-flow__unlink')?.hidden).toBe(false);

    const field = document.querySelector<HTMLInputElement>('.editor-flow__search input');
    key(field as HTMLInputElement, { key: 'Delete' });
    expect(ruleOf(model, 'r1').actions).toContainEqual({ kind: 'switchOnRule', rule: 'r2' });

    key(scroll, { key: 'Delete' });
    expect(ruleOf(model, 'r1').actions).not.toContainEqual({ kind: 'switchOnRule', rule: 'r2' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.deleteLink');
    expect(document.querySelectorAll('.editor-flow__arrow.is-selected')).toHaveLength(0);
    history.undo();
    expect(history.nextUndo).toBe(step);

    // Esc lets go of the selection before the window closes.
    click(hits()[0] as Element);
    key(scroll, { key: 'Escape' });
    expect(document.querySelectorAll('.editor-flow__arrow.is-selected')).toHaveLength(0);
    expect(document.querySelector('.editor-flow-window')?.hasAttribute('hidden')).toBe(false);
  });

  it('switches a rule on or off at the start by dragging its card into or out of the first column', async () => {
    const { model, history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    const drag = (rule: string, to: { clientX: number; clientY: number }): void => {
      const from = middle(rule);
      pointer('pointerdown', card(rule), from);
      pointer('pointermove', scroll, { clientX: from.clientX + PAST_THRESHOLD, clientY: from.clientY });
      pointer('pointermove', scroll, to);
      pointer('pointerup', scroll, to);
    };
    const firstColumn = { clientX: middle('r1').clientX, clientY: 500 };

    drag('r2', firstColumn);
    expect(ruleOf(model, 'r2').active).toBe(true);
    expect(history.nextUndo?.name.key).toBe('rules.steps.switchOn');
    history.undo();
    // r2 in another derived column takes nothing.
    drag('r2', middle('r3'));
    expect(ruleOf(model, 'r2').active).toBeUndefined();
    drag('r1', middle('r3'));
    expect(ruleOf(model, 'r1').active).toBeUndefined();
    history.undo();
    expect(history.nextUndo).toBe(step);

    // A press that barely moves stays a click, which opens the rule.
    const at = middle('r3');
    pointer('pointerdown', card('r3'), at);
    pointer('pointermove', scroll, { clientX: at.clientX + 2, clientY: at.clientY });
    pointer('pointerup', scroll, at);
    click(card('r3'));
    expect(card('r3').getAttribute('aria-current')).toBe('true');
    expect(history.nextUndo).toBe(step);

    // The last rule on at the start dragged out leaves its column standing empty, which takes it back.
    drag('r1', middle('r3'));
    expect(ruleOf(model, 'r1').active).toBeUndefined();
    expect(document.querySelector('.editor-flow__heading')?.textContent).toBe('Od początku');
    drag('r1', firstColumn);
    expect(ruleOf(model, 'r1').active).toBe(true);
    history.undo();
    history.undo();
    expect(history.nextUndo).toBe(step);
  });

  it('forgets a press released outside the view before it dragged', async () => {
    const { history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    const from = middle('r2');
    pointer('pointerdown', card('r2'), from);
    // The release outside the view never reaches it; the next move comes with no button held.
    const away = { clientX: from.clientX + PAST_THRESHOLD, clientY: from.clientY };
    pointer('pointermove', scroll, away, NO_BUTTONS);
    expect(document.querySelector('.editor-flow__ghost')).toBeNull();
    pointer('pointermove', scroll, middle('r1'), NO_BUTTONS);
    pointer('pointerup', scroll, middle('r1'));
    expect(document.querySelector('.editor-flow__ghost')).toBeNull();
    expect(history.nextUndo).toBe(step);

    // A cancelled press drags nothing either.
    pointer('pointerdown', card('r2'), from);
    pointer('pointercancel', scroll, from);
    pointer('pointermove', scroll, away);
    expect(document.querySelector('.editor-flow__ghost')).toBeNull();
  });

  it('keeps the link handle on the open card without a hover', async () => {
    await openFlow(viewed);
    click(card('r3'));
    const tools = [...document.querySelectorAll<HTMLElement>('.editor-flow__card-tools')];
    const shown = tools.filter((each) => !each.hidden);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.style.top).toBe(card('r3').style.top);
    // Another card hovered has tools of its own; the open card keeps its handle.
    hover('r2');
    expect(tools.filter((each) => !each.hidden)).toHaveLength(2);
  });

  it("hooks a selected arrow's end onto another card in one step, refusing a link drawn already", async () => {
    const { model, history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    const grip = () => document.querySelector<HTMLElement>('.editor-flow__grip');
    const at = (node: HTMLElement) => ({
      clientX: Number.parseFloat(node.style.left),
      clientY: Number.parseFloat(node.style.top),
    });
    const hook = (to: { clientX: number; clientY: number }, release = true): void => {
      const from = grip();
      if (from === null || from.hidden) throw new Error('no grip on the selected arrow');
      pointer('pointerdown', from, at(from));
      pointer('pointermove', scroll, to);
      if (release) pointer('pointerup', scroll, to);
    };
    const selectArrow = (index: number) =>
      click(document.querySelectorAll('.editor-flow__hit')[index] as Element);

    // r1 switches r2 on: the grip stands on the arrow's head at r2, and moves the link onto r4.
    selectArrow(0);
    expect(grip()?.hidden).toBe(false);
    hook(middle('r4'));
    expect(ruleOf(model, 'r1').actions.at(-1)).toEqual({ kind: 'switchOnRule', rule: 'r4' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveLink');
    history.undo();
    expect(history.nextUndo).toBe(step);

    // Empty room, the card it names already and Esc change nothing.
    selectArrow(0);
    hook({ clientX: 1100, clientY: 500 });
    selectArrow(0);
    hook(middle('r2'));
    selectArrow(0);
    hook(middle('r4'), false);
    // r4 stands in r1's column, where the link turns into an arc: the band follows the pointer.
    const bandEnd = () => document.querySelector('.editor-flow__band-line')?.getAttribute('d')?.split('L')[1];
    expect(bandEnd()).toBe(`${middle('r4').clientX} ${middle('r4').clientY}`);
    // r3 stands in another column: the band takes its left edge.
    pointer('pointermove', scroll, middle('r3'));
    expect(bandEnd()).toBe(`${Number.parseFloat(card('r3').style.left)} ${middle('r3').clientY}`);
    pointer('pointermove', scroll, middle('r4'));
    key(document.body, { key: 'Escape' });
    expect(document.querySelector('.editor-flow__band')).toBeNull();
    pointer('pointerup', scroll, middle('r4'));
    expect(history.nextUndo).toBe(step);

    // r1 switching r3 on already, the link from r1 to r2 may not go onto r3: the card shows refused.
    hover('r1');
    pointer('pointerdown', document.querySelector('.editor-flow__link-handle') as HTMLElement, middle('r1'));
    pointer('pointermove', scroll, middle('r3'));
    pointer('pointerup', scroll, middle('r3'));
    click(buttonNamed('włącza'));
    const drawn = history.nextUndo;
    selectArrow(0);
    hook(middle('r3'), false);
    expect(card('r3').classList.contains('is-refused')).toBe(true);
    pointer('pointerup', scroll, middle('r3'));
    expect(card('r3').classList.contains('is-refused')).toBe(false);
    expect(history.nextUndo).toBe(drawn);
  });

  it('lets go of a selected arrow at the overview, which edits nothing', async () => {
    const { model, scroll } = await openFlow(viewed);
    click(document.querySelectorAll('.editor-flow__hit')[0] as Element);
    expect(document.querySelector<HTMLElement>('.editor-flow__unlink')?.hidden).toBe(false);
    showFlowLevel('overview');
    expect(document.querySelector<HTMLElement>('.editor-flow__unlink')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('.editor-flow__grip')?.hidden).toBe(true);
    key(scroll, { key: 'Delete' });
    expect(ruleOf(model, 'r1').actions).toContainEqual({ kind: 'switchOnRule', rule: 'r2' });
    // Back at a level that edits, nothing is selected.
    showFlowLevel(viewed.level);
    expect(document.querySelectorAll('.editor-flow__arrow.is-selected')).toHaveLength(0);
  });

  it('ends a drag or a band under way once the script changes, making nothing on release', async () => {
    const { history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    hover('r2');
    click(buttonNamed('Potem…'));
    // r6 dragged, then taken out by an undo before the release.
    const from = middle('r6');
    pointer('pointerdown', card('r6'), from);
    pointer('pointermove', scroll, { clientX: from.clientX, clientY: from.clientY + PAST_THRESHOLD });
    expect(document.querySelector('.editor-flow__ghost')).not.toBeNull();
    history.undo();
    expect(document.querySelector('.editor-flow__ghost')).toBeNull();
    pointer('pointerup', scroll, middle('r1'));
    expect(history.nextUndo).toBe(step);
    // A band drawn from r4 when a redo changes the script draws nothing.
    hover('r4');
    pointer('pointerdown', document.querySelector('.editor-flow__link-handle') as HTMLElement, middle('r4'));
    pointer('pointermove', scroll, middle('r2'));
    expect(document.querySelector('.editor-flow__band')).not.toBeNull();
    history.redo();
    expect(document.querySelector('.editor-flow__band')).toBeNull();
    pointer('pointerup', scroll, middle('r2'));
    expect(document.querySelector('.editor-flow__link-menu')).toBeNull();
    history.undo();
    expect(history.nextUndo).toBe(step);
  });

  it('takes the dragged mark off a card scrolled away during its drag', async () => {
    const LONG_COLUMN = 150;
    const rules = Array.from({ length: LONG_COLUMN }, (_, at) => ({
      id: `r${at + 1}`,
      active: true,
      require: 'all',
      conditions: [],
      actions: [],
    }));
    const { scroll } = await openFlow(
      viewed,
      ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] }),
    );
    const scrolledTo = async (top: number) => {
      scroll.scrollTop = top;
      scroll.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    };
    const top = scroll.scrollTop;
    const dragged = card(document.querySelector<HTMLElement>('.editor-flow__card')?.dataset.rule ?? '');
    const from = middle(dragged.dataset.rule ?? '');
    pointer('pointerdown', dragged, from);
    pointer('pointermove', scroll, { clientX: from.clientX, clientY: from.clientY + PAST_THRESHOLD });
    expect(dragged.classList.contains('is-dragged')).toBe(true);
    // Down past the column's end, which takes every card away, then back once Esc ended the drag.
    await scrolledTo(LONG_COLUMN * from.clientY);
    expect(dragged.isConnected).toBe(false);
    key(document.body, { key: 'Escape' });
    await scrolledTo(top);
    expect([dragged.isConnected, dragged.classList.contains('is-dragged')]).toEqual([true, false]);
  });

  it('moves a card up or down its column in the rule order of its folder, in one step', async () => {
    const { model, history, scroll } = await openFlow(viewed);
    const step = history.nextUndo;
    const order = () => rulesOf(model).map((rule) => rule.id);
    const line = () => document.querySelector<HTMLElement>('.editor-flow__order-line');
    const above = (rule: string) => ({ ...middle(rule), clientY: middle(rule).clientY - PAST_THRESHOLD * 2 });
    // r4 and r5 of folder „Koniec” never come into play: r5 dragged above r4 goes before it.
    const from = middle('r5');
    card('r5').focus();
    pointer('pointerdown', card('r5'), from);
    pointer('pointermove', scroll, { clientX: from.clientX, clientY: from.clientY - PAST_THRESHOLD });
    pointer('pointermove', scroll, above('r4'));
    expect(line()?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.editor-flow__start-drop')?.hidden).toBe(true);
    pointer('pointerup', scroll, above('r4'));
    expect(order()).toEqual(['r1', 'r2', 'r3', 'r5', 'r4']);
    expect(history.nextUndo?.name.key).toBe('rules.steps.moveRule');
    // The relaid column took the pressed card: the keyboard stays in the flow, where Esc is the window's.
    expect(document.activeElement).toBe(scroll);
    history.undo();
    expect(order()).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(history.nextUndo).toBe(step);
  });
});
