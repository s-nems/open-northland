// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { centralWindowPlacer, createHudWindow } from '../src/window.js';

const SCREEN = { width: 1366, height: 768 };
const NARROW = 680;
const WIDE = 992;
const TALL = 760;

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('central window placer', () => {
  it('keeps the left edge of the narrow layout when the window widens, so it grows to the right', () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(SCREEN.width);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.height);
    const plane = document.createElement('div');
    document.body.append(plane);
    const window = createHudWindow(plane, { title: 'Statistics', closeLabel: 'Close', width: NARROW });
    window.open();
    let width = NARROW;
    const place = centralWindowPlacer(window, plane, () => width, { leftEdgeWidth: NARROW, height: TALL });
    place();
    const left = window.element.style.left;
    width = WIDE;
    place();
    expect(window.element.style.left).toBe(left);
    expect(window.element.style.width).toBe(`${WIDE}px`);
    expect(Number.parseFloat(window.element.style.height)).toBeLessThan(TALL);
  });
});
