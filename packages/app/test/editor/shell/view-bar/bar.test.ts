// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewLayerId } from '../../../../src/editor/layers/catalogue.js';
import { createViewBar } from '../../../../src/editor/shell/view-bar/bar.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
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
  it('walks its toggles with the arrows only while the keyboard holds the focus, the list hidden while all show', async () => {
    focusArrivesBy('keyboard');
    const { bar, toggles, strip, wheel } = await viewBar();
    layOut(strip, toggles, toggles.length * TOGGLE_PX);
    expect(bar.more.hidden).toBe(true);
    toggles[0]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[1]);
    // The wheel toggle comes last in the walk.
    toggles.at(-1)?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(wheel);
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[0]);

    vi.restoreAllMocks();
    focusArrivesBy('click');
    toggles[1]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(toggles[1]);
  });

  it('takes a toggle the bar has no room for out of sight, the walk and the tab order, and counts it on the list button', async () => {
    focusArrivesBy('keyboard');
    const { bar, toggles, strip, row, switched, wheel } = await viewBar();
    const kept = 3;
    const last = toggles.at(-1);
    last?.focus();
    layOut(strip, toggles, kept * TOGGLE_PX);
    expect(toggles.map((toggle) => toggle.inert)).toEqual(toggles.map((_, at) => at >= kept));
    expect(toggles.filter((toggle) => toggle.inert).every((toggle) => toggle.tabIndex === -1)).toBe(true);
    expect([bar.more.hidden, bar.more.textContent]).toEqual([false, `+${toggles.length - kept}`]);
    // The keyboard on a toggle that left goes to the list's button, never to the page.
    expect(document.activeElement).toBe(bar.more);
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(wheel);
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[0]);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(document.activeElement).toBe(toggles[kept - 1]);

    const layer = last?.dataset.layer as ViewLayerId;
    row(layer)?.click();
    expect(switched).toEqual([[layer, true]]);
    expect([last?.getAttribute('aria-pressed'), row(layer)?.getAttribute('aria-pressed')]).toEqual([
      'true',
      'true',
    ]);
  });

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

  it('leaves no toggle in the tab order once the strip has no room at all', async () => {
    const { bar, toggles, strip } = await viewBar();
    layOut(strip, toggles, 0);
    expect(toggles.every((toggle) => toggle.inert && toggle.tabIndex === -1)).toBe(true);
    expect(bar.more.tabIndex).toBe(0);
  });

  it('names each toggle and its key, and switches the two ground washes in turn', async () => {
    const { bar, toggles, row, switched } = await viewBar();
    const flat = toggles.find((toggle) => toggle.dataset.layer === 'flat');
    expect(flat?.getAttribute('aria-label')).toBe('Ground kinds');
    expect(flat?.getAttribute('aria-keyshortcuts')).toBe('V');
    expect(flat?.dataset.tip?.split('\n')[0]).toBe('Ground kinds (V)');
    expect(row('flat')?.textContent).toBe('Ground kindsV');

    bar.toggle('walk');
    bar.toggle('starts');
    expect(switched).toEqual([
      ['walk', true],
      ['walk', false],
      ['starts', true],
    ]);
    expect([bar.isOn('walk'), bar.isOn('starts')]).toEqual([false, true]);
    expect(row('walk')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the legend of the layers that are on', async () => {
    const { bar } = await viewBar();
    expect(bar.legend.hidden).toBe(true);
    bar.toggle('heights');
    expect(bar.legend.hidden).toBe(false);
    expect(bar.legend.querySelector('[data-sign="heights"]')?.textContent).toBe(
      'The lighter, the higher: from 12 to 87.',
    );
  });
});
