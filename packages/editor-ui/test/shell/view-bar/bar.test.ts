// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import type { ViewLayerId } from '../../../src/layers/catalogue.js';
import { createViewBar } from '../../../src/shell/view-bar/bar.js';
import { focusArrivesBy, pressOnFocus } from '../../support/keyboard-focus.js';

/** A ResizeObserver the test resizes by hand. */
const resized: (() => void)[] = [];
class HandResizes {
  constructor(callback: () => void) {
    resized.push(callback);
  }
  observe(): void {}
  disconnect(): void {}
}

/** A toggle's side, as the bar lays it out. */
const TOGGLE_PX = 32;

async function viewBar() {
  const words = await loadEditorMessages('eng');
  const frame = document.body.appendChild(document.createElement('div'));
  const bar = frame.appendChild(document.createElement('div'));
  const view = frame.appendChild(document.createElement('div'));
  const switched: [ViewLayerId, boolean][] = [];
  const made = createViewBar({
    words: words.shell,
    bar,
    frame,
    view,
    heights: () => ({ low: 12, middle: 40, high: 87, below: false, above: false }),
    onLayer: (layer, on) => switched.push([layer, on]),
    seeThroughKey: 'Tab',
    wheelSizes: false,
    onWheel: () => {},
  });
  const toggles = [
    ...bar.querySelectorAll<HTMLButtonElement>('.editor-viewbar__strip .editor-viewbar__layer'),
  ];
  const strip = bar.querySelector<HTMLElement>('.editor-viewbar__strip');
  const row = (layer: ViewLayerId) =>
    made.list.body.querySelector<HTMLButtonElement>(`.editor-viewbar__row[data-layer="${layer}"]`);
  const wheel = bar.querySelector<HTMLButtonElement>('.editor-viewbar__wheel');
  return { bar: made, toggles, strip, row, switched, wheel, words: words.shell };
}

/** Lay the strip out `width` px wide with the toggles in one line from its right edge, as the browser
 *  does with the line's room left over at its start, and tell the bar. */
function layOut(strip: HTMLElement | null, toggles: readonly HTMLElement[], width: number): void {
  const box = (left: number, top: number, side: number, height: number) => () =>
    ({ left, top, right: left + side, bottom: top + height, width: side, height }) as DOMRect;
  if (strip !== null) strip.getBoundingClientRect = box(0, 0, width, TOGGLE_PX);
  const fit = Math.floor(width / TOGGLE_PX);
  for (const [at, toggle] of toggles.entries()) {
    // The ones past the room wrap onto the next line, the last of them first.
    const line = at < fit ? 0 : 1;
    const left = width - (Math.min(fit, toggles.length) - (at % Math.max(1, fit))) * TOGGLE_PX;
    toggle.getBoundingClientRect = box(line === 0 ? left : 0, line * TOGGLE_PX, TOGGLE_PX, TOGGLE_PX);
  }
  for (const resize of resized) resize();
}

beforeEach(() => vi.stubGlobal('ResizeObserver', HandResizes));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resized.length = 0;
  document.body.replaceChildren();
});

describe('the view bar', () => {
  it('walks an added control while it shows, and hands the tab stop on when it hides', async () => {
    focusArrivesBy('keyboard');
    const { bar, toggles, strip, wheel } = await viewBar();
    const added = document.createElement('button');
    const show = bar.addControl(added);
    layOut(strip, toggles, toggles.length * TOGGLE_PX);
    toggles.at(-1)?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(added);
    expect(added.tabIndex).toBe(0);
    show(false);
    expect([added.tabIndex, toggles[0]?.tabIndex]).toEqual([-1, 0]);
    toggles.at(-1)?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(wheel);
  });
});
