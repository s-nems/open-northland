// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createPopover } from '../../../src/editor/controls/popover.js';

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

/** A popover in a column from 100 px down to `bottom` of a 700 px frame, its control at `at` px down the
 *  frame, less what the column scrolled. */
function columned(at: number, bottom = 700) {
  const frame = document.body.appendChild(document.createElement('div'));
  const column = frame.appendChild(document.createElement('div'));
  const anchor = column.appendChild(document.createElement('button'));
  Object.defineProperties(frame, { offsetWidth: { value: 1000 }, offsetHeight: { value: 700 } });
  frame.getBoundingClientRect = () => box(0, 700) as DOMRect;
  column.getBoundingClientRect = () => box(100, bottom) as DOMRect;
  anchor.getBoundingClientRect = () => box(at - column.scrollTop, at + 30 - column.scrollTop) as DOMRect;
  return { column, popover: createPopover(frame, anchor, 'menu', 'Menu', { within: () => column }) };
}

/** A box at `top` down to `bottom` in client px, the frame's width across. */
const box = (top: number, bottom: number) => ({
  top,
  bottom,
  left: 0,
  right: 1000,
  width: 1000,
  height: bottom - top,
});

describe('a popover', () => {
  it('takes the focus itself, so no key presses a control in it by accident', () => {
    const { anchor, popover, leave } = framed();
    popover.toggle();
    expect(popover.open).toBe(true);
    expect(document.activeElement).toBe(popover.body);
    expect(document.activeElement).not.toBe(leave);
    expect(anchor.nextElementSibling).toBe(popover.body);
  });

  it('keeps its column still and cuts itself to the roomier side where that holds the least room', () => {
    const { column, popover } = columned(400);
    Object.defineProperty(popover.body, 'offsetHeight', { value: 400 });
    popover.toggle();
    // Below the control 258 px are free and above it 288, of the 400 it needs: it stands above, cut.
    expect([column.scrollTop, popover.body.style.top, popover.body.style.maxHeight]).toEqual([
      0,
      '108px',
      '288px',
    ]);
  });

  it('scrolls its column only where neither side has the least room, never past the top', () => {
    // The column spans 100 to 500 px: the control at 300 px has 158 px free below and 188 above.
    const { column, popover } = columned(300, 500);
    Object.defineProperty(popover.body, 'offsetHeight', { value: 400 });
    popover.toggle();
    // It takes the control up 82 px, to 240 px below it, and stands there cut to that room.
    expect([column.scrollTop, popover.body.style.top, popover.body.style.maxHeight]).toEqual([
      82,
      '252px',
      '240px',
    ]);
  });

  it('keeps inside its column across too, narrowed to it where it is wider', () => {
    const frame = document.body.appendChild(document.createElement('div'));
    const column = frame.appendChild(document.createElement('div'));
    const anchor = column.appendChild(document.createElement('button'));
    Object.defineProperties(frame, { offsetWidth: { value: 1000 }, offsetHeight: { value: 700 } });
    frame.getBoundingClientRect = () => box(0, 700) as DOMRect;
    // The column spans 400 to 900 px; the control stands at 700 px, too far right for 340 px.
    column.getBoundingClientRect = () => ({ ...box(0, 700), left: 400, right: 900 }) as DOMRect;
    anchor.getBoundingClientRect = () => ({ ...box(100, 130), left: 700, right: 760 }) as DOMRect;
    const popover = createPopover(frame, anchor, 'menu', 'Menu', { within: () => column });
    Object.defineProperties(popover.body, { offsetHeight: { value: 200 }, offsetWidth: { value: 340 } });
    popover.toggle();
    expect([popover.body.style.left, popover.body.style.maxWidth]).toEqual(['552px', '484px']);
  });

  it('stands left of what it is beside where it would cover it', () => {
    const frame = document.body.appendChild(document.createElement('div'));
    const anchor = frame.appendChild(document.createElement('button'));
    const minimap = frame.appendChild(document.createElement('div'));
    Object.defineProperties(frame, { offsetWidth: { value: 1000 }, offsetHeight: { value: 700 } });
    frame.getBoundingClientRect = () => box(0, 700) as DOMRect;
    // Its control on the bar under the minimap's left edge, the minimap 760 to 1000 px across and 460 down.
    anchor.getBoundingClientRect = () => ({ ...box(670, 700), left: 770, right: 800 }) as DOMRect;
    minimap.getBoundingClientRect = () => ({ ...box(460, 670), left: 760, right: 1000 }) as DOMRect;
    const popover = createPopover(frame, anchor, 'menu', 'Menu', { beside: () => minimap });
    Object.defineProperties(popover.body, { offsetHeight: { value: 300 }, offsetWidth: { value: 260 } });
    popover.toggle();
    // Above its control, it would reach over the minimap: it moves left of it, 4 px apart.
    expect([popover.body.style.left, popover.body.style.top]).toEqual(['496px', '366px']);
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
