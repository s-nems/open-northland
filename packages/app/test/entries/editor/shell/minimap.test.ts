// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorMinimap } from '../../../../src/entries/editor/shell/minimap.js';
import type { MinimapBaker } from '../../../../src/hud/minimap/bake.js';
import { DEFAULT_MINIMAP_FRAME } from '../../../../src/hud/minimap/frames.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

/** The bakers the minimap made, each with the bakes it still holds, which its disposal fails. */
const bakers: { readonly pending: ((error: Error) => void)[]; disposed: boolean }[] = [];

vi.mock('../../../../src/hud/minimap/bake.js', () => ({
  minimapBakeScene: () => ({}),
  createWorkerMinimapBaker: (): MinimapBaker => {
    const made = { pending: [] as ((error: Error) => void)[], disposed: false };
    bakers.push(made);
    return {
      bake: () => new Promise((_resolve, reject) => made.pending.push(reject)),
      dispose() {
        made.disposed = true;
        for (const reject of made.pending) reject(new Error('minimap bake worker disposed'));
      },
    };
  },
}));

let resized = (): void => {};

beforeEach(() => {
  bakers.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("the editor's minimap", () => {
  it('bakes the ground again when it is redrawn while a bake runs, and drops the bake it replaced', async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown): void => void rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    const view = document.body.appendChild(document.createElement('div'));
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      frame: DEFAULT_MINIMAP_FRAME,
      view,
      onJump: () => {},
    });
    view.append(minimap.element);
    resized();
    expect(bakers.map((baker) => baker.pending.length)).toEqual([1]);
    minimap.redraw();
    await new Promise((resolve) => setTimeout(resolve));
    process.off('unhandledRejection', onRejection);
    expect(bakers.map((baker) => [baker.disposed, baker.pending.length])).toEqual([
      [true, 1],
      [false, 1],
    ]);
    expect(rejections).toEqual([]);
    minimap.dispose();
  });

  it('leaves the keyboard where it was on a press on the map', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      frame: DEFAULT_MINIMAP_FRAME,
      view,
      onJump: () => {},
    });
    view.append(minimap.element);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    minimap.element.querySelector('.editor-minimap__map')?.dispatchEvent(press);
    // The browser moves the focus as the default of a press, which the map takes back.
    expect(press.defaultPrevented).toBe(true);
    minimap.dispose();
  });
});
