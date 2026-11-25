// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GRID_FROM_ZOOM,
  HEIGHT_NUMBERS_FROM_ZOOM,
  HEX_MARKS_FROM_ZOOM,
} from '../../../../src/entries/editor/layers/catalogue.js';
import { createViewBar } from '../../../../src/entries/editor/shell/view-bar.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../support/keyboard-focus.js';

const HEIGHTS = { low: 12, high: 87 };

async function viewBar() {
  const words = await loadEditorMessages('eng');
  const bar = createViewBar(words.shell, HEIGHTS, () => {});
  document.body.append(bar.element);
  const toggles = [...bar.element.querySelectorAll('button')];
  return { bar, toggles };
}

afterEach(() => {
  vi.restoreAllMocks();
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
    expect(rows[4]?.textContent).toMatch(/^The marks show from 50\s?% zoom \(now 25\s?%\)\.$/);
    bar.setZoom(HEX_MARKS_FROM_ZOOM);
    expect(bar.legend.querySelectorAll('li')).toHaveLength(4);
  });
});
