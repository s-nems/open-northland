// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GRID_FROM_ZOOM,
  HAND_FIXED_ROWS,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_MARKS_FROM_ZOOM,
  type ViewLayerId,
} from '../../../../../src/entries/editor/layers/catalogue.js';
import type { HeightRange } from '../../../../../src/entries/editor/layers/land-heights.js';
import { createLegend } from '../../../../../src/entries/editor/shell/view-bar/legend.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** A ResizeObserver the test resizes by hand. */
const resized: (() => void)[] = [];
class HandResizes {
  constructor(callback: () => void) {
    resized.push(callback);
  }
  observe(): void {}
  disconnect(): void {}
}

async function legendOf(
  layers: readonly ViewLayerId[],
  view = document.createElement('div'),
  heights: HeightRange = { low: 12, middle: 40, high: 87, below: false, above: false },
) {
  const words = await loadEditorMessages('eng');
  const read = vi.fn(() => heights);
  const legend = createLegend(words.shell, read, view);
  legend.show(new Set(layers));
  document.body.append(view, legend.element);
  const rows = () => [...legend.element.querySelectorAll('li')];
  return { legend, rows, read };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', HandResizes));
afterEach(() => {
  vi.unstubAllGlobals();
  resized.length = 0;
  document.body.replaceChildren();
});

describe('the legend', () => {
  it("names the map's heights, and from which zoom a layer draws only while the view is farther out", async () => {
    const { legend, rows } = await legendOf(['grid', 'heights']);
    const texts = () => rows().map((row) => row.textContent ?? '');

    legend.setZoom(GRID_FROM_ZOOM / 2);
    expect(texts()[0]).toBe('The lighter, the higher: from 12 to 87.');
    expect(texts()[1]).toMatch(/^The numbers show from 150\s?% zoom/);
    expect(texts()[3]).toMatch(/^The grid shows from 35\s?% zoom \(now 18\s?%\)\.$/);

    legend.setZoom(HEIGHT_NUMBERS_FROM_ZOOM);
    expect(texts()).toEqual([
      'The lighter, the higher: from 12 to 87.',
      'Hex grid: one mesh is one hex of the "Position" reading.',
    ]);
  });

  it('reads the heights only while „Wysokości” is on', async () => {
    const { legend, read } = await legendOf(['grid', 'walk']);
    legend.setZoom(2);
    expect(read).not.toHaveBeenCalled();
    legend.show(new Set(['heights']));
    expect(read).toHaveBeenCalled();
  });

  it('gives land of one height one swatch with that height', async () => {
    const view = document.createElement('div');
    const { rows } = await legendOf(['heights'], view, {
      low: 50,
      middle: 50,
      high: 50,
      below: false,
      above: false,
    });
    expect([rows()[0]?.dataset.sign, rows()[0]?.textContent]).toEqual([
      'heightsFlat',
      'The height is 50 everywhere.',
    ]);
  });

  it('marks an end of the heights some land lies past', async () => {
    const view = document.createElement('div');
    const { rows } = await legendOf(['heights'], view, {
      low: 4,
      middle: 15,
      high: 52,
      below: false,
      above: true,
    });
    expect(rows()[0]?.textContent).toBe('The lighter, the higher: from 4 to ≥ 52.');
  });

  it('gives each state of „Chodzenie i budowa” a row with its sign, and says from which zoom the marks show', async () => {
    const { legend, rows } = await legendOf(['walk']);
    legend.setZoom(HEX_MARKS_FROM_ZOOM / 2);
    expect(rows().map((row) => row.dataset.sign ?? null)).toEqual([
      'build',
      'walk',
      'blocked',
      'water',
      null,
    ]);
    expect(rows()[4]?.textContent).toMatch(/^The marks show from 35\s?% zoom \(now 18\s?%\)\.$/);
    legend.setZoom(HEX_MARKS_FROM_ZOOM);
    expect(rows()).toHaveLength(4);
  });

  it('explains after the layers the rings the open stage draws, until it clears them', async () => {
    const { legend, rows } = await legendOf(['starts']);
    legend.setStageRows(['startRing', 'gapRing']);
    const signs = () => rows().map((row) => row.dataset.sign ?? null);
    expect(signs()).toEqual(['ring', 'startRing', 'gapRing']);
    expect(legend.element.querySelector('[data-sign="gapRing"]')?.textContent).toContain('36 hexes');
    legend.setStageRows([]);
    expect(signs()).toEqual(['ring']);
  });

  it('explains „Rodzaje podłoża”’s dot in place of its own row once a cell is fixed by hand, and back', async () => {
    const { legend, rows } = await legendOf(['flat']);
    const signs = () => rows().map((row) => row.dataset.sign ?? null);
    expect(signs()).toEqual(['flat']);
    legend.setLayerRows('flat', HAND_FIXED_ROWS);
    expect(signs()).toEqual(['picked']);
    expect(legend.element.textContent).toContain('dot: a cell fixed by hand');
    legend.setLayerRows('flat', null);
    expect(signs()).toEqual(['flat']);
  });

  it('hides with no layer on', async () => {
    const { legend } = await legendOf([]);
    expect(legend.element.hidden).toBe(true);
    legend.show(new Set(['grid']));
    expect(legend.element.hidden).toBe(false);
  });

  it("folds in a narrow view until the author opens it, then keeps the author's choice", async () => {
    const view = document.createElement('div');
    view.dataset.narrow = '';
    const { legend } = await legendOf(['occupied'], view);
    const head = legend.element.querySelector('button');
    const rows = legend.element.querySelector('ul');
    expect([head?.getAttribute('aria-expanded'), rows?.hidden]).toEqual(['false', true]);
    // Its rows are announced as they change.
    expect(rows?.getAttribute('aria-live')).toBe('polite');

    head?.click();
    expect([head?.getAttribute('aria-expanded'), rows?.hidden]).toEqual(['true', false]);
    // The view stays narrow as it is laid out again.
    for (const resize of resized) resize();
    expect(rows?.hidden).toBe(false);
  });

  it('shows open in a wide view', async () => {
    const { legend } = await legendOf(['walk']);
    expect(legend.element.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
  });
});
