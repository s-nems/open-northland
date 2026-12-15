// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStatusBar } from '../../../../src/editor/shell/status/bar.js';
import { EDITOR_ZOOM_RANGE } from '../../../../src/editor/view/camera.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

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
  it('gives the map size in cells and in the hexes the position counts', async () => {
    const { bar } = await statusBar();
    const size = [...bar.element.querySelectorAll('.editor-status__item')].find((item) =>
      item.textContent?.startsWith('Size'),
    );
    expect(size?.textContent).toBe('Size: 120 x 80 cells (240 x 160 hexes)');
  });

  it('opens the resize when the map size is pressed', async () => {
    const { bar, resizes } = await statusBar();
    bar.element.querySelector<HTMLButtonElement>('.editor-status__size')?.click();
    expect(resizes).toEqual(['resize']);
  });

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

  it('drops whole parts while the bar is narrow: the constant hints from the right, the size, the left hint', async () => {
    let fit = (): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    const size = bar.element.querySelector<HTMLElement>('.editor-status__item');
    if (line === null || size === null) throw new Error('the bar has no mouse line or size');
    const hints = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
    const parts = [...hints, size];
    /** The line fits once `leaving` parts have left the bar. */
    const roomAfter = (leaving: number): void => {
      Object.defineProperty(line, 'clientWidth', { configurable: true, get: () => 100 });
      Object.defineProperty(line, 'scrollWidth', {
        configurable: true,
        get: () => (parts.filter((part) => part.hidden).length >= leaving ? 100 : 200),
      });
      fit();
    };
    const gone = () =>
      [...hints.map((hint, at) => (hint.hidden ? `hint${at}` : '')), size.hidden ? 'size' : ''].filter(
        Boolean,
      );
    roomAfter(2);
    expect(gone()).toEqual(['hint1', 'hint2']);
    roomAfter(3);
    expect(gone()).toEqual(['hint1', 'hint2', 'size']);
    roomAfter(4);
    expect(gone()).toEqual(['hint0', 'hint1', 'hint2', 'size']);
    roomAfter(0);
    expect(gone()).toEqual([]);
  });

  it('drops at once the hints one measure finds too far out, and keeps the rest without laying it out again', async () => {
    let fit = (): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    if (line === null) throw new Error('the bar has no mouse line');
    const [left, moves, zooms] = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
    if (left === undefined || moves === undefined || zooms === undefined) throw new Error('no hints');
    const endsAt = (part: HTMLElement, right: number, width = 0): void => {
      part.getBoundingClientRect = () => DOMRect.fromRect({ x: right - width, width });
    };
    endsAt(line, 100, 100);
    endsAt(left, 90);
    endsAt(moves, 200);
    endsAt(zooms, 300);
    Object.defineProperty(line, 'offsetWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(line, 'clientWidth', { configurable: true, get: () => 100 });
    let reads = 0;
    Object.defineProperty(line, 'scrollWidth', {
      configurable: true,
      get: () => {
        reads++;
        return moves.hidden && zooms.hidden ? 100 : 300;
      },
    });
    fit();
    expect([moves.hidden, zooms.hidden, left.hidden, reads]).toEqual([true, true, false, 1]);
  });

  it('drops the way back to the pointer, then the armed tool’s name, only once every other hint has left', async () => {
    let fit = (): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    const name = bar.element.querySelector<HTMLElement>('.editor-mouse__tool');
    const back = bar.element.querySelector<HTMLElement>('.editor-mouse__back');
    if (line === null || name === null || back === null) throw new Error('the bar has no armed line');
    bar.setArmed('Place');
    const hints = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
    /** The line fits once every hint and `armed` of the armed parts have left it. */
    const roomAfter = (armed: number): void => {
      Object.defineProperty(line, 'clientWidth', { configurable: true, get: () => 100 });
      Object.defineProperty(line, 'scrollWidth', {
        configurable: true,
        get: () =>
          hints.every((hint) => hint.hidden) && [back, name].filter((part) => part.hidden).length >= armed
            ? 100
            : 200,
      });
      fit();
    };
    roomAfter(0);
    expect([back.hidden, name.hidden]).toEqual([false, false]);
    roomAfter(1);
    expect([back.hidden, name.hidden]).toEqual([true, false]);
    roomAfter(2);
    expect([back.hidden, name.hidden]).toEqual([true, true]);
  });

  it("says what the left button does, then the tool's keys, which leave after the constant hints", async () => {
    let fit = (): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    if (line === null) throw new Error('the bar has no mouse line');
    bar.setMouse('paints ground', [
      { inputs: [{ key: 'Alt' }, { joint: '+' }, { mouse: 'left' }], does: 'picks the ground' },
      { inputs: [{ key: '[' }, { joint: '/' }, { key: ']' }], does: 'brush size' },
    ]);
    const said = (): string[] =>
      [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')]
        .filter((hint) => !hint.hidden)
        .map((hint) => hint.lastElementChild?.textContent ?? '');
    expect(said()).toEqual(['paints ground', 'picks the ground', 'brush size', 'moves the view', 'zooms']);
    /** The line fits once `leaving` hints have left it. */
    const roomAfter = (leaving: number): void => {
      const hints = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
      Object.defineProperty(line, 'clientWidth', { configurable: true, get: () => 100 });
      Object.defineProperty(line, 'scrollWidth', {
        configurable: true,
        get: () => (hints.filter((hint) => hint.hidden).length >= leaving ? 100 : 200),
      });
      fit();
    };
    roomAfter(3);
    expect(said()).toEqual(['paints ground', 'picks the ground']);
    // The same hints again leave the line's nodes as they are, so nothing reads them out again.
    const before = [...line.querySelectorAll('.editor-mouse__hint')];
    bar.setMouse('paints ground', [
      { inputs: [{ key: 'Alt' }, { joint: '+' }, { mouse: 'left' }], does: 'picks the ground' },
      { inputs: [{ key: '[' }, { joint: '/' }, { key: ']' }], does: 'brush size' },
    ]);
    expect([...line.querySelectorAll('.editor-mouse__hint')]).toEqual(before);
    expect(said()).toEqual(['paints ground', 'picks the ground']);
    bar.setMouse(null, []);
    roomAfter(0);
    expect(said()).toEqual(['opens the clicked object in Objects', 'moves the view', 'zooms']);
  });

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

  it('fits a line it fitted before at that width without laying it out, once the fonts have loaded', async () => {
    let fit = (_entries: readonly { readonly contentRect: { readonly width: number } }[]): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: typeof fit) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded' } });
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    if (line === null) throw new Error('the bar has no mouse line');
    const hints = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
    let measured = 0;
    Object.defineProperty(line, 'clientWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(line, 'scrollWidth', {
      configurable: true,
      get: () => {
        measured++;
        return hints.some((hint) => hint.hidden) ? 100 : 200;
      },
    });
    const hidden = (): boolean[] => hints.map((hint) => hint.hidden === true);
    const at = (width: number) => [{ contentRect: { width } }];
    fit(at(100));
    const fitted = hidden();
    expect(fitted).toContain(true);
    // A tool's hints that came and went: the line says the same at the same width again.
    bar.setMouse('places', []);
    bar.setMouse(null, []);
    for (const hint of hints) hint.hidden = false;
    measured = 0;
    fit(at(100));
    expect([hidden(), measured]).toEqual([fitted, 0]);
    // Another width lays it out again.
    fit(at(120));
    expect(measured).toBeGreaterThan(0);
    Reflect.deleteProperty(document, 'fonts');
  });

  it('settles a line whose width the size beside it changes, wherever the bar grows to', async () => {
    let fit = (_entries: readonly { readonly contentRect: { readonly width: number } }[]): void => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: typeof fit) {
          fit = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded' } });
    const { bar } = await statusBar();
    const line = bar.element.querySelector<HTMLElement>('.editor-mouse');
    const size = bar.element.querySelector<HTMLElement>('.editor-status__size');
    if (line === null || size === null) throw new Error('the bar has no mouse line or size');
    const hints = [...line.querySelectorAll<HTMLElement>('.editor-mouse__hint')];
    /** Layout px of a hint and of the size; the line takes the room the size leaves. */
    const HINT_PX = 20;
    const SIZE_PX = 40;
    let room = 0;
    const width = (): number => room + (size.hidden ? SIZE_PX : 0);
    Object.defineProperty(line, 'clientWidth', { configurable: true, get: width });
    Object.defineProperty(line, 'scrollWidth', {
      configurable: true,
      get: () => Math.max(width(), HINT_PX * hints.filter((hint) => !hint.hidden).length),
    });
    /** The observer's reports while the line's width keeps changing, the size's state after each. */
    const resized = (to: number): boolean[] => {
      room = to;
      const states: boolean[] = [];
      let reported = Number.NaN;
      for (let report = 0; report < 6 && width() !== reported; report++) {
        reported = width();
        fit([{ contentRect: { width: reported } }]);
        states.push(size.hidden === true);
      }
      return states;
    };
    // Narrow, the size leaves and the line takes its room.
    expect(resized(15).at(-1)).toBe(true);
    // Grown by just the size's width, the size comes back and stays.
    expect(resized(15 + SIZE_PX)).toEqual([false, false]);
    Reflect.deleteProperty(document, 'fonts');
  });

  it('names the tool armed before what the buttons do, with the way back to the pointer, and none for the pointer', async () => {
    const { bar } = await statusBar();
    const armed = bar.element.querySelector<HTMLElement>('.editor-mouse__armed');
    bar.setArmed('Place');
    expect([armed?.hidden, armed?.textContent]).toEqual([false, 'PlaceEscreturns to the pointer']);
    expect(armed?.nextElementSibling?.classList.contains('editor-mouse__hint')).toBe(true);
    bar.setArmed(null);
    expect(armed?.hidden).toBe(true);
  });
});
