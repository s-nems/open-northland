// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { centralWindowPlacer, createHudWindow } from '../src/window.js';

const SCREEN = { width: 1366, height: 768 };
const WIDTH = 730;
const TALL = 900;
const TOP = 66;

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('central window placer', () => {
  it('centres a fixed-height window on the screen, cut to the room between its top and the beam', () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(SCREEN.width);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(SCREEN.height);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return Number.parseFloat(this.style.height) || 0;
    });
    const plane = document.createElement('div');
    document.body.append(plane);
    const window = createHudWindow(plane, { title: 'Statistics', closeLabel: 'Close', width: WIDTH });
    window.open();
    centralWindowPlacer(window, plane, () => WIDTH, { centred: true, height: TALL, top: TOP })();
    expect(window.element.style.left).toBe(`${(SCREEN.width - WIDTH) / 2}px`);
    expect(window.element.style.top).toBe(`${TOP}px`);
    expect(Number.parseFloat(window.element.style.height)).toBeLessThan(TALL);
  });
});
