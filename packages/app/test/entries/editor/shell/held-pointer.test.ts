// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { watchHeldPointer } from '../../../../src/entries/editor/shell/held-pointer.js';

/** A pointer event with `buttons` held, as the browser sends it; jsdom lacks PointerEvent. */
const pointer = (type: string, buttons: number): Event => new MouseEvent(type, { buttons, bubbles: true });

describe('a pointer button held in the window', () => {
  it('reads a press, a drag and a release anywhere, a release outside the window by the next move, and none after a blur', () => {
    const lifetime = new AbortController();
    const held = watchHeldPointer(window, lifetime.signal);
    const target = document.body.appendChild(document.createElement('canvas'));
    expect(held()).toBe(false);
    target.dispatchEvent(pointer('pointerdown', 1));
    target.dispatchEvent(pointer('pointermove', 1));
    expect(held()).toBe(true);
    target.dispatchEvent(pointer('pointerup', 0));
    expect(held()).toBe(false);

    target.dispatchEvent(pointer('pointerdown', 4));
    // The release happened outside the window; the next move holds no button.
    target.dispatchEvent(pointer('pointermove', 0));
    expect(held()).toBe(false);

    target.dispatchEvent(pointer('pointerdown', 1));
    window.dispatchEvent(new Event('blur'));
    expect(held()).toBe(false);
    lifetime.abort();
    target.dispatchEvent(pointer('pointerdown', 1));
    expect(held()).toBe(false);
  });
});
