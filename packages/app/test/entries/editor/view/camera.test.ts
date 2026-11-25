// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { zoomKeyOf } from '../../../../src/entries/editor/view/camera.js';

/** The answer for a keydown dispatched at `target`, so the event carries it as a browser's does. */
function keyAt(target: EventTarget, init: KeyboardEventInit): ReturnType<typeof zoomKeyOf> | undefined {
  let answer: ReturnType<typeof zoomKeyOf> | undefined;
  const listen = (event: Event): void => {
    answer = zoomKeyOf(event as KeyboardEvent);
  };
  target.addEventListener('keydown', listen, { once: true });
  target.dispatchEvent(new KeyboardEvent('keydown', init));
  return answer;
}

describe('zoomKeyOf', () => {
  it('reads Ctrl or Cmd with plus, its unshifted key, the keypad plus, minus and 0, and nothing else', () => {
    const page = document.body;
    expect(keyAt(page, { ctrlKey: true, key: '+' })).toBe(1);
    expect(keyAt(page, { metaKey: true, key: '=' })).toBe(1);
    expect(keyAt(page, { ctrlKey: true, key: 'Add', code: 'NumpadAdd' })).toBe(1);
    expect(keyAt(page, { ctrlKey: true, key: '-' })).toBe(-1);
    expect(keyAt(page, { metaKey: true, key: '0' })).toBe('actualSize');
    expect(keyAt(page, { key: '+' })).toBeNull();
    expect(keyAt(page, { ctrlKey: true, altKey: true, key: '+' })).toBeNull();
  });

  it('leaves the zoom keys to a text field', () => {
    const field = document.body.appendChild(document.createElement('input'));
    expect(keyAt(field, { ctrlKey: true, key: '+', bubbles: true })).toBeNull();
  });
});
