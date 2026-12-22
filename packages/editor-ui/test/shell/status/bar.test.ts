// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createStatusBar } from '../../../src/shell/status/bar.js';

class NoResizes {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

async function statusBar() {
  const words = await loadEditorMessages('eng');
  const zooms: number[] = [];
  const resizes: string[] = [];
  const bar = createStatusBar(words.shell, { width: 120, height: 80 }, document.createElement('div'), {
    undo: () => {},
    redo: () => {},
    openCheck: () => {},
    zoom: (direction) => zooms.push(direction),
    resize: () => resizes.push('resize'),
  });
  document.body.append(bar.element);
  const [zoomOut, zoomIn] = [...bar.element.querySelectorAll<HTMLButtonElement>('.editor-zoom button')];
  if (zoomOut === undefined || zoomIn === undefined) throw new Error('the bar has no zoom buttons');
  const position = (): string => bar.element.querySelector('.editor-position span')?.textContent ?? '';
  return { bar, zooms, resizes, zoomOut, zoomIn, position };
}

beforeEach(() => vi.stubGlobal('ResizeObserver', NoResizes));
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the status bar', () => {
  it('fits a changed line once the observer reports it after the layout, never measuring it at once', async () => {
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(target: Element): void {
          observed.push(target);
        }
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    if (line === null) throw new Error('the bar has no mouse line');
    let measured = 0;
    Object.defineProperty(line, 'scrollWidth', {
      configurable: true,
      get: () => {
        measured++;
        return 0;
      },
    });
    observed.length = 0;
    bar.setMouse('places', []);
    bar.setArmed('Place');
    bar.setWheel('turns');
    expect(measured).toBe(0);
    expect(observed).toEqual([line, line, line]);
  });
});
