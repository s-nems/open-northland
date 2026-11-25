// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellFrame } from '../../../../src/entries/editor/shell/frame.js';
import type { PaneState } from '../../../../src/entries/editor/shell/layout.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../support/keyboard-focus.js';

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

async function frame() {
  const words = await loadEditorMessages('eng');
  const panes: PaneState[] = [];
  let hiddenByKey = 0;
  const part = (): HTMLElement => document.createElement('div');
  const shell = createShellFrame(
    words.shell,
    { top: part(), panel: part(), status: part() },
    document.createElement('canvas'),
    {
      onView: () => {},
      onPane: (state) => panes.push(state),
      onPaneHiddenByKey: () => hiddenByKey++,
    },
  );
  document.body.append(shell.element);
  const splitter = shell.element.querySelector<HTMLElement>('[role="separator"]');
  if (splitter === null) throw new Error('the frame has no splitter');
  return { shell, panes, splitter, hiddenByKey: () => hiddenByKey };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', NoResizes));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the shell frame', () => {
  it("says when a wide stage's pane hides the map, so the map stops moving and drawing", async () => {
    const { shell, panes } = await frame();
    shell.setStage('terrain');
    // A narrow window opens Rules with its pane closed.
    shell.setStage('rules');
    shell.togglePane();
    shell.togglePane();
    shell.setStage('check');
    expect(panes).toEqual(['side', 'closed', 'open', 'closed', 'side']);
  });

  it('hides the pane with Enter on the splitter only under keyboard focus, then hands the focus on', async () => {
    const { shell, panes, splitter, hiddenByKey } = await frame();
    shell.setStage('rules');
    shell.togglePane();
    focusArrivesBy('click');
    splitter.focus();
    expect(pressOnFocus('Enter')).toBe(false);
    expect(pressOnFocus('ArrowLeft')).toBe(false);
    expect(panes.at(-1)).toBe('open');

    vi.restoreAllMocks();
    focusArrivesBy('keyboard');
    splitter.blur();
    splitter.focus();
    expect(pressOnFocus('Enter')).toBe(true);
    expect(panes.at(-1)).toBe('closed');
    expect(hiddenByKey()).toBe(1);
  });

  it('holds while the splitter is dragged', async () => {
    const { shell, splitter } = await frame();
    // jsdom has no pointer capture.
    splitter.setPointerCapture = () => {};
    shell.setStage('rules');
    splitter.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }));
    expect(shell.dragging()).toBe(true);
    splitter.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
    expect(shell.dragging()).toBe(false);
  });
});
