// @vitest-environment jsdom

import type { CellBox } from '@open-northland/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorMinimap } from '../../../../src/entries/editor/shell/minimap.js';
import type { MinimapBakeScene, MinimapPatchBaker } from '../../../../src/hud/minimap/bake.js';
import { DEFAULT_MINIMAP_FRAME } from '../../../../src/hud/minimap/frames.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

/** The bakers the minimap made, each with the bakes it still holds, which its disposal fails, and the
 *  patches it was posted. */
const bakers: {
  readonly pending: ((error: Error) => void)[];
  readonly patches: { readonly box: CellBox; readonly part: MinimapBakeScene }[];
  disposed: boolean;
}[] = [];

vi.mock('../../../../src/hud/minimap/bake.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/hud/minimap/bake.js')>()),
  createWorkerMinimapBaker: (): MinimapPatchBaker => {
    const made = {
      pending: [] as ((error: Error) => void)[],
      patches: [] as { readonly box: CellBox; readonly part: MinimapBakeScene }[],
      disposed: false,
    };
    bakers.push(made);
    return {
      bake: () => new Promise((_resolve, reject) => made.pending.push(reject)),
      patch: (box, part) => made.patches.push({ box, part }),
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
  it('hands its one baker the cells a redraw names, as they stand, and bakes again', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const typeIds = Array.from({ length: 16 }, (_, cell) => cell);
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds },
      cellColours: null,
      frame: DEFAULT_MINIMAP_FRAME,
      view,
      onJump: () => {},
    });
    view.append(minimap.element);
    resized();
    expect(bakers.map((baker) => baker.pending.length)).toEqual([1]);
    typeIds[6] = 40;
    minimap.redraw({ minCol: 1, maxCol: 2, minRow: 1, maxRow: 2 });
    const [baker] = bakers;
    expect(bakers).toHaveLength(1);
    expect(baker?.pending).toHaveLength(2);
    const [patch] = baker?.patches ?? [];
    expect(patch?.box).toEqual({ minCol: 1, maxCol: 2, minRow: 1, maxRow: 2 });
    expect(patch?.part).toMatchObject({ width: 2, height: 2, typeIds: [5, 40, 9, 10] });
    minimap.dispose();
  });

  it('fails no bake it was waiting for once disposed', async () => {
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
    minimap.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    process.off('unhandledRejection', onRejection);
    expect(bakers.map((baker) => baker.disposed)).toEqual([true]);
    expect(rejections).toEqual([]);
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
