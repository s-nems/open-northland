// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createShellFrame } from '../../../src/shell/frame/frame.js';
import { PANEL_DEFAULT_PX } from '../../../src/shell/frame/layout.js';

/** The frame's resize callbacks: jsdom lays nothing out, so a test reports a resize itself. */
const resized: (() => void)[] = [];
class ReportedResizes {
  constructor(callback: () => void) {
    resized.push(callback);
  }
  observe(): void {}
  disconnect(): void {}
}

const FRAME_PX = 1366;

async function frame(stored = PANEL_DEFAULT_PX) {
  const words = await loadEditorMessages('eng');
  const kept: number[] = [];
  const folds: string[] = [];
  const part = (): HTMLElement => document.createElement('div');
  const panel = part();
  const shell = createShellFrame(
    words.shell,
    { top: part(), panel, status: part() },
    document.createElement('canvas'),
    {
      onView: () => {},
      onFold: (folded, keyboardInside) =>
        folds.push(`${folded ? 'folded' : 'shown'}${keyboardInside ? ' from inside' : ''}`),
    },
    { read: () => stored, store: (width) => kept.push(width) },
  );
  // jsdom lays nothing out: the frame stands 1366 px wide at the interface scale 1.
  Object.defineProperty(shell.element, 'offsetWidth', { value: FRAME_PX });
  shell.element.getBoundingClientRect = () => new DOMRect(0, 0, FRAME_PX, 768);
  document.body.append(shell.element);
  for (const report of resized) report();
  const splitter = shell.element.querySelector<HTMLElement>('[role="separator"]');
  if (splitter === null) throw new Error('the frame has no splitter');
  // jsdom has no pointer capture.
  splitter.setPointerCapture = () => {};
  const width = (): string => shell.element.style.getPropertyValue('--editor-panel-width');
  const stretch = shell.element.querySelector<HTMLButtonElement>('.editor-stretch');
  if (stretch === null) throw new Error('the frame has no stretch button');
  return { shell, splitter, stretch, panel, kept, folds, width, words: words.shell };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', ReportedResizes));
afterEach(() => {
  resized.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the shell frame', () => {
  it('hides everything but the map for the clean view, with nothing over it, the layout kept', async () => {
    const { shell, width } = await frame();
    shell.setStage('terrain', false);
    shell.setCollapsed(true);
    const over = shell.view.childElementCount;
    shell.setClean(true);
    expect(shell.element.dataset.clean).toBe('');
    expect(shell.view.childElementCount).toBe(over);
    shell.setClean(false);
    expect(shell.element.dataset.clean).toBeUndefined();
    expect(shell.collapsed()).toBe(true);
    expect(width()).toBe(`${PANEL_DEFAULT_PX}px`);
  });
});
