// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStatusBar } from '../../../../src/entries/editor/shell/status-bar.js';
import { EDITOR_ZOOM_RANGE } from '../../../../src/entries/editor/view/camera.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

async function statusBar() {
  const words = await loadEditorMessages('eng');
  const zooms: number[] = [];
  const bar = createStatusBar(words.shell, { width: 120, height: 80 }, document.createElement('div'), {
    undo: () => {},
    redo: () => {},
    openCheck: () => {},
    zoom: (direction) => zooms.push(direction),
  });
  document.body.append(bar.element);
  const [zoomOut, zoomIn] = [...bar.element.querySelectorAll<HTMLButtonElement>('.editor-zoom button')];
  if (zoomOut === undefined || zoomIn === undefined) throw new Error('the bar has no zoom buttons');
  const position = (): string => bar.element.querySelector('.editor-position span')?.textContent ?? '';
  return { bar, zooms, zoomOut, zoomIn, position };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', NoResizes));
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the status bar', () => {
  it('refuses a zoom past the range and names the bound it stands at', async () => {
    const { bar, zooms, zoomOut, zoomIn } = await statusBar();
    bar.setZoom(EDITOR_ZOOM_RANGE.min);
    expect(zoomOut.getAttribute('aria-disabled')).toBe('true');
    expect(zoomOut.dataset.tip).toMatch(/^Smallest zoom: 20\s?%$/);
    zoomOut.click();
    zoomIn.click();
    bar.setZoom(EDITOR_ZOOM_RANGE.max);
    expect(zoomIn.getAttribute('aria-disabled')).toBe('true');
    expect(zoomIn.dataset.tip).toMatch(/^Largest zoom: 300\s?%$/);
    zoomIn.click();
    expect(zooms).toEqual([1]);
  });

  it('while the map is hidden, refuses the zoom and reads no position', async () => {
    const { bar, zoomOut, zoomIn, position } = await statusBar();
    bar.setZoom(1);
    bar.showPosition({ col: 12, row: 34 });
    expect(position()).toBe('Position: 12, 34 (hexes)');
    bar.setMapShown(false);
    bar.showPosition({ col: 13, row: 34 });
    expect(position()).toBe('Position: - (hexes)');
    expect([zoomOut, zoomIn].map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    expect(bar.element.querySelector('.editor-mouse')?.classList.contains('editor-mouse--off')).toBe(true);
  });
});
