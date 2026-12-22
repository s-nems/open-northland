import { type MapNode, NEUTRAL_TINT, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { createRegionClipboard, groundRules } from '@open-northland/editor/terrain';
import { afterEach, beforeEach, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import {
  bakedGround,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
} from '../../../editor/test/support/ground.js';
import { STORED_STAMP } from '../../../editor/test/support/save-stamps.js';
import type { OutlineShape } from '../../src/brush/outline.js';
import type { ToastAction } from '../../src/controls/toast.js';
import { editorText, loadEditorMessages } from '../../src/i18n/index.js';
import type { NodeRange } from '../../src/layers/range.js';
import type { MapPick } from '../../src/shell/map/armed.js';
import type { MapPlace } from '../../src/shell/map/show-on-map.js';
import type { ToolMouse } from '../../src/shell/status/mouse-line.js';
import type { CellOutlineView } from '../../src/stages/terrain/cell-outline.js';
import { groundPlays } from '../../src/stages/terrain/ground-play.js';
import type { RegionOverlayView } from '../../src/stages/terrain/region/region-overlay.js';
import { createTerrainStage } from '../../src/stages/terrain/stage.js';
import type { ToolId } from '../../src/stages/terrain/tools.js';
import { memoryFragmentStore } from './fragment-store.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
export const WIDTH = 12;
const MEADOW = RULES.rankOf('meadow green');
const HOUSE_GROUND = RULES.rankOf('house all');
const WATER = RULES.rankOf('water shallow');
export const DARK = 0x404040;
export const TORCH = 0xc08040;
/** A colour table of neutral grey but for the dark colour at two entries and the warm one at one. */
const DARK_ENTRIES: readonly number[] = [5, 7];
const TORCH_ENTRY = 9;
const TINT_TABLE = Array.from({ length: VERTEX_PALETTE_ENTRIES }, (_, entry) =>
  DARK_ENTRIES.includes(entry) ? DARK : entry === TORCH_ENTRY ? TORCH : NEUTRAL_TINT,
);

/** The grounds' colours, each far from the others. */
const GROUND_SWATCHES = new Map(
  Object.entries({
    'meadow green': 0x6f9a48,
    'water shallow': 0x3060a0,
    'mud 2x2': 0x705030,
    'plaster 1x1': 0xd0d0c0,
    'mountain all': 0x808890,
    misc: 0xc03030,
  }).map(([ground, colour]) => [ground, { colour, picture: undefined }]),
);

/** The stages a test opened. Test files share one window, so each goes with its window listeners after
 *  its test, or a later file's Esc lands in a stage nobody shows. */
const opened: { dispose(): void }[] = [];

/**
 * The stage open over a 12 x 12 meadow at height 20, with a pond in the cell (9, 9) and, at (10, 2), the
 * ground under a house, which no tool paints, with `tool` chosen. One client px is a node, so the vertex
 * of the cell (c, r) is the client point (2c + (r & 1), 2r).
 */
export async function openTerrainStage(tool: ToolId = 'ground') {
  const cells = Array.from({ length: WIDTH * WIDTH }, () => MEADOW);
  cells[9 * WIDTH + 9] = WATER;
  cells[2 * WIDTH + 10] = HOUSE_GROUND;
  const elevation = Array.from({ length: WIDTH * WIDTH }, () => 20);
  const { model, terrain } = openGround({ ...bakedGround(RULES, WIDTH, WIDTH, cells), elevation });
  const words = await loadEditorMessages('pol');
  const history = createHistory();
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const seen: {
    mouse: ToolMouse | null;
    outline: { at: MapNode | null; shape: OutlineShape } | null;
    footprint: readonly MapNode[];
    roads: boolean;
    pick: MapPick | null;
    revealed: NodeRange[];
    said: string[];
    /** The actions the last note offered. */
    offered: readonly ToastAction[];
    placesShown: MapPlace[];
    cells: CellOutlineView | null;
    region: RegionOverlayView | null;
    tool: string | null;
  } = {
    mouse: null,
    outline: null,
    footprint: [],
    roads: false,
    pick: null,
    revealed: [],
    said: [],
    offered: [],
    placesShown: [],
    cells: null,
    region: null,
    tool: null,
  };
  const clipboard = createRegionClipboard();
  const fragments = memoryFragmentStore();
  const view = createTerrainStage({
    words,
    model,
    scope: model.main,
    history,
    rules: RULES,
    swatches: Promise.resolve(GROUND_SWATCHES),
    plays: groundPlays(RULES, {
      gfxPatterns: GROUND_VIEW.patterns,
      trianglePatternTypes: GROUND_VIEW.triangleTypes,
    }),
    tintPalette: TINT_TABLE,
    groundArt: null,
    busy: () => false,
    say(text, actions) {
      seen.said.push(text);
      seen.offered = [actions ?? []].flat();
      return () => void seen.said.splice(seen.said.indexOf(text), 1);
    },
    map: {
      canvas,
      showPlace: (place) => seen.placesShown.push(place),
      nodeAt: (x, y) => ({ col: x, row: y }),
      spaceGrabs: () => false,
      armed: () => seen.pick !== null,
      zoom: () => 1,
      outline: (at, shape) => {
        seen.outline = { at, shape };
      },
      outlineNodes: (nodes) => {
        seen.footprint = nodes;
      },
      roads: (shown) => {
        seen.roads = shown;
      },
      // The game lays no road at the cell (10, 2), as under a tree.
      roadBlocker: ({ col, row }) => (Math.abs(col - 20) > 1 || Math.abs(row - 4) > 1 ? null : 'plant'),
      weather: () => {},
      setMouse: (mouse) => {
        seen.mouse = mouse;
      },
      tool: (name) => {
        seen.tool = name;
      },
      arm: (pick) => {
        seen.pick = pick;
      },
      cancel: () => {
        const armed = seen.pick;
        seen.pick = null;
        armed?.cancelled();
      },
      // The hex line names the vertex's own material on this map.
      materialAt: () => null,
      reveal: (box) => seen.revealed.push(box),
      // The cell whose vertex is at the client point, as `pointer` gives it.
      cellAt: (x, y) => ({ column: (x - ((y / 2) & 1)) / 2, row: y / 2 }),
      cells: (view) => {
        seen.cells = view;
      },
      region: (view) => {
        seen.region = view;
      },
    },
    isHeadquarters: () => false,
    clipboard,
    fragments: {
      store: fragments,
      names: CONTENT_NAMES,
      stamp: () => ({ id: crypto.randomUUID(), made: STORED_STAMP, pack: 'a'.repeat(64) }),
    },
    scale: () => 1,
    hold: () => {},
  });
  opened.push(view);
  document.body.append(view.element);
  view.shown(true);
  view.element.querySelector<HTMLButtonElement>(`[data-tool="${tool}"]`)?.click();
  const pointer = (type: string, column: number, row: number, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(
      new MouseEvent(type, {
        clientX: 2 * column + (row & 1),
        clientY: 2 * row,
        bubbles: true,
        buttons: 1,
        ...init,
      }),
    );
  /** A pointer event at the node `(hx, hy)`, which „Droga” and „Obszar pogody” take. */
  const atNode = (type: string, hx: number, hy: number, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(
      new MouseEvent(type, { clientX: hx, clientY: hy, bubbles: true, buttons: 1, ...init }),
    );
  const click = (column: number, row: number, init: MouseEventInit = {}): void => {
    pointer('pointerdown', column, row, init);
    pointer('pointerup', column, row, init);
    pointer('click', column, row, init);
  };
  const key = (pressed: string, init: KeyboardEventInit = {}) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, bubbles: true, ...init }));
  const chosenTool = (): string | undefined =>
    view.element.querySelector<HTMLElement>('.editor-tool[aria-pressed="true"]')?.dataset.tool;
  const stepName = (): string | null =>
    history.nextUndo === null ? null : editorText(words, history.nextUndo.name, 'pl');
  // The colour table's swatches are made once it has loaded.
  await Promise.resolve();
  await Promise.resolve();
  return {
    view,
    model,
    terrain,
    history,
    seen,
    pointer,
    atNode,
    click,
    key,
    chosenTool,
    stepName,
    clipboard,
    fragments,
  };
}

/** Stub what jsdom lays out nothing for, and dispose each opened stage after its test. */
export function useTerrainStageDom(): void {
  beforeEach(() => {
    // jsdom lays nothing out, so no card ever resizes.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => {
    for (const view of opened.splice(0)) view.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
}
