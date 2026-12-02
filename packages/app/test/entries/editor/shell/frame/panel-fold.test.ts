// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { watchFoldedClick } from '../../../../../src/entries/editor/shell/frame/panel-fold.js';

const lifetime = new AbortController();
afterEach(() => document.body.replaceChildren());

describe('a click of the map with the panel folded', () => {
  it('shows the panel where it selected something, a drag or an empty click leaving it folded', () => {
    const canvas = document.body.appendChild(document.createElement('canvas'));
    let selected = false;
    let shown = 0;
    watchFoldedClick(
      {
        canvas,
        // One node a hundred px.
        nodeAt: (clientX, clientY) => ({ col: Math.floor(clientX / 100), row: Math.floor(clientY / 100) }),
        watching: () => true,
        selected: () => selected,
        show: () => shown++,
      },
      lifetime.signal,
    );
    const click = (from: number, to: number): void => {
      canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: from, clientY: 10 }));
      canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: to, clientY: 10 }));
    };
    click(10, 20);
    selected = true;
    click(10, 250);
    expect(shown).toBe(0);
    click(10, 20);
    expect(shown).toBe(1);
  });
});
