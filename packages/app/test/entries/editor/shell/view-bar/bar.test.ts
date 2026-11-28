// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewLayerId } from '../../../../../src/entries/editor/layers/catalogue.js';
import { createViewBar } from '../../../../../src/entries/editor/shell/view-bar/bar.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../../support/keyboard-focus.js';

/** A ResizeObserver the test resizes by hand. */
const resized: (() => void)[] = [];
class HandResizes {
  constructor(callback: () => void) {
    resized.push(callback);
  }
  observe(): void {}
  disconnect(): void {}
}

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
  });
  const toggles = [...bar.querySelectorAll<HTMLButtonElement>('.editor-viewbar__layer')];
  const row = (layer: ViewLayerId) =>
    made.list.body.querySelector<HTMLButtonElement>(`.editor-viewbar__row[data-layer="${layer}"]`);
  return { bar: made, toggles, row, switched };
}

/** Lay `toggle` out on the strip's line `line`, as the browser wraps the ones past the bar's room. */
function onLine(toggle: HTMLElement | undefined, line: number): void {
  if (toggle !== undefined)
    Object.defineProperty(toggle, 'offsetTop', { configurable: true, value: line * 34 });
}

beforeEach(() => vi.stubGlobal('ResizeObserver', HandResizes));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resized.length = 0;
  document.body.replaceChildren();
});

describe('the view bar', () => {
  it('walks its toggles and the list button with the arrows only while the keyboard holds the focus', async () => {
    focusArrivesBy('keyboard');
    const { bar, toggles } = await viewBar();
    toggles[0]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[1]);
    toggles.at(-1)?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(bar.more);

    vi.restoreAllMocks();
    focusArrivesBy('click');
    toggles[0]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(toggles[0]);
  });

  it('takes a toggle the top bar has no room for out of the walk, and still switches its layer from the list', async () => {
    focusArrivesBy('keyboard');
    const { bar, toggles, row, switched } = await viewBar();
    const kept = 3;
    for (const [at, toggle] of toggles.entries()) onLine(toggle, at < kept ? 0 : 1);
    const last = toggles.at(-1);
    last?.focus();
    for (const resize of resized) resize();
    expect(toggles.map((toggle) => toggle.inert)).toEqual(toggles.map((_, at) => at >= kept));
    // The keyboard on a toggle that left goes to the list's button, never to the page.
    expect(document.activeElement).toBe(bar.more);
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[0]);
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
