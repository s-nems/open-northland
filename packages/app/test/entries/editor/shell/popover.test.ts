// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createPopover } from '../../../../src/entries/editor/shell/popover.js';

/** A frame with the popover's control, a way out in the popover, and a control after both. */
function framed() {
  const frame = document.body.appendChild(document.createElement('div'));
  const anchor = frame.appendChild(document.createElement('button'));
  const after = frame.appendChild(document.createElement('button'));
  const popover = createPopover(frame, anchor, 'help', 'Help');
  const leave = popover.body.appendChild(document.createElement('button'));
  return { anchor, after, popover, leave };
}

afterEach(() => document.body.replaceChildren());

describe('a popover', () => {
  it('takes the focus itself, so no key presses a control in it by accident', () => {
    const { anchor, popover, leave } = framed();
    popover.toggle();
    expect(popover.open).toBe(true);
    expect(document.activeElement).toBe(popover.body);
    expect(document.activeElement).not.toBe(leave);
    expect(anchor.nextElementSibling).toBe(popover.body);
  });

  it('closes when the focus leaves it, and hands the keyboard back when its control closes it', () => {
    const { anchor, after, popover, leave } = framed();
    popover.toggle();
    leave.focus();
    expect(popover.open).toBe(true);
    after.focus();
    expect(popover.open).toBe(false);
    expect(anchor.getAttribute('aria-expanded')).toBe('false');

    popover.toggle();
    popover.toggle();
    expect(popover.open).toBe(false);
    expect(document.activeElement).toBe(anchor);
  });
});
