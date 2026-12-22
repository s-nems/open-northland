import {
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type MapNode,
  NEUTRAL_TINT,
  VERTEX_PALETTE_ENTRIES,
} from '@open-northland/data';
// @vitest-environment jsdom

import { createHistory } from '@open-northland/editor/history';
import { halfTurnedRegion, MOST_NAMES, mirroredRegion, NO_OBJECT } from '@open-northland/editor/model';
import { createRegionClipboard, groundRules } from '@open-northland/editor/terrain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../../editor/test/fixtures/map.js';
import {
  bakedGround,
  drawnLayer,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
} from '../../../../editor/test/support/ground.js';
import { STORED_STAMP } from '../../../../editor/test/support/save-stamps.js';
import type { OutlineShape } from '../../../src/brush/outline.js';
import type { ToastAction } from '../../../src/controls/toast.js';
import { editorText, loadEditorMessages } from '../../../src/i18n/index.js';
import type { NodeRange } from '../../../src/layers/range.js';
import type { MapPick } from '../../../src/shell/map/armed.js';
import type { MapPlace } from '../../../src/shell/map/show-on-map.js';
import type { ToolMouse } from '../../../src/shell/status/mouse-line.js';
import type { CellOutlineView } from '../../../src/stages/terrain/cell-outline.js';
import { groundPlays } from '../../../src/stages/terrain/ground-play.js';
import type { RegionOverlayView } from '../../../src/stages/terrain/region/region-overlay.js';
import { createTerrainStage } from '../../../src/stages/terrain/stage.js';
import { TOOL_LETTERS, type ToolId } from '../../../src/stages/terrain/tools.js';
import { memoryFragmentStore } from '../../support/fragment-store.js';
import { pressOnFocus } from '../../support/keyboard-focus.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const WIDTH = 12;
const MEADOW = RULES.rankOf('meadow green');
const HOUSE_GROUND = RULES.rankOf('house all');
const WATER = RULES.rankOf('water shallow');
const DARK = 0x404040;
const TORCH = 0xc08040;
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

/**
 * The stage open over a 12 x 12 meadow at height 20, with a pond in the cell (9, 9) and, at (10, 2),
 * the ground under a house, which no tool paints, with `tool` chosen. One client px is a node, so the vertex of the cell
 * (c, r) is the client point (2c + (r & 1), 2r).
 */
/** The stages a test opened. Test files share one window, so each goes with its window listeners after
 *  its test, or a later file's Esc lands in a stage nobody shows. */
const opened: { dispose(): void }[] = [];

async function stage(tool: ToolId = 'ground') {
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

beforeEach(() => {
  // jsdom lays nothing out, so no card ever resizes.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  for (const view of opened.splice(0)) view.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Terrain stage', () => {
  it('paints a stroke as one undo step named after the tool and what it paints', async () => {
    const { terrain, history, key, pointer, stepName } = await stage();
    key('t');
    pointer('pointerdown', 3, 4);
    pointer('pointermove', 6, 4);
    pointer('pointerup', 6, 4);
    expect(stepName()).toBe('ustawienie wysokości (50)');
    expect([3, 4, 5, 6].map((column) => terrain.lanes.elevation[4 * WIDTH + column])).toEqual([
      50, 50, 50, 50,
    ]);
    history.undo();
    expect(Array.from(terrain.lanes.elevation).every((height) => height === 20)).toBe(true);
    expect(history.nextUndo).toBeNull();
  });

  it('refuses a ground stroke whose patterns the full dictionary has no room for, and says why', async () => {
    const { model, terrain, history, seen, view, click } = await stage();
    const fill = model.editTerrain(null);
    for (let at = terrain.names.patterns.length; at < MOST_NAMES.patterns; at++)
      fill.nameIndex('patterns', `filler ${at}`);
    const fillers = fill.finish({ name: { key: 'fillers', params: {} }, stage: 'terrain' });
    if (fillers === null) throw new Error('the fillers changed nothing');
    history.record(fillers);
    const materials = Array.from(terrain.lanes.materials);
    view.element.querySelector<HTMLButtonElement>('.editor-swatch[data-ground="mud 2x2"]')?.click();
    click(4, 4);
    expect(seen.said).toEqual(['Mapa ma już najwięcej rodzajów podłoża lub obiektów, ile zapisuje']);
    expect(Array.from(terrain.lanes.materials)).toEqual(materials);
    expect(history.nextUndo?.name.key).toBe('fillers');
  });

  it('does the opposite under the right button: „Wysokość” lowers where it raises, the road comes off', async () => {
    const { key, click, chosenTool, seen, stepName } = await stage();
    // F, the key „Obniż” had, chooses nothing now.
    const before = chosenTool();
    key('f');
    expect(chosenTool()).toBe(before);
    key('r');
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['podnosi teren', 'obniża teren']);
    const right = { button: 2, buttons: 2 };
    click(4, 4, right);
    expect(stepName()).toBe('obniżenie terenu');
    click(4, 4);
    expect(stepName()).toBe('podniesienie terenu');
    // „Lewy przycisk: obniża” swaps the two buttons.
    [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((made) => made.textContent === 'obniża')
      ?.click();
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['obniża teren', 'podnosi teren']);
    click(4, 4, right);
    expect(stepName()).toBe('podniesienie terenu');
    key('a');
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['kładzie drogę', 'usuwa drogę']);
    // A tool without an opposite keeps the tool and paints nothing under the right button.
    key('g');
    click(4, 4, right);
    expect([chosenTool(), stepName()]).toEqual(['smooth', 'podniesienie terenu']);
  });

  it('roughens with „Nierówności” in other bumps at every stroke, and undoes and redoes the same ones', async () => {
    const { terrain, history, key, click, stepName } = await stage();
    const heights = (): number[] => Array.from(terrain.lanes.elevation);
    key('n');
    click(4, 4);
    expect(stepName()).toBe('nierówności terenu');
    const first = heights();
    expect(first.some((height) => height !== 20)).toBe(true);
    history.undo();
    expect(heights().every((height) => height === 20)).toBe(true);
    history.redo();
    expect(heights()).toEqual(first);
    history.undo();
    click(4, 4);
    expect(heights()).not.toEqual(first);
  });

  it('leaves no step for a stroke that changed nothing, and none for one cancelled with Esc', async () => {
    const { terrain, history, seen, key, click, pointer } = await stage();
    key('t');
    click(4, 4);
    history.undo();
    // The ground already stands at 20.
    const field = document.querySelector<HTMLInputElement>('.editor-number');
    if (field === null) throw new Error('the stage has no height field');
    field.value = '20';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    click(6, 6);
    expect(history.nextUndo).toBeNull();
    key('r');
    pointer('pointerdown', 6, 6);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(terrain.lanes.elevation[6 * WIDTH + 6]).toBe(20);
    expect(history.nextUndo).toBeNull();
    expect(seen.said).toEqual(['Pociągnięcie anulowane: mapa jest taka jak przed nim.']);
  });

  it('strokes through a press the panel keeps the keyboard through, and a letter then arms the next tool', async () => {
    const { view, terrain, pointer, chosenTool, stepName } = await stage();
    view.element.querySelector<HTMLButtonElement>('.editor-swatch[data-ground="mud 2x2"]')?.click();
    view.element.focus();
    /** A drag along row 4; whether the press kept the keyboard, as its mousedown after the pointer's. */
    const drag = (): boolean => {
      pointer('pointerdown', 3, 4);
      const kept = !pointer('mousedown', 3, 4, { cancelable: true });
      pointer('pointermove', 6, 4);
      pointer('pointerup', 6, 4, { buttons: 0 });
      return kept;
    };
    expect([drag(), document.activeElement, stepName()]).toEqual([
      true,
      view.element,
      'malowanie podłoża (Błoto)',
    ]);
    view.putDown();
    pressOnFocus(TOOL_LETTERS.height);
    expect([drag(), chosenTool(), stepName()]).toEqual([true, 'height', 'podniesienie terenu']);
    expect(terrain.lanes.elevation[4 * WIDTH + 4]).toBeGreaterThan(20);
  });

  it('paints „Barwa” with a swatch of the table and takes it off with „Bez barwy”', async () => {
    const { view, terrain, key, click, chosenTool, stepName } = await stage();
    key('c');
    expect(chosenTool()).toBe('tint');
    // One swatch a colour: the dark entries share one, and the neutral entries have none.
    const swatches = [...view.element.querySelectorAll<HTMLElement>('.editor-tints__groups .editor-swatch')];
    expect(swatches.map((swatch) => swatch.dataset.tint)).toEqual([String(DARK), String(TORCH)]);
    swatches[1]?.click();
    click(4, 4);
    expect(terrain.lanes.tints[4 * WIDTH + 4]).toBe(TORCH);
    expect(stepName()).toBe('malowanie barwy (#c08040)');
    view.element.querySelector<HTMLElement>('.editor-tints__none')?.click();
    click(4, 4);
    expect(terrain.lanes.tints[4 * WIDTH + 4]).toBe(NEUTRAL_TINT);
    expect(stepName()).toBe('zdjęcie barwy');
  });

  it('lays „Droga” on the nodes it passes, skips the water and says so, and widens with ]', async () => {
    const { view, terrain, key, atNode, stepName, seen, chosenTool } = await stage();
    key('a');
    expect(chosenTool()).toBe('road');
    expect(seen.mouse?.left).toBe('kładzie drogę');
    const nodes = 2 * WIDTH;
    atNode('pointerdown', 4, 6);
    atNode('pointermove', 8, 6);
    atNode('pointerup', 8, 6);
    expect([4, 5, 6, 7, 8].map((hx) => terrain.lanes.roads[6 * nodes + hx])).toEqual([1, 1, 1, 1, 1]);
    expect(stepName()).toBe('położenie drogi');
    expect(seen.said).toEqual([]);
    // The pond's vertex, of the cell (9, 9) on an odd row, touches water alone.
    atNode('pointerdown', 19, 18);
    atNode('pointerup', 19, 18);
    expect(terrain.lanes.roads[18 * nodes + 19]).toBe(0);
    expect(seen.said).toEqual(['Część pociągnięcia pominięto: woda albo skała.']);
    expect(seen.roads).toBe(true);
    key(']');
    view.hover({ col: 6, row: 6 });
    // Width 2: the hex under the pointer and its east and south-east neighbours.
    expect(seen.footprint).toEqual([
      { hx: 6, hy: 6 },
      { hx: 7, hy: 6 },
      { hx: 6, hy: 7 },
    ]);
    key('b');
    expect(seen.roads).toBe(false);
  });

  it('draws a weather area with a drag, changes the selected one and removes it, each a step', async () => {
    const { view, model, history, key, atNode, stepName, terrain, seen } = await stage();
    key(TOOL_LETTERS.weather);
    const before = Array.from(terrain.lanes.elevation);
    atNode('pointerdown', 2, 2);
    atNode('pointermove', 10, 8);
    atNode('pointerup', 10, 8);
    expect(model.main.script.start.weather).toEqual([
      { kind: 'rain', min: { hx: 2, hy: 2 }, max: { hx: 10, hy: 8 }, density: 5000 },
    ]);
    expect(stepName()).toBe('obszar pogody (Deszcz)');
    expect(Array.from(terrain.lanes.elevation)).toEqual(before);
    const snow = [...view.element.querySelectorAll<HTMLElement>('.editor-weather .on-segmented button')].find(
      (option) => option.textContent === 'Śnieg',
    );
    snow?.click();
    expect(model.main.script.start.weather[0]?.kind).toBe('snow');
    expect(stepName()).toBe('zmiana obszaru pogody');
    // The east edge of the selected area drags.
    atNode('pointerdown', 10, 5);
    atNode('pointermove', 14, 5);
    atNode('pointerup', 14, 5);
    expect(model.main.script.start.weather[0]?.max).toEqual({ hx: 14, hy: 8 });
    // A drag from inside an area makes another over it; a click on one selects it.
    atNode('pointerdown', 5, 5);
    atNode('pointermove', 7, 9);
    atNode('pointerup', 7, 9);
    expect(model.main.script.start.weather[1]).toMatchObject({
      min: { hx: 5, hy: 5 },
      max: { hx: 7, hy: 9 },
    });
    atNode('pointerdown', 12, 4);
    atNode('pointerup', 12, 4);
    const rows = [...view.element.querySelectorAll<HTMLElement>('.editor-weather__area')];
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    // „Pokaż na mapie” of the second area frames it and leaves the first selected.
    view.element.querySelectorAll<HTMLElement>('.editor-weather .editor-show-on-map')[1]?.click();
    expect(seen.placesShown).toEqual([{ kind: 'nodes', box: { x0: 5, x1: 7, y0: 5, y1: 9 } }]);
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    view.element.querySelector<HTMLElement>('.editor-weather [data-remove]')?.click();
    expect(model.main.script.start.weather).toHaveLength(1);
    expect(stepName()).toBe('usunięcie obszaru pogody');
    history.undo();
    expect(model.main.script.start.weather).toHaveLength(2);
  });

  it('keeps a road one node wide on the map up and down its side edges', async () => {
    const { terrain, key, atNode, seen } = await stage();
    key('a');
    const nodesX = 2 * WIDTH;
    for (const [column, from, to] of [
      [0, 6, 2],
      [nodesX - 1, 1, 7],
    ] as const) {
      atNode('pointerdown', column, from);
      atNode('pointermove', column, to);
      atNode('pointerup', column, to);
    }
    const laid: [number, number][] = [];
    terrain.lanes.roads.forEach((value, node) => {
      if (value === 1) laid.push([node % nodesX, Math.floor(node / nodesX)]);
    });
    // Each edge's road keeps to its own edge, every row of the way laid, and nothing was skipped.
    const west = laid.filter(([hx]) => hx <= 1);
    const east = laid.filter(([hx]) => hx >= nodesX - 2);
    expect(west.length + east.length).toBe(laid.length);
    expect(new Set(west.map(([, hy]) => hy))).toEqual(new Set([2, 3, 4, 5, 6]));
    expect(new Set(east.map(([, hy]) => hy))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
    expect(seen.said).toEqual([]);
  });

  it('keeps a road one node wide joined on a slant', async () => {
    const { terrain, key, atNode } = await stage();
    key('a');
    atNode('pointerdown', 4, 4);
    atNode('pointermove', 9, 9);
    atNode('pointermove', 5, 13);
    atNode('pointerup', 5, 13);
    const nodesX = 2 * WIDTH;
    const laid = new Set<number>();
    terrain.lanes.roads.forEach((value, node) => {
      if (value === 1) laid.add(node);
    });
    // Every laid node reaches the first through laid neighbours.
    const reached = new Set([4 * nodesX + 4]);
    const queue = [4 * nodesX + 4];
    for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
      const hx = node % nodesX;
      const hy = (node - hx) / nodesX;
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const next = hexEdgeNeighbourY(hy, edge) * nodesX + hexEdgeNeighbourX(hx, hy, edge);
        if (laid.has(next) && !reached.has(next)) {
          reached.add(next);
          queue.push(next);
        }
      }
    }
    expect(reached.size).toBe(laid.size);
    expect(laid.has(9 * nodesX + 9) && laid.has(13 * nodesX + 5)).toBe(true);
  });

  it('goes on with a ground stroke through a pan the camera took, as one step', async () => {
    const { history, terrain, key, pointer } = await stage();
    key('t');
    pointer('pointerdown', 2, 2);
    pointer('lostpointercapture', 2, 2, { buttons: 5 });
    pointer('pointermove', 4, 2, { buttons: 5 });
    pointer('pointermove', 6, 6);
    pointer('pointerup', 6, 6);
    expect(terrain.lanes.elevation[2 * WIDTH + 2]).toBe(50);
    expect(terrain.lanes.elevation[6 * WIDTH + 6]).toBe(50);
    // The pan's way is not painted.
    expect(terrain.lanes.elevation[2 * WIDTH + 4]).toBe(20);
    history.undo();
    expect(history.nextUndo).toBeNull();
  });

  describe('weather areas', () => {
    const area = (x0: number, y0: number, x1: number, y1: number, density = 5000) => ({
      kind: 'rain' as const,
      min: { hx: x0, hy: y0 },
      max: { hx: x1, hy: y1 },
      density,
    });
    /** The stage on „Obszar pogody” over a map that starts with `areas`. */
    const withAreas = async (areas: ReturnType<typeof area>[]) => {
      const opened = await stage();
      const { script } = opened.model.main;
      opened.model.setDocument(null, 'script', { ...script, start: { ...script.start, weather: areas } }, [
        'terrain',
      ]);
      opened.key(TOOL_LETTERS.weather);
      return opened;
    };
    const click = (
      atNode: (type: string, hx: number, hy: number, init?: MouseEventInit) => void,
      hx: number,
      hy: number,
    ) => {
      atNode('pointerdown', hx, hy);
      atNode('pointerup', hx, hy);
    };
    const lit = (view: { element: HTMLElement }) =>
      [...view.element.querySelectorAll('.editor-weather__area')].map((row) =>
        row.getAttribute('aria-pressed'),
      );

    it('keeps the selected area selected when one before it goes, and lights no other', async () => {
      const { view, atNode } = await withAreas([area(2, 2, 4, 4), area(8, 2, 10, 4), area(14, 2, 16, 4)]);
      click(atNode, 9, 3);
      expect(lit(view)).toEqual(['false', 'true', 'false']);
      view.element.querySelector<HTMLElement>('.editor-weather [data-remove]')?.click();
      expect(lit(view)).toEqual(['true', 'false']);
    });

    it('takes back an edge drag the list changed under, and moves no other area', async () => {
      const { model, history, atNode } = await withAreas([area(2, 2, 6, 6)]);
      atNode('pointerdown', 9, 9);
      atNode('pointermove', 12, 12);
      atNode('pointerup', 12, 12);
      click(atNode, 4, 4);
      atNode('pointerdown', 6, 4);
      atNode('pointermove', 9, 4);
      history.undo();
      atNode('pointermove', 10, 4);
      atNode('pointerup', 10, 4);
      expect(model.main.script.start.weather).toEqual([area(2, 2, 6, 6)]);
    });

    it('shows a selected imported density as it is, and leaves the next area its own', async () => {
      const { view, model, key, atNode } = await withAreas([area(2, 2, 6, 6, 35)]);
      click(atNode, 4, 4);
      expect(view.element.querySelector('.editor-weather output')?.textContent).toBe('0,35');
      // A kind given to the selected area is that area's alone.
      [...view.element.querySelectorAll<HTMLElement>('.editor-weather .on-segmented button')]
        .find((option) => option.textContent === 'Śnieg')
        ?.click();
      expect(model.main.script.start.weather[0]?.kind).toBe('snow');
      key('Escape');
      atNode('pointerdown', 9, 9);
      atNode('pointermove', 12, 12);
      atNode('pointerup', 12, 12);
      expect(model.main.script.start.weather[1]).toMatchObject({ kind: 'rain', density: 5000 });
    });

    it('reaches an area under a later, larger one with a click again on the same spot', async () => {
      const { view, atNode } = await withAreas([area(4, 4, 6, 6), area(2, 2, 12, 12)]);
      click(atNode, 5, 5);
      expect(lit(view)).toEqual(['true', 'false']);
      click(atNode, 5, 5);
      expect(lit(view)).toEqual(['false', 'true']);
      click(atNode, 5, 5);
      expect(lit(view)).toEqual(['true', 'false']);
    });

    it('ends a drag whose capture was lost on a release over the panel, with the area drawn so far', async () => {
      const { view, model, history, atNode } = await withAreas([]);
      atNode('pointerdown', 2, 2);
      atNode('pointermove', 4, 4);
      atNode('lostpointercapture', 4, 4, { buttons: 1 });
      view.element.dispatchEvent(
        new MouseEvent('pointerup', { clientX: 30, clientY: 4, bubbles: true, buttons: 0 }),
      );
      expect(model.main.script.start.weather).toEqual([area(2, 2, 4, 4)]);
      expect(history.nextUndo).not.toBeNull();
    });
  });

  describe('„Popraw pole”', () => {
    /** The cell (9, 8) above the pond, whose water triangle A the rule lays meadow over. */
    const SHORE = 8 * WIDTH + 9;
    const stateOf = (view: { element: HTMLElement }) =>
      view.element.querySelector('.editor-fix .editor-note')?.textContent ?? '';
    /** „Teraz”, then the variants. */
    const tilesOf = (view: { element: HTMLElement }) => [
      ...view.element.querySelectorAll<HTMLButtonElement>('.editor-fix__variant'),
    ];
    /** The panel reads the cell again once the edit ended. */
    const settled = () => Promise.resolve();

    it('chooses a cell, writes a variant as one step and lets the cell go with Esc', async () => {
      const opened = await stage();
      const { view, terrain, history, key, click, pointer, seen, chosenTool, stepName } = opened;
      key('h');
      expect(chosenTool()).toBe('fix');
      expect(seen.mouse?.left).toBe('wybiera pole');
      expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['odznacza pole']);
      expect(stateOf(view)).toBe('Kliknij pole na mapie, a potem wybierz dla niego styk podłoży albo cień.');
      click(9, 8);
      expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
      // The map stores no overlay there, and the rule lays meadow.
      expect(stateOf(view)).toBe(
        'Pole przy hexie 18, 16. Styk zapisany w mapie różni się od doboru automatycznego.',
      );
      const tiles = tilesOf(view);
      expect(tiles).toHaveLength(13);
      // „Teraz” is the cell as it looks: no variant holds both its triangles.
      expect(tiles[0]?.getAttribute('aria-pressed')).toBe('true');
      expect(tiles.map((tile) => tile.getAttribute('aria-label')).slice(0, 5)).toEqual([
        'Pole tak, jak wyglądało, gdy je wybrano. Kliknij, żeby do tego wrócić.',
        'Styk w rogach: lewy górny (wzór 1)',
        'Styk w rogach: lewy górny (wzór 2)',
        'Styk w rogach: prawy górny, prawy dolny i lewy dolny (wzór 1)',
        'Styk w rogach: prawy górny, prawy dolny i lewy dolny (wzór 2)',
      ]);
      const before = [terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]];
      tiles[2]?.click();
      expect(stepName()).toBe('wybór styku podłoży');
      expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toBe('meadow 2 5');
      expect(drawnLayer(terrain, terrain.lanes.transitionsB1[SHORE] ?? 0)).toBe('meadow 2 5');
      expect(terrain.lanes.picks[SHORE]).toBe(1);
      await settled();
      expect(
        tilesOf(view)
          .map((tile) => tile.getAttribute('aria-pressed'))
          .indexOf('true'),
      ).toBe(2);
      expect(stateOf(view)).toBe('Pole przy hexie 18, 16. Styk wybrany ręcznie.');
      // „Teraz” puts back the look the cell had when it was chosen, as a step of its own.
      tilesOf(view)[0]?.click();
      expect(stepName()).toBe('powrót do wyglądu pola z chwili wyboru');
      expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
      await settled();
      expect(tilesOf(view)[0]?.getAttribute('aria-pressed')).toBe('true');
      history.undo();
      expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toBe('meadow 2 5');
      history.undo();
      expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
      key('Escape');
      expect(seen.cells?.chosen).toBeNull();
      expect(stateOf(view)).toBe('Kliknij pole na mapie, a potem wybierz dla niego styk podłoży albo cień.');
      // The right button lets the cell go as Esc does, under the app's own catch of every right press.
      const catchRight = (event: Event) => event.preventDefault();
      window.addEventListener('contextmenu', catchRight, { capture: true });
      click(9, 8);
      pointer('contextmenu', 9, 8, { buttons: 2 });
      expect(seen.cells?.chosen).toBeNull();
      // Both take back a choice still in progress, and the cell chosen before it stays with the look it
      // had when it was chosen.
      click(9, 8);
      tilesOf(view)[2]?.click();
      pointer('pointerdown', 4, 4);
      expect(seen.cells?.chosen).toEqual({ column: 4, row: 4 });
      pointer('contextmenu', 4, 4, { buttons: 2 });
      expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
      tilesOf(view)[0]?.click();
      expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
      pointer('pointerdown', 4, 4);
      key('Escape');
      expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
      window.removeEventListener('contextmenu', catchRight, { capture: true });
      key('b');
      // A tool put down draws nothing.
      expect(seen.cells).toBeNull();
    });

    it('restores the automatic choice as one step, and says where the cell has it already', async () => {
      const { view, terrain, history, key, click, seen, stepName } = await stage();
      key('h');
      click(9, 8);
      const restore = () => view.element.querySelector<HTMLButtonElement>('.editor-fix__restore')?.click();
      restore();
      expect(stepName()).toBe('dobór automatyczny pola');
      expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toMatch(/^meadow [12] \d$/);
      await settled();
      expect(stateOf(view)).toBe('Pole przy hexie 18, 16. Styk i cień są dobrane automatycznie.');
      const step = history.nextUndo;
      restore();
      expect(history.nextUndo).toBe(step);
      expect(seen.said).toEqual(['To pole ma już dobór automatyczny, więc nic się nie zmieniło.']);
      tilesOf(view)[0]?.click();
      expect(seen.said).toEqual([]);
    });
  });

  it('selects with a drag under „Zaznacz”, copies, pastes where a click lands as one step, until Esc', async () => {
    const { view, key, chosenTool, seen, pointer, click, terrain, history, stepName, clipboard } =
      await stage();
    key('s');
    expect(chosenTool()).toBe('select');
    expect(seen.mouse?.left).toBe('zaznacza prostokąt');
    // The pond at (9, 9) with a cell of meadow round it.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    expect(seen.region?.selection?.cells).toEqual({ minCol: 8, maxCol: 10, minRow: 8, maxRow: 10 });
    // F frames the cells corner to corner: an even row's south-west corner at node 2 * 8 - 1, the odd
    // row's north-east one at 2 * 10 + 1 + 2, the last row's south edge at 2 * 10 + 2.
    expect(view.framed()).toEqual({ x0: 15, x1: 23, y0: 16, y1: 22 });
    key('c', { ctrlKey: true });
    expect(clipboard.held?.region).toMatchObject({ columns: 3, rows: 3 });
    key('v', { ctrlKey: true });
    expect(seen.mouse?.left).toBe('wkleja fragment');
    pointer('pointermove', 4, 4, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({
      refused: false,
      label: 'Wklejasz, bez zmian. Kliknij, żeby wkleić',
    });
    const water = terrain.names.materials.indexOf('water shallow');
    click(4, 4);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(terrain.lanes.materials[4 * WIDTH + 4]).toBe(water);
    // The paste stays armed; Esc ends it, then lets the selection go.
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['kończy wklejanie']);
    key('Escape');
    expect(seen.mouse?.left).toBe('zaznacza prostokąt');
    key('Escape');
    expect(seen.region?.selection).toBeNull();
    history.undo();
    expect(terrain.lanes.materials[4 * WIDTH + 4]).not.toBe(water);
  });

  it('saves the selection under „Zapisane fragmenty”, pastes it from its card, and takes a removed one back', async () => {
    const { key, pointer, click, seen, terrain, clipboard, fragments, stepName } = await stage();
    key('s');
    const shelfButton = (text: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.editor-fragments .on-button')].find(
        (control) => control.textContent === text,
      );
    // Nothing is selected yet: the button says what it waits for.
    shelfButton('Zapisz fragment')?.click();
    expect(seen.said).toEqual(['Najpierw zaznacz fragment na mapie']);
    // The pond at (9, 9) with a cell of meadow round it.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    shelfButton('Zapisz fragment')?.click();
    const name = document.querySelector<HTMLInputElement>('dialog input');
    expect(name?.value).toMatch(/ 3 x 3$/);
    if (name !== null) name.value = 'Staw';
    name?.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('dialog .on-button--primary')?.click();
    await vi.waitFor(() => expect(seen.said).toEqual(['Zapisano fragment „Staw”.']));
    expect((await fragments.list()).entries).toMatchObject([{ name: 'Staw', columns: 3, rows: 3 }]);

    // The card pastes with nothing copied: the fragment goes to the clipboard and the ghost follows.
    const card = await vi.waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>('.editor-fragment__take');
      if (found === null) throw new Error('no card yet');
      return found;
    });
    expect(card.textContent).toBe('Staw3 x 3 pól');
    expect(clipboard.held).toBeNull();
    card.click();
    await vi.waitFor(() => expect(seen.mouse?.left).toBe('wkleja fragment'));
    expect(clipboard.held).toMatchObject({
      region: { columns: 3, rows: 3 },
      source: { title: 'Staw', fragment: true },
    });
    const water = terrain.names.materials.indexOf('water shallow');
    click(4, 4);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(terrain.lanes.materials[4 * WIDTH + 4]).toBe(water);

    document.querySelector<HTMLButtonElement>('.editor-fragment [aria-label="Usuń"]')?.click();
    await vi.waitFor(() => expect(seen.said).toEqual(['Usunięto fragment „Staw”.']));
    expect((await fragments.list()).entries).toEqual([]);
    expect(seen.offered.map(({ label }) => label)).toEqual(['Cofnij']);
    seen.offered[0]?.run();
    await vi.waitFor(async () => expect((await fragments.list()).entries).toMatchObject([{ name: 'Staw' }]));
  });

  it('pastes „Bez tła” only what stands out of the ground round a copy, and the map keeps its own there', async () => {
    const { key, pointer, click, terrain, seen } = await stage();
    key('s');
    // The pond at (9, 9) with a cell of meadow round it: the meadow is its background.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const [water, house] = ['water shallow', 'house all'].map((name) =>
      terrain.names.materials.indexOf(name),
    );
    const bare = document.querySelector<HTMLElement>('[data-key="region.withoutBackground"]');
    bare?.click();
    key('v', { ctrlKey: true });
    // The pond lands beside the house ground at (10, 2), its meadow on it.
    const ponds = (): number => terrain.lanes.materials.filter((material) => material === water).length;
    pointer('pointermove', 9, 2, { buttons: 0 });
    click(9, 2);
    expect(ponds()).toBe(2);
    expect(terrain.lanes.materials[2 * WIDTH + 10]).toBe(house);
    // With the background the same paste lays its meadow over the house ground.
    bare?.click();
    pointer('pointermove', 9, 2, { buttons: 0 });
    click(9, 2);
    expect(ponds()).toBe(2);
    expect(terrain.lanes.materials[2 * WIDTH + 10]).not.toBe(house);
    expect(seen.said).toEqual([]);
  });

  it('moves a selection with D only on the drop, as one step its objects and units go along with, and an undo puts them back', async () => {
    const { model, terrain, history, key, pointer, click, seen, stepName, clipboard } = await stage();
    // A beech on the vertex of the cell (2, 1), beside the fixture's person on node (4, 2).
    const beech = { hx: 5, hy: 2 };
    const beechNode = beech.hy * 2 * WIDTH + beech.hx;
    const plant = model.editTerrain(null);
    plant.set('objectType', beechNode, plant.nameIndex('objects', 'beech 01'));
    plant.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    const objects = Array.from(terrain.lanes.objectType);
    const materials = Array.from(terrain.lanes.materials);
    const { units } = model.main.script;
    key('s');
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held;
    key('d');
    expect(seen.mouse?.left).toBe('upuszcza fragment');
    pointer('pointermove', 7, 7, { buttons: 0 });
    // Until the drop the map, the script and the clipboard stay as they were.
    expect(history.nextUndo).toBeNull();
    expect(Array.from(terrain.lanes.objectType)).toEqual(objects);
    expect(model.main.script.units).toBe(units);
    expect(clipboard.held).toBe(copied);
    click(7, 7);
    expect(stepName()).toBe('przeniesienie fragmentu (3 x 3)');
    expect(terrain.lanes.objectType[beechNode]).toBe(NO_OBJECT);
    expect(Array.from(terrain.lanes.objectType).filter((type) => type !== NO_OBJECT)).toHaveLength(1);
    // The person keeps its id on its new node.
    const person = model.main.script.units.find((unit) => unit.id === 'u2');
    expect(person).toBeDefined();
    expect([person?.hx, person?.hy]).not.toEqual([4, 2]);
    history.undo();
    expect(Array.from(terrain.lanes.objectType)).toEqual(objects);
    expect(Array.from(terrain.lanes.materials)).toEqual(materials);
    expect(model.main.script.units).toEqual(units);
    expect(history.nextUndo).toBeNull();
  });

  it('fills a selection from the panel of „Zaznacz” and lists its ground first in „Ostatnie”, and a letter in its dialog chooses no tool', async () => {
    const { key, chosenTool, pointer, terrain, stepName } = await stage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 4, 4);
    pointer('pointerup', 4, 4, { buttons: 0 });
    document.querySelector<HTMLButtonElement>('.editor-region__fills [data-fill="ground"]')?.click();
    const swatch = document.querySelector<HTMLButtonElement>('dialog .editor-swatch[data-ground="mud 2x2"]');
    swatch?.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    expect(chosenTool()).toBe('select');
    swatch?.click();
    document.querySelector<HTMLButtonElement>('dialog .on-button--primary')?.click();
    expect(stepName()).toBe('wypełnienie podłożem (Błoto)');
    expect(terrain.names.materials[terrain.lanes.materials[3 * WIDTH + 3] ?? 0]).toBe('mud 2x2');
    expect(terrain.names.materials[terrain.lanes.materials[3 * WIDTH + 5] ?? 0]).toBe('meadow green');
    const recent = document.querySelector<HTMLElement>('.editor-palette__recent-row .editor-swatch');
    expect(recent?.dataset.ground).toBe('mud 2x2');
  });

  it('refuses a paste past the map’s edge under the pointer and pastes nothing', async () => {
    const { key, seen, pointer, click, history } = await stage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 7, 6);
    pointer('pointerup', 7, 6, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 0, 0, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({ refused: true, label: 'Fragment nie mieści się tu na mapie' });
    click(0, 0);
    expect(history.nextUndo).toBeNull();
  });

  it('lays the clipboard out with X, Y and O, a turn twice as copied, and shows it at once', async () => {
    const { key, seen, pointer, clipboard } = await stage();
    key('s');
    pointer('pointerdown', 8, 7);
    pointer('pointermove', 11, 10);
    pointer('pointerup', 11, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held?.region;
    key('x');
    expect(clipboard.held?.layout).toBe('mirroredX');
    // A turn arms the paste, so its ghost follows the pointer.
    expect(seen.mouse?.left).toBe('wkleja fragment');
    key('y');
    expect(clipboard.held?.layout).toBe('halfTurned');
    key('o');
    expect(clipboard.held?.layout).toBe('same');
    expect(clipboard.held?.region).toEqual(copied);
    expect(clipboard.held?.region).not.toBe(copied);
  });

  it('turns the clipboard a quarter with Shift + O, says it stretches, and twice is the exact half turn', async () => {
    const { view, key, seen, pointer, click, clipboard, stepName } = await stage();
    key('s');
    pointer('pointerdown', 7, 6);
    pointer('pointermove', 11, 9);
    pointer('pointerup', 11, 9, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held?.region;
    if (copied === undefined) throw new Error('nothing was copied');
    const note = () =>
      [...view.element.querySelectorAll('.editor-region .editor-note')]
        .map((line) => line.textContent ?? '')
        .find((text) => text.startsWith('Skopiowano'));
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('quarterTurned');
    expect(clipboard.held?.region).toMatchObject({ columns: copied.rows, rows: copied.columns });
    expect(note()).toBe(
      `Skopiowano: ${copied.rows} x ${copied.columns} pól, obrócony o 90° (rozciągnięty). Ćwierć obrotu rozciąga kształt, bo siatka mapy nie jest kwadratowa. Styki podłoży dobiorą się na nowo, a ręcznie poprawione pola i zapisana w mapie trudność chodzenia wrócą do doboru automatycznego.`,
    );
    pointer('pointermove', 5, 5, { buttons: 0 });
    expect(seen.region?.ghost?.label).toBe('Wklejasz, obrócony o 90° (rozciągnięty). Kliknij, żeby wkleić');
    click(5, 5);
    expect(stepName()).toBe(`wklejenie fragmentu (${copied.rows} x ${copied.columns})`);
    // A mirror of the turned region keeps it turned; the next quarter is the exact half turn of it.
    key('x');
    expect(clipboard.held?.layout).toBe('quarterTurnedMirroredX');
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('mirroredX');
    expect(clipboard.held?.region).toEqual(mirroredRegion(copied, 'horizontal'));
    key('x');
    key('O', { shiftKey: true });
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('halfTurned');
    expect(clipboard.held?.region).toEqual(halfTurnedRegion(copied));
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('threeQuarterTurned');
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('same');
    expect(clipboard.held?.region).toEqual(copied);
  });

  it('plans a paste again when the map changed under its question', async () => {
    const { key, pointer, click, history, stepName, model } = await stage();
    key('s');
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 6, 6, { buttons: 0 });
    click(6, 6);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    // Over the fixture's person on node (4, 2) the paste asks first; an undo lands meanwhile.
    pointer('pointermove', 2, 2, { buttons: 0 });
    click(2, 2);
    const primary = document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
    expect(primary).not.toBeNull();
    history.undo();
    expect(history.nextUndo).toBeNull();
    primary?.click();
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(model.main.script.units.some((unit) => unit.hx === 4 && unit.hy === 2 && unit.id === 'u2')).toBe(
      false,
    );
  });

  it('keeps the clipboard when a cut is cancelled at its question', async () => {
    const { key, pointer, clipboard, history } = await stage();
    key('s');
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held;
    // Round the fixture's person on node (4, 2): the cut asks first.
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('x', { ctrlKey: true });
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('dialog .on-button')].find(
      (button) => !button.classList.contains('on-button--primary'),
    );
    cancel?.click();
    expect(history.nextUndo).toBeNull();
    expect(clipboard.held).toBe(copied);
  });
});
