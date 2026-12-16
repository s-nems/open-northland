import { NO_PEOPLE } from '../../../../../world-view/test/support/minimap-plot.js';
// @vitest-environment jsdom

import type { CellBox } from '@open-northland/render';
import { MINIMAP_GROUND_MODES } from '@open-northland/render/data';
import type {
  MinimapBakeObjects,
  MinimapBakeScene,
  MinimapPatchBaker,
} from '@open-northland/world-view/minimap/bake';
import { EDITOR_MINIMAP_FILTERS, type MinimapFilters } from '@open-northland/world-view/minimap/filters';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDITOR_MINIMAP_LAYERS } from '../../../../src/editor/shell/minimap/filters.js';
import { createEditorMinimap } from '../../../../src/editor/shell/minimap/minimap.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

/** A baker the minimap made: on a worker or on the page's thread, the scene it was made with, the
 *  bakes it still holds, which its disposal fails, and the patches it was posted. */
interface MadeBaker {
  readonly thread: 'worker' | 'page';
  readonly scene: MinimapBakeScene;
  readonly pending: ((error: Error) => void)[];
  /** The ground mode of each bake asked for, and the forest and ore it was handed. */
  readonly modes: string[];
  readonly objects: MinimapBakeObjects[];
  readonly patches: { readonly box: CellBox; readonly part: MinimapBakeScene }[];
  disposed: boolean;
}
const bakers: MadeBaker[] = [];

function recordedBaker(thread: MadeBaker['thread'], scene: MinimapBakeScene): MinimapPatchBaker {
  const made: MadeBaker = {
    thread,
    scene,
    pending: [],
    modes: [],
    objects: [],
    patches: [],
    disposed: false,
  };
  bakers.push(made);
  return {
    bake: (_width, _height, mode, objects = {}) => {
      made.modes.push(mode);
      made.objects.push(objects);
      return new Promise((_resolve, reject) => made.pending.push(reject));
    },
    patch: (box, part) => made.patches.push({ box, part }),
    dispose() {
      made.disposed = true;
      for (const reject of made.pending) reject(new Error('minimap bake worker disposed'));
    },
  };
}

vi.mock('@open-northland/world-view/minimap/bake', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@open-northland/world-view/minimap/bake')>()),
  createWorkerMinimapBaker: (scene: MinimapBakeScene) => recordedBaker('worker', scene),
  createInlineMinimapBaker: (scene: MinimapBakeScene) => recordedBaker('page', scene),
}));

let resized = (): void => {};

/** What every minimap here takes beside its terrain, words, view and controls. */
const marking = {
  frame: document.createElement('div'),
  filters: EDITOR_MINIMAP_FILTERS,
  keepFilters: () => {},
  roads: new Uint8Array(4 * 4 * 4),
  keep: { picture: null },
  roles: {
    isFighterJob: () => false,
    isHeroJob: () => false,
    people: NO_PEOPLE,
    playerSlot: (player: number) => player,
  },
};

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("the editor's minimap", () => {
  it('shows the picture its scope kept from its last view until its own bake, and leaves it for the next', async () => {
    const putImageData = vi.fn();
    const getContext = function (this: HTMLCanvasElement) {
      return this.classList.contains('editor-minimap__map') ? { putImageData } : null;
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      getContext as unknown as HTMLCanvasElement['getContext'],
    );
    const words = (await loadEditorMessages('pol')).shell;
    // A layout-less document lays the picture out one device px a side.
    const ground = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;
    const shownWith = (keep: { picture: { ground: ImageData; grade: string } | null }) => {
      const view = document.body.appendChild(document.createElement('div'));
      const minimap = createEditorMinimap({
        words,
        terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
        cellColours: null,
        view,
        size: 's',
        keepSize: () => {},
        controls: document.createElement('div'),
        onJump: () => {},
        ...marking,
        keep: keep as Parameters<typeof createEditorMinimap>[0]['keep'],
      });
      view.append(minimap.element);
      resized();
      minimap.dispose();
    };
    const kept = { picture: { ground, grade: EDITOR_MINIMAP_FILTERS.ground } };
    shownWith(kept);
    expect(putImageData.mock.calls).toEqual([[ground, 0, 0]]);
    expect(kept.picture?.ground).toBe(ground);
    // A picture of another grade of ground is not this one's.
    const other = MINIMAP_GROUND_MODES.find((mode) => mode !== EDITOR_MINIMAP_FILTERS.ground) ?? '';
    const regraded = { picture: { ground, grade: other } };
    shownWith(regraded);
    expect(putImageData).toHaveBeenCalledTimes(1);
    expect(regraded.picture).toBeNull();
  });

  it('hands its one baker the cells a redraw names, as they stand, and bakes again', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const typeIds = Array.from({ length: 16 }, (_, cell) => cell);
    const elevation = Uint8Array.from({ length: 16 }, (_, cell) => 2 * cell);
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds, elevation },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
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
    expect(patch?.part.elevation).toEqual(Uint8Array.from([10, 12, 18, 20]));
    minimap.dispose();
  });

  it('hands its baker the forest and ore of a world built anew by what moved, and nothing for the same', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    resized();
    const snapshot = { tick: 0, entities: [], events: [] };
    const world = (...placements: number[]) => ({
      snapshot,
      objects: { types: ['tree'], placements: Int32Array.from(placements) },
    });
    minimap.showWorld(world(1, 1, 0));
    minimap.showWorld(world(1, 1, 0, 3, 3, 0));
    minimap.showWorld(world(1, 1, 0, 3, 3, 0));
    expect(bakers[0]?.objects.slice(1)).toEqual([
      { objects: { types: ['tree'], placements: Int32Array.from([1, 1, 0]) } },
      { changes: { types: ['tree'], changes: Int32Array.from([3, 3, 0, 1]) } },
    ]);
    minimap.dispose();
  });

  it('bakes the terrain as it stands on the page thread once its worker failed', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const typeIds = new Array<number>(16).fill(0);
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    resized();
    typeIds[5] = 40;
    bakers[0]?.pending[0]?.(new Error('minimap bake worker: boom'));
    await new Promise((resolve) => setTimeout(resolve));
    const [worker, page] = bakers;
    expect(bakers.map((baker) => [baker.thread, baker.disposed, baker.pending.length])).toEqual([
      ['worker', true, 1],
      ['page', false, 1],
    ]);
    expect(page?.scene).toMatchObject({ width: 4, height: 4 });
    expect(page?.scene.typeIds?.[5]).toBe(40);
    minimap.redraw({ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 });
    expect(worker?.patches).toEqual([]);
    expect(page?.patches.map(({ box }) => box)).toEqual([{ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 }]);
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
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    resized();
    minimap.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    process.off('unhandledRejection', onRejection);
    expect(bakers.map((baker) => baker.disposed)).toEqual([true]);
    expect(rejections).toEqual([]);
  });

  it('shows and hides by its switch on the status bar, whose layers and size buttons wait for it', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const controls = document.body.appendChild(document.createElement('div'));
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('eng')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls,
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    const [layers, size, shown] = [...controls.querySelectorAll('button')];
    const state = () => [
      minimap.element.hidden,
      layers?.hidden,
      size?.hidden,
      shown?.getAttribute('aria-pressed'),
    ];
    expect(state()).toEqual([false, false, false, 'true']);
    expect(shown?.dataset.tip).toBe('Hide the minimap');

    shown?.click();
    expect(state()).toEqual([true, true, true, 'false']);
    expect(shown?.dataset.tip).toBe('Show the minimap');

    shown?.click();
    expect(state()).toEqual([false, false, false, 'true']);
    minimap.dispose();
    expect(controls.children).toHaveLength(0);
  });

  it('keeps each pick of its layers as the view, not the map, and bakes its ground again in the ground picked', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const frame = document.body.appendChild(document.createElement('div'));
    const kept: MinimapFilters[] = [];
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('eng')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
      frame,
      keepFilters: (filters) => kept.push(filters),
    });
    view.append(minimap.element);
    resized();
    const rows = [...minimap.filters.list.body.querySelectorAll<HTMLButtonElement>('.editor-viewbar__row')];
    const buildings = rows[EDITOR_MINIMAP_LAYERS.indexOf('buildings')];
    expect(buildings?.getAttribute('aria-pressed')).toBe('true');
    buildings?.click();
    expect(buildings?.getAttribute('aria-pressed')).toBe('false');
    // The ground's choices come first, in the game's order.
    const choices = [...minimap.filters.list.body.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const dark = choices[MINIMAP_GROUND_MODES.indexOf('dark')];
    dark?.click();
    expect(kept.map((filters) => [filters.layers.buildings, filters.ground])).toEqual([
      [false, 'natural'],
      [false, 'dark'],
    ]);
    expect(bakers[0]?.modes).toEqual(['natural', 'dark']);
    minimap.dispose();
  });

  it('steps through its three sizes from the one kept, keeping each pick and naming the next', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const controls = document.body.appendChild(document.createElement('div'));
    const kept: string[] = [];
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('eng')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      view,
      size: 'm',
      keepSize: (size) => kept.push(size),
      controls,
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    const size = controls.querySelector<HTMLButtonElement>('.editor-minimap__size');
    expect(size?.dataset.tip).toBe('Minimap size: medium. Click for large');
    size?.click();
    size?.click();
    expect(kept).toEqual(['l', 's']);
    expect(size?.dataset.tip).toBe('Minimap size: small. Click for medium');
    minimap.dispose();
  });

  it('leaves the keyboard where it was on a press on the map', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const minimap = createEditorMinimap({
      words: (await loadEditorMessages('pol')).shell,
      terrain: { width: 4, height: 4, typeIds: new Array<number>(16).fill(0) },
      cellColours: null,
      view,
      size: 's',
      keepSize: () => {},
      controls: document.createElement('div'),
      onJump: () => {},
      ...marking,
    });
    view.append(minimap.element);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    minimap.element.querySelector('.editor-minimap__map')?.dispatchEvent(press);
    // The browser moves the focus as the default of a press, which the map takes back.
    expect(press.defaultPrevented).toBe(true);
    minimap.dispose();
  });
});
