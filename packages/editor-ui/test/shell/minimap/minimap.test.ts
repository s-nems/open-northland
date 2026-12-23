import { NO_PEOPLE } from '../../../../world-view/test/support/minimap-plot.js';

// @vitest-environment jsdom

import { EDITOR_MINIMAP_FILTERS } from '@open-northland/client-shell/minimap/filters';
import type { CellBox } from '@open-northland/render';
import type {
  MinimapBakeObjects,
  MinimapBakeScene,
  MinimapPatchBaker,
} from '@open-northland/world-view/minimap/bake';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';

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

// An earlier file may have loaded the minimap with the real bakers.
let createEditorMinimap: typeof import('../../../src/shell/minimap/minimap.js').createEditorMinimap;
beforeAll(async () => {
  vi.resetModules();
  ({ createEditorMinimap } = await import('../../../src/shell/minimap/minimap.js'));
});
afterAll(() => vi.resetModules());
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
});
