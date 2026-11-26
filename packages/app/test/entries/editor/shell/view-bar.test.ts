// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GRID_FROM_ZOOM,
  HAND_FIXED_ROWS,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_MARKS_FROM_ZOOM,
} from '../../../../src/entries/editor/layers/catalogue.js';
import { createViewBar } from '../../../../src/entries/editor/shell/view-bar.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../support/keyboard-focus.js';

const HEIGHTS = { low: 12, high: 87 };

/** A ResizeObserver the test resizes by hand. */
const resized: (() => void)[] = [];
class HandResizes {
  constructor(callback: () => void) {
    resized.push(callback);
  }
  observe(): void {}
  disconnect(): void {}
}

async function viewBar(view = document.createElement('div')) {
  const words = await loadEditorMessages('eng');
  const bar = createViewBar(words.shell, HEIGHTS, view, () => {});
  view.append(bar.element);
  document.body.append(view);
  const toggles = [...bar.element.querySelectorAll<HTMLButtonElement>('.editor-viewbar__layer')];
  return { bar, toggles };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', HandResizes));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resized.length = 0;
  document.body.replaceChildren();
});

describe('the view bar', () => {
  it('walks its toggles with the arrows only while the keyboard holds the focus', async () => {
    focusArrivesBy('keyboard');
    const { toggles } = await viewBar();
    toggles[0]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(toggles[1]);

    vi.restoreAllMocks();
    focusArrivesBy('click');
    toggles[0]?.focus();
    expect(pressOnFocus('ArrowRight')).toBe(false);
    expect(document.activeElement).toBe(toggles[0]);
  });

  it("names the map's heights, and from which zoom a layer draws only while the view is farther out", async () => {
    const { bar } = await viewBar();
    bar.toggle('grid');
    bar.toggle('heights');
    const rows = (): string[] => [...bar.legend.querySelectorAll('li')].map((row) => row.textContent ?? '');

    bar.setZoom(GRID_FROM_ZOOM / 2);
    expect(rows()[1]).toMatch(/^The grid shows from 35\s?% zoom \(now 18\s?%\)\.$/);
    expect(rows()[2]).toBe('The lighter, the higher: from 12 to 87.');
    expect(rows()[3]).toMatch(/^The numbers show from 150\s?% zoom/);

    bar.setZoom(HEIGHT_NUMBERS_FROM_ZOOM);
    expect(rows()).toEqual([
      'Hex grid: one mesh is one hex of the "Position" reading.',
      'The lighter, the higher: from 12 to 87.',
    ]);
  });

  it('gives each state of „Chodzenie i budowa” a row with its sign, and says from which zoom the marks show', async () => {
    const { bar } = await viewBar();
    bar.toggle('walk');
    bar.setZoom(HEX_MARKS_FROM_ZOOM / 2);
    const rows = [...bar.legend.querySelectorAll('li')];
    expect(rows.map((row) => row.dataset.sign ?? null)).toEqual(['build', 'walk', 'blocked', 'water', null]);
    expect(rows[4]?.textContent).toMatch(/^The marks show from 35\s?% zoom \(now 18\s?%\)\.$/);
    bar.setZoom(HEX_MARKS_FROM_ZOOM);
    expect(bar.legend.querySelectorAll('li')).toHaveLength(4);
  });

  it('explains after the layers the rings the open stage draws, until it clears them', async () => {
    const { bar } = await viewBar();
    bar.toggle('starts');
    bar.setStageRows(['startRing', 'gapRing']);
    const rows = () => [...bar.legend.querySelectorAll('li')].map((row) => row.dataset.sign ?? null);
    expect(rows()).toEqual(['ring', 'startRing', 'gapRing']);
    expect(bar.legend.querySelector('[data-sign="gapRing"]')?.textContent).toContain('36 hexes');
    bar.setStageRows([]);
    expect(rows()).toEqual(['ring']);
  });

  it('explains „Rodzaje podłoża”’s dot in place of its own row once a cell is fixed by hand, and back', async () => {
    const { bar } = await viewBar();
    bar.toggle('flat');
    const rows = () => [...bar.legend.querySelectorAll('li')].map((row) => row.dataset.sign ?? null);
    expect(rows()).toEqual(['flat']);
    bar.setLayerRows('flat', HAND_FIXED_ROWS);
    expect(rows()).toEqual(['picked']);
    expect(bar.legend.textContent).toContain('dot: a cell fixed by hand');
    bar.setLayerRows('flat', null);
    expect(rows()).toEqual(['flat']);
  });

  it("folds the legend in a narrow view until the author opens it, then keeps the author's choice", async () => {
    const view = document.createElement('div');
    view.dataset.narrow = '';
    const { bar } = await viewBar(view);
    bar.toggle('occupied');
    const head = bar.legend.querySelector('button');
    const rows = bar.legend.querySelector('ul');
    expect([head?.getAttribute('aria-expanded'), rows?.hidden]).toEqual(['false', true]);
    // Its rows are announced as they change.
    expect(rows?.getAttribute('aria-live')).toBe('polite');

    head?.click();
    expect([head?.getAttribute('aria-expanded'), rows?.hidden]).toEqual(['true', false]);
    // The view stays narrow as it is laid out again.
    for (const resize of resized) resize();
    expect(rows?.hidden).toBe(false);
  });

  it('shows the legend open in a wide view', async () => {
    const { bar } = await viewBar();
    bar.toggle('walk');
    expect(bar.legend.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
  });
});
