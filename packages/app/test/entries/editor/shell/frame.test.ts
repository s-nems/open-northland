// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellFrame } from '../../../../src/entries/editor/shell/frame.js';
import {
  PANEL_DEFAULT_PX,
  PANEL_KEY_STEP_PX,
  panelMinimum,
} from '../../../../src/entries/editor/shell/layout.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../support/keyboard-focus.js';

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

const FRAME_PX = 1366;

async function frame(stored = PANEL_DEFAULT_PX) {
  const words = await loadEditorMessages('eng');
  const kept: number[] = [];
  const part = (): HTMLElement => document.createElement('div');
  const shell = createShellFrame(
    words.shell,
    { top: part(), panel: part(), status: part() },
    document.createElement('canvas'),
    { onView: () => {} },
    { read: () => stored, store: (width) => kept.push(width) },
  );
  // jsdom lays nothing out: the frame stands 1366 px wide at the interface scale 1.
  Object.defineProperty(shell.element, 'offsetWidth', { value: FRAME_PX });
  shell.element.getBoundingClientRect = () => new DOMRect(0, 0, FRAME_PX, 768);
  document.body.append(shell.element);
  const splitter = shell.element.querySelector<HTMLElement>('[role="separator"]');
  if (splitter === null) throw new Error('the frame has no splitter');
  // jsdom has no pointer capture.
  splitter.setPointerCapture = () => {};
  const width = (): string => shell.element.style.getPropertyValue('--editor-panel-width');
  const stretch = shell.element.querySelector<HTMLButtonElement>('.editor-stretch');
  if (stretch === null) throw new Error('the frame has no stretch button');
  return { shell, splitter, stretch, kept, width, words: words.shell };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', NoResizes));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the shell frame', () => {
  it('sets one panel width for every stage by dragging its edge, keeps it, and puts the default back on a double click', async () => {
    const { shell, splitter, kept, width } = await frame();
    shell.setStage('terrain', false);
    splitter.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
    expect(shell.dragging()).toBe(true);
    splitter.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 900 }));
    splitter.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
    expect(shell.dragging()).toBe(false);
    shell.setStage('rules', true);
    expect(width()).toBe('900px');
    expect(kept.at(-1)).toBe(900);

    // The map keeps its edge in reach however far the panel is dragged.
    splitter.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
    splitter.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: FRAME_PX }));
    expect(Number.parseFloat(width())).toBeLessThan(FRAME_PX);

    shell.setStage('terrain', false);
    splitter.dispatchEvent(new MouseEvent('dblclick'));
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);
  });

  it('holds the Reguły columns side by side on that stage, keeping the width set for the others', async () => {
    const { shell, splitter, kept, width } = await frame();
    const rules = panelMinimum('rules', false);
    shell.setStage('rules', true);
    expect(width()).toBe(`${rules}px`);

    // A drag under the stage's least width stops there; the default stays the default.
    splitter.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
    splitter.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: PANEL_DEFAULT_PX }));
    expect(kept.at(-1)).toBe(rules);
    splitter.dispatchEvent(new MouseEvent('dblclick'));
    expect(kept.at(-1)).toBe(PANEL_DEFAULT_PX);
    expect(width()).toBe(`${rules}px`);
    shell.setStage('terrain', false);
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);

    // While the rule list steps aside for an armed map, its column frees the panel's least width.
    shell.setStage('rules', true);
    shell.setArmed(true);
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);
    shell.setArmed(false);
    expect(width()).toBe(`${rules}px`);
  });

  it('moves the edge with the arrows only under keyboard focus', async () => {
    const { splitter, width } = await frame();
    focusArrivesBy('click');
    splitter.focus();
    expect(pressOnFocus('ArrowRight')).toBe(false);
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);

    vi.restoreAllMocks();
    focusArrivesBy('keyboard');
    splitter.blur();
    splitter.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(width()).toBe(`${PANEL_DEFAULT_PX + PANEL_KEY_STEP_PX}px`);
    expect(pressOnFocus('Enter')).toBe(true);
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);
  });

  it('gives an armed map half of the frame and the panel its width back after', async () => {
    const wide = 1000;
    const { shell, width } = await frame(wide);
    shell.setArmed(true);
    expect(width()).toBe(`${FRAME_PX / 2}px`);
    shell.setArmed(false);
    expect(width()).toBe(`${wide}px`);

    shell.setArmed(true);
    shell.setArmed(false, true);
    expect(width()).toBe(`${FRAME_PX / 2}px`);
  });

  it('stretches the panel over the map on a stage that allows it, keeping the width the author dragged', async () => {
    const dragged = 900;
    const { shell, splitter, stretch, kept, width, words } = await frame(dragged);
    const stretched = (): boolean => shell.element.dataset.stretched !== undefined;
    shell.setStage('terrain', false);
    expect(stretch.hidden).toBe(true);

    shell.setStage('rules', true);
    expect(stretch.hidden).toBe(false);
    expect(stretch.getAttribute('aria-label')).toBe(words.panelStretch);
    stretch.click();
    expect(stretched()).toBe(true);
    expect(splitter.hidden).toBe(true);
    expect(stretch.getAttribute('aria-label')).toBe(words.panelRestore);
    expect(kept).toEqual([]);
    // The other text stage keeps the panel stretched; a map stage gives it its width back for good.
    shell.setStage('texts', true);
    expect(stretched()).toBe(true);
    shell.setStage('objects', false);
    expect(stretched()).toBe(false);
    expect(splitter.hidden).toBe(false);
    shell.setStage('rules', true);
    expect(stretched()).toBe(false);

    stretch.click();
    stretch.click();
    expect(stretched()).toBe(false);
    expect(width()).toBe(`${dragged}px`);
    expect(kept).toEqual([]);
  });

  it('gives the map back when a pick arms it on a stretched panel', async () => {
    const { shell, stretch, width } = await frame();
    shell.setStage('rules', true);
    stretch.click();
    shell.setArmed(true);
    expect(shell.element.dataset.stretched).toBeUndefined();
    shell.setArmed(false);
    expect(width()).toBe(`${panelMinimum('rules', false)}px`);
  });
});
