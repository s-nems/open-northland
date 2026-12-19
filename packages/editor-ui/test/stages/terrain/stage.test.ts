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
import {
  halfTurnedRegion,
  holdsNode,
  linePieces,
  MOST_NAMES,
  mirroredRegion,
  NO_OBJECT,
  quarterTurnedRegion,
  type Region,
  regionNode,
  regionVertex,
} from '@open-northland/editor/model';
import { copiedEntry, copyRegion, createRegionClipboard, groundRules } from '@open-northland/editor/terrain';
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
import { BRUSH_KEYS } from '../../../src/controls/tool-card/brush-rows.js';
import { editorText, loadEditorMessages } from '../../../src/i18n/index.js';
import type { NodeRange } from '../../../src/layers/range.js';
import { LARGER_BARE_KEY, SMALLER_BARE_KEY } from '../../../src/shell/keys.js';
import type { MapPick } from '../../../src/shell/map/armed.js';
import type { MapPlace } from '../../../src/shell/map/show-on-map.js';
import type { ToolMouse } from '../../../src/shell/status/mouse-line.js';
import type { CellOutlineView } from '../../../src/stages/terrain/cell-outline.js';
import { TERRAIN_KEYS } from '../../../src/stages/terrain/controls.js';
import { groundPlays } from '../../../src/stages/terrain/ground-play.js';
import type { RegionOverlayView } from '../../../src/stages/terrain/region/region-overlay.js';
import { createTerrainStage } from '../../../src/stages/terrain/stage.js';
import { TOOL_LETTERS, type ToolId } from '../../../src/stages/terrain/tools.js';
import { memoryFragmentStore } from '../../support/fragment-store.js';
import { focusArrivesBy, pressOnFocus } from '../../support/keyboard-focus.js';

/** The height „Ustaw wysokość” shows beside its slider. */
const heightShown = (panel: HTMLElement): string | null | undefined =>
  panel.querySelector(`[data-key="${TERRAIN_KEYS.height}"]`)?.parentElement?.querySelector('output')
    ?.textContent;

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
  it('opens on the pointer, which paints nothing, and puts a chosen tool down for it once', async () => {
    const { view, seen, chosenTool, pointer, history } = await stage('pointer');
    expect([chosenTool(), seen.mouse?.left, seen.tool]).toEqual([
      'pointer',
      'klik na obiekcie otwiera go w Obiektach',
      null,
    ]);
    pointer('pointerdown', 3, 4);
    pointer('pointerup', 3, 4, { buttons: 0 });
    expect(history.nextUndo).toBeNull();
    view.element.querySelector<HTMLButtonElement>('[data-tool="ground"]')?.click();
    expect([seen.mouse?.left, seen.tool]).toEqual(['maluje podłoże', 'Podłoże']);
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['pobiera podłoże', 'rozmiar pędzla']);
    expect(view.putDown()).toBe(true);
    expect([chosenTool(), seen.tool, view.putDown()]).toEqual(['pointer', null, false]);
  });

  it('opens with „Chroń ręcznie poprawione pola” off and keeps it on once the author turns it on', async () => {
    const { view } = await stage('pointer');
    const protect = () =>
      view.element.querySelector<HTMLButtonElement>(`[data-key="${TERRAIN_KEYS.protect}"]`);
    view.element.querySelector<HTMLButtonElement>('[data-tool="ground"]')?.click();
    expect(protect()?.getAttribute('aria-checked')).toBe('false');
    protect()?.click();
    view.element.querySelector<HTMLButtonElement>('[data-tool="smooth"]')?.click();
    expect(protect()?.getAttribute('aria-checked')).toBe('true');
  });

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

  it('chooses a tool by its letter, once while the letter is held, and never under Ctrl', async () => {
    const { key, chosenTool, seen } = await stage();
    key('r');
    expect(chosenTool()).toBe('height');
    expect(seen.mouse?.left).toBe('podnosi teren');
    // With Alt a relief tool takes the height „Ustaw wysokość” sets.
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['pobiera wysokość', 'rozmiar pędzla']);
    key('w', { repeat: true });
    key('w', { ctrlKey: true });
    expect(chosenTool()).toBe('height');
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

  it('smooths toward the mean or toward the plane, as „Wygładza” says', async () => {
    const { view, terrain, key, click } = await stage();
    key('g');
    const choice = (label: string): HTMLButtonElement | undefined =>
      [...view.element.querySelectorAll<HTMLButtonElement>('.on-segmented button')].find(
        (made) => made.textContent === label,
      );
    expect(choice('Do średniej')?.getAttribute('aria-pressed')).toBe('true');
    choice('Do płaszczyzny')?.click();
    expect(choice('Do płaszczyzny')?.getAttribute('aria-pressed')).toBe('true');
    // Flat ground is its own plane and its own mean.
    click(4, 4);
    expect(Array.from(terrain.lanes.elevation).every((height) => height === 20)).toBe(true);
  });

  it('steps the brush with [ and ] or , and . inside its range and outlines it under the pointer', async () => {
    const { view, key, seen } = await stage();
    view.hover({ col: 8, row: 6 });
    // A size 3 brush on the vertex of the cell (4, 3), half a cell past its outermost vertices.
    expect(seen.outline).toEqual({ at: { hx: 9, hy: 6 }, shape: { reach: 1.5, shape: 'circle' } });
    key(']');
    expect(seen.outline?.shape.reach).toBe(2.5);
    key('[');
    key('[');
    key('[');
    expect(seen.outline?.shape.reach).toBe(0.5);
    // The comma and the full stop, which a layout typing brackets only with AltGr reaches bare.
    key(LARGER_BARE_KEY);
    expect(seen.outline?.shape.reach).toBe(1.5);
    key(SMALLER_BARE_KEY);
    expect(seen.outline?.shape.reach).toBe(0.5);
    view.shown(false);
    expect(seen.outline?.at).toBeNull();
    expect(seen.mouse).toBeNull();
  });

  it('takes a ground from the map with Alt + click, and the water kind with its tool', async () => {
    const { view, click, key, chosenTool, history } = await stage();
    key('w');
    click(3, 3, { altKey: true });
    expect(chosenTool()).toBe('ground');
    click(9, 9, { altKey: true });
    expect(chosenTool()).toBe('water');
    expect(view.element.querySelector('[aria-label="Rodzaj wody"] [aria-pressed="true"]')?.textContent).toBe(
      'Płytka woda',
    );
    expect(history.nextUndo).toBeNull();
  });

  it('says by the status bar that no tool paints a ground, until the next choice', async () => {
    const { click, key, seen, chosenTool } = await stage();
    click(10, 2, { altKey: true });
    expect(seen.said).toEqual([
      'Podłoża „Ziemia pod budynkiem” nie maluje żadne narzędzie, więc nic nie pobrano.',
    ]);
    expect(chosenTool()).toBe('ground');
    key(']');
    expect(seen.said).toEqual([]);
  });

  it('takes with Alt the height for „Ustaw wysokość” under a relief tool, and never paints', async () => {
    const { view, terrain, history, click, key } = await stage();
    key('t');
    click(2, 2);
    key('r');
    click(2, 2, { altKey: true });
    expect(history.nextUndo?.name.key).toBe('terrain.steps.level');
    expect(terrain.lanes.elevation[2 * WIDTH + 2]).toBe(50);
    key('t');
    expect(heightShown(view.element)).toBe('50');
  });

  it('takes an exact height typed beside the slider and refuses one outside 0 to 250 on its own line', async () => {
    const { view, key } = await stage();
    key('t');
    const field = view.element.querySelector<HTMLInputElement>('.editor-number');
    const note = (): string => {
      const line = view.element.querySelector<HTMLElement>('.editor-fieldnote');
      return line === null || line.hidden ? '' : (line.textContent ?? '');
    };
    const type = (text: string): void => {
      if (field === null) throw new Error('the stage has no height field');
      field.value = text;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    type('251');
    expect(field?.value).toBe('50');
    expect(note()).toBe('Wysokość to liczba całkowita od 0 do 250.');
    type('137');
    expect(note()).toBe('');
    expect(heightShown(view.element)).toBe('137');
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

  it('takes the height under Alt + click and through „Pobierz z mapy”', async () => {
    const { view, terrain, click, key, pointer, seen } = await stage();
    key('t');
    pointer('pointerdown', 2, 2);
    pointer('pointerup', 2, 2);
    key('r');
    click(5, 5);
    key('t');
    click(5, 5, { altKey: true });
    expect(heightShown(view.element)).toBe('25');
    key('t');
    view.element.querySelector<HTMLElement>('.editor-terrain__pick')?.click();
    const pick = seen.pick;
    expect(pick !== null && pick.tool !== true ? pick.mouse : null).toBe('pobiera wysokość');
    // An armed map takes the left button: the brush neither paints nor shows.
    click(7, 7);
    expect(terrain.lanes.elevation[7 * WIDTH + 7]).toBe(20);
    seen.pick?.picked({ col: 4, row: 4 }, 0, { alt: false, clientX: 0, clientY: 0 });
    expect(heightShown(view.element)).toBe('50');
  });

  it('hands the keyboard to the tool when its letter hides the focused option', async () => {
    const { view, key } = await stage();
    key('r');
    focusArrivesBy('keyboard');
    const strength = view.element.querySelector<HTMLInputElement>(`[data-key="${TERRAIN_KEYS.strength}"]`);
    strength?.focus();
    key('b');
    const focused = document.activeElement;
    expect(focused instanceof HTMLElement ? focused.dataset.tool : undefined).toBe('ground');
  });

  it('keeps the keyboard in the panel once a press on the map took it to the page', async () => {
    const { view, key, click } = await stage();
    key('g');
    click(4, 4);
    expect(document.activeElement).toBe(view.element);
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

  it('walks „Koło” and „Kwadrat” as one tab stop with the arrows, and the tool grid to its ends', async () => {
    const { view, seen } = await stage();
    view.hover({ col: 8, row: 6 });
    focusArrivesBy('keyboard');
    const strip = view.element.querySelector<HTMLElement>(`[data-key="${BRUSH_KEYS.shape}"]`);
    const [circle, square] = strip === null ? [] : [...strip.querySelectorAll('button')];
    expect([circle?.tabIndex, square?.tabIndex]).toEqual([0, -1]);
    circle?.focus();
    circle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(seen.outline?.shape.shape).toBe('square');
    expect(document.activeElement).toBe(square);
    const level = view.element.querySelector<HTMLElement>('[data-tool="level"]');
    level?.focus();
    const walkedTo = (key: string): string | undefined => {
      level?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      const focused = document.activeElement;
      return focused instanceof HTMLElement ? focused.dataset.tool : undefined;
    };
    expect(walkedTo('Home')).toBe('pointer');
    level?.focus();
    expect(walkedTo('End')).toBe('weather');
  });

  it('brings what an undone stroke changed into view', async () => {
    const { view, history, click, seen } = await stage();
    click(4, 4);
    history.undo();
    view.travelled();
    // A size 3 brush at (4, 4) paints nothing on a meadow; a raise changes the heights around it.
    expect(seen.revealed).toEqual([]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    click(4, 4);
    history.undo();
    view.travelled();
    // Cells 3..5 of rows 3..5 changed, corner to corner: an even row's south-west corner at node
    // 2 * 3 - 1, an odd row's north-east one at 2 * 5 + 1 + 2, the last row's south edge at 2 * 5 + 2.
    expect(seen.revealed).toEqual([{ x0: 5, x1: 13, y0: 6, y1: 12 }]);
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

  it("takes with Alt a cell's colour, and keeps the chosen one where the cell has none", async () => {
    const { view, model, key, click, seen } = await stage();
    const edit = model.editTerrain(null);
    edit.set('tints', 3 * WIDTH + 3, DARK);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    key('c');
    const chosen = () =>
      view.element.querySelector<HTMLElement>('.editor-tints__groups [aria-pressed="true"]')?.dataset.tint;
    view.element.querySelector<HTMLElement>(`.editor-tints__groups [data-tint="${TORCH}"]`)?.click();
    click(6, 6, { altKey: true });
    expect(chosen()).toBe(String(TORCH));
    expect(seen.said).toEqual(['To pole nie ma barwy, więc wybrana barwa zostaje.']);
    click(3, 3, { altKey: true });
    expect(chosen()).toBe(String(DARK));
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

  it('lays a road where the game cannot lay it yet and says how many fields wait', async () => {
    const { terrain, key, atNode, seen } = await stage();
    key('a');
    atNode('pointerdown', 20, 4);
    atNode('pointerup', 20, 4);
    expect(terrain.lanes.roads[4 * 2 * WIDTH + 20]).toBe(1);
    expect(seen.said).toEqual(['1 pole drogi czeka, aż pole się zwolni: drzewa i rośliny (1).']);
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

    it('keeps the frame still while another button moves the view', async () => {
      const { model, atNode } = await withAreas([]);
      atNode('pointerdown', 2, 2);
      atNode('pointermove', 4, 4);
      atNode('pointermove', 20, 20, { buttons: 5 });
      atNode('pointerup', 20, 20, { buttons: 0 });
      expect(model.main.script.start.weather).toEqual([area(2, 2, 4, 4)]);
    });

    it('says a drag was taken back until the next drag, selection or removal is accepted', async () => {
      const { model, atNode, key, seen } = await withAreas([area(2, 2, 4, 4)]);
      const cancelled = 'Przeciąganie anulowane: żaden obszar się nie zmienił.';
      const cancel = () => {
        atNode('pointerdown', 10, 10);
        atNode('pointermove', 14, 14);
        key('Escape');
        atNode('pointerup', 14, 14, { buttons: 0 });
        expect(seen.said).toEqual([cancelled]);
      };
      cancel();
      atNode('pointerdown', 10, 10);
      atNode('pointermove', 14, 14);
      atNode('pointerup', 14, 14, { buttons: 0 });
      expect(model.main.script.start.weather).toHaveLength(2);
      expect(seen.said).toEqual([]);
      cancel();
      atNode('pointerdown', 3, 3);
      atNode('pointerup', 3, 3, { buttons: 0 });
      expect(seen.said).toEqual([]);
    });

    it('removes a focused area with Delete', async () => {
      const { view, model } = await withAreas([area(2, 2, 4, 4), area(8, 2, 10, 4)]);
      const row = view.element.querySelectorAll<HTMLElement>('.editor-weather__area')[1];
      row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      expect(model.main.script.start.weather).toEqual([area(2, 2, 4, 4)]);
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

    it('waits through a pan the camera takes in the middle of a drag, and draws the whole area', async () => {
      const { model, atNode } = await withAreas([]);
      atNode('pointerdown', 2, 2);
      atNode('pointermove', 4, 4);
      atNode('lostpointercapture', 4, 4, { buttons: 5 });
      atNode('pointermove', 20, 20, { buttons: 5 });
      atNode('pointermove', 8, 6);
      atNode('pointerup', 8, 6);
      expect(model.main.script.start.weather).toEqual([area(2, 2, 8, 6)]);
    });
  });

  it('arms „Barwa” on the first tint and says where none is to take off', async () => {
    const { view, key, seen } = await stage();
    key('c');
    expect(
      view.element.querySelector<HTMLElement>('.editor-tints__groups [aria-pressed="true"]')?.dataset.tint,
    ).toBe(String(DARK));
    view.element.querySelector<HTMLElement>('.editor-tints__none')?.click();
    view.hover({ col: 8, row: 8 });
    expect(seen.mouse?.left).toBe('to pole nie ma barwy');
  });

  it('shows the tints on the ground the author chose, whatever the pointer passes over', async () => {
    const { view, key, click, seen, history } = await stage();
    key('c');
    const shown = () => view.element.querySelector('.editor-tints__shown')?.textContent;
    const offered = () =>
      [...view.element.querySelectorAll<HTMLElement>('.editor-tints__samples button')].map(
        (chip) => chip.dataset.ground,
      );
    // The map's grounds from the commonest, the meadow then the pond, and every other a tool paints.
    expect(offered()).toEqual([
      'meadow green',
      'water shallow',
      'mud 2x2',
      'plaster 1x1',
      'mountain all',
      'misc',
    ]);
    expect(shown()).toBe('Łąka');
    // The pond's vertex, of the cell (9, 9) on an odd row.
    view.hover({ col: 19, row: 18 });
    expect(shown()).toBe('Łąka');
    view.element.querySelector<HTMLElement>('.editor-tints__samples [data-ground="water shallow"]')?.click();
    expect(shown()).toBe('Płytka woda');
    view.hover({ col: 8, row: 8 });
    click(4, 4);
    expect(shown()).toBe('Płytka woda');
    click(4, 4, { altKey: true });
    expect(shown()).toBe('Łąka');
    // „Próbnik” takes what Alt + click takes, as no step.
    const lastStep = history.nextUndo;
    view.element.querySelector<HTMLElement>('.editor-terrain__sampler')?.click();
    const pick = seen.pick;
    expect(pick !== null && pick.tool !== true ? pick.mouse : null).toBe('pobiera barwę i podłoże podglądu');
    pick?.picked({ col: 19, row: 18 }, 0, { alt: false, clientX: 0, clientY: 0 });
    expect(shown()).toBe('Płytka woda');
    expect(history.nextUndo).toBe(lastStep);
  });

  it('cancels „Próbnik” armed under one tool when another is taken up', async () => {
    const { view, seen } = await stage();
    const sampler = view.element.querySelector<HTMLElement>('.editor-terrain__sampler');
    sampler?.click();
    expect(seen.pick).not.toBeNull();
    view.element.querySelector<HTMLButtonElement>('[data-tool="height"]')?.click();
    expect([seen.pick, sampler?.hidden]).toEqual([null, true]);
    expect(document.activeElement).not.toBe(sampler);
  });

  it('says when a stroke under „Tylko ląd” tinted nothing', async () => {
    const { view, key, click, seen } = await stage();
    key('c');
    view.element.querySelector<HTMLElement>(`[data-key="${TERRAIN_KEYS.landOnly}"]`)?.click();
    key('[');
    // A brush of one vertex on the pond's vertex, of the cell (9, 9).
    click(9, 9);
    expect(seen.said).toEqual([
      'Nic się nie zmieniło: pola mają już tę barwę albo to woda, którą „Tylko ląd” omija.',
    ]);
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
    const variantsHidden = (view: { element: HTMLElement }) =>
      view.element.querySelector('.editor-fix__variants')?.hasAttribute('hidden');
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

    it('sets „Cień zbocza” as one step a run of the slider', async () => {
      const { view, terrain, history, key, click, stepName } = await stage();
      key('h');
      click(4, 4);
      const slider = view.element.querySelector<HTMLInputElement>('.editor-fix input[type="range"]');
      for (const value of ['200', '210']) {
        if (slider !== null) slider.value = value;
        slider?.dispatchEvent(new Event('input'));
      }
      slider?.dispatchEvent(new Event('change'));
      expect(stepName()).toBe('zmiana cienia zbocza');
      expect(terrain.lanes.shade[4 * WIDTH + 4]).toBe(210);
      await settled();
      expect(stateOf(view)).toContain('Cień ustawiony ręcznie.');
      history.undo();
      expect(terrain.lanes.shade[4 * WIDTH + 4]).toBe(0xffff);
      expect(history.nextUndo).toBeNull();
    });

    it('reads the chosen cell again when it shows after another tool changed the ground round it', async () => {
      const { view, key, click } = await stage();
      key('h');
      click(9, 8);
      expect(variantsHidden(view)).toBe(false);
      // Meadow over the pond: the cell above it has no water left under the meadow.
      key('b');
      click(9, 9);
      key('h');
      expect(variantsHidden(view)).toBe(true);
      expect(stateOf(view)).toContain('Pole przy hexie 18, 16.');
    });

    it('says a cell where no two grounds meet offers no variant, and walks the variants with the arrows', async () => {
      const { view, key, click } = await stage();
      key('h');
      click(3, 3);
      expect(variantsHidden(view)).toBe(true);
      click(9, 8);
      focusArrivesBy('keyboard');
      const tiles = tilesOf(view);
      tiles[1]?.focus();
      expect(pressOnFocus('ArrowRight')).toBe(true);
      expect(document.activeElement).toBe(tiles[2]);
      expect(pressOnFocus('ArrowDown')).toBe(true);
      expect(document.activeElement).toBe(tiles[6]);
      // „Teraz” stands alone on the line above the variants.
      tiles[1]?.focus();
      expect(pressOnFocus('ArrowUp')).toBe(true);
      expect(document.activeElement).toBe(tiles[0]);
      // A cell the keyboard's variant goes with hands the keyboard to the tool's tile.
      key('Escape');
      expect((document.activeElement as HTMLElement | null)?.dataset.tool).toBe('fix');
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

  it('selects the whole map with Ctrl + A under „Zaznacz”, which F frames as its nodes', async () => {
    const { view, key, seen } = await stage();
    key('s');
    expect(view.framed()).toBeNull();
    key('a', { ctrlKey: true });
    expect(seen.region?.selection?.cells).toEqual({
      minCol: 0,
      maxCol: WIDTH - 1,
      minRow: 0,
      maxRow: WIDTH - 1,
    });
    expect(view.framed()).toEqual({ x0: 0, x1: 2 * WIDTH - 1, y0: 0, y1: 2 * WIDTH - 1 });
    key('q');
    expect(view.framed()).toBeNull();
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

  it('says before a paste how many pieces a quarter turn breaks the slanted roads and walls into', async () => {
    const { view, key, pointer, clipboard, model } = await stage();
    key('s');
    pointer('pointerdown', 4, 4);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const held = clipboard.held;
    if (held === null) throw new Error('nothing was copied');
    // A road and a wall of the first player down one slant from the region's first vertex.
    const [u0, v0] = regionVertex(held.region, 0, 0);
    const slant: number[] = [];
    for (let step = 0; holdsNode(held.region, u0 + step, v0 + step); step++)
      slant.push(regionNode(held.region, u0 + step, v0 + step));
    const lines: Region = {
      ...held.region,
      nodes: {
        ...held.region.nodes,
        roads: Uint32Array.from(slant),
        objects: {
          at: Uint32Array.from(slant),
          type: new Uint32Array(slant.length),
          level: new Uint8Array(slant.length),
          owner: new Uint8Array(slant.length),
          chest: new Uint8Array(slant.length),
          tint: new Uint32Array(slant.length).fill(NEUTRAL_TINT),
          infinite: new Uint8Array(slant.length),
        },
      },
    };
    const after = linePieces(quarterTurnedRegion(lines));
    expect(linePieces(lines)).toEqual({ roads: 1, walls: 1 });
    expect(after.roads).toBeGreaterThan(1);
    clipboard.held = copiedEntry(lines, { mapId: model.meta.header.map, title: 'Ta mapa' });
    key('O', { shiftKey: true });
    const note = [...view.element.querySelectorAll('.editor-region .editor-note')]
      .map((line) => line.textContent ?? '')
      .find((text) => text.startsWith('Skopiowano'));
    expect(note).toContain(
      `Mury i drogi po skosie rozpadną się na kawałki: mury z 1 na ${after.walls}, drogi z 1 na ${after.roads}.`,
    );
    // Turned back by half nothing breaks, and the note says nothing of it.
    key('O', { shiftKey: true });
    expect(
      [...view.element.querySelectorAll('.editor-region .editor-note')].some((line) =>
        line.textContent?.includes('rozpadną się'),
      ),
    ).toBe(false);
  });

  it('says on the ghost before a paste which units stay behind and which walls lose their owner', async () => {
    const { key, seen, pointer, click, clipboard, stepName } = await stage();
    key('s');
    // Round the fixture's person on node (4, 2).
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('c', { ctrlKey: true });
    const held = clipboard.held;
    if (held === null) throw new Error('nothing was copied');
    expect(held.region.units).toHaveLength(1);
    // Copied where the person and a wall belonged to a player this map lacks.
    const lacking = 15;
    const [u, v] = regionVertex(held.region, 0, 0);
    const foreign: Region = {
      ...held.region,
      units: held.region.units.map(({ at, unit }) => ({ at, unit: { ...unit, seat: lacking } })),
      nodes: {
        ...held.region.nodes,
        objects: {
          at: Uint32Array.of(regionNode(held.region, u, v)),
          type: new Uint32Array(1),
          level: new Uint8Array(1),
          owner: Uint8Array.of(lacking),
          chest: new Uint8Array(1),
          tint: new Uint32Array(1).fill(NEUTRAL_TINT),
          infinite: new Uint8Array(1),
        },
      },
    };
    clipboard.held = copiedEntry(foreign, { mapId: 'inna_mapa', title: 'Inna mapa' });
    key('v', { ctrlKey: true });
    pointer('pointermove', 7, 7, { buttons: 0 });
    expect(seen.region?.ghost?.label).toBe(
      'Wklejasz, bez zmian. Kliknij, żeby wkleić. Bez 1 jednostki gracza, którego tu nie ma. 1 mur lub brama bez właściciela',
    );
    click(7, 7);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(seen.said.join(' ')).toContain('Niewklejone jednostki graczy, których ta mapa nie ma: 1.');
  });

  it('names the map a region came from, says whose its units are, and refuses one larger than the map', async () => {
    const { view, key, seen, pointer, click, clipboard, history } = await stage();
    key('s');
    // Round the fixture's person on node (4, 2).
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('c', { ctrlKey: true });
    const held = clipboard.held;
    if (held === null) throw new Error('nothing was copied');
    expect(held.region.units.length).toBeGreaterThan(0);
    clipboard.held = copiedEntry(held.region, { mapId: 'inna_mapa', title: 'Inna mapa' });
    key('v', { ctrlKey: true });
    const note = [...view.element.querySelectorAll('.editor-region .editor-note')].find((line) =>
      line.textContent?.startsWith('Skopiowano'),
    );
    expect(note?.textContent).toBe(
      'Skopiowano z mapy „Inna mapa”: 3 x 3 pól, bez zmian. Jednostki, mury i bramy trafią do graczy o tych samych numerach. Jednostki graczy, których ta mapa nie ma, nie zostaną wklejone.',
    );
    // A region of 14 x 2 cells fits nowhere on the map of 12 x 12, and the ghost says so.
    const wide = openGround(bakedGround(RULES, WIDTH + 2, 2, Array(2 * (WIDTH + 2)).fill(MEADOW)));
    const box = { minCol: 0, maxCol: WIDTH + 1, minRow: 0, maxRow: 1 };
    clipboard.held = copiedEntry(copyRegion(wide.model.main, box, RULES), {
      mapId: 'szeroka',
      title: 'Szeroka',
    });
    key('Escape');
    key('v', { ctrlKey: true });
    pointer('pointermove', 6, 6, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({
      refused: true,
      label: 'Fragment ma 14 x 2 pól, a cała mapa 12 x 12: nie zmieści się nigdzie',
    });
    click(6, 6);
    expect(history.nextUndo).toBeNull();
  });

  it('says a copy of the whole map mirrored left for right fits nowhere, its rows half a cell over', async () => {
    const { key, seen, pointer, click, history } = await stage();
    // The cell whose node centres a region of the whole map on it.
    const middle = WIDTH / 2 - 1;
    key('s');
    pointer('pointerdown', 0, 0);
    pointer('pointermove', WIDTH - 1, WIDTH - 1);
    pointer('pointerup', WIDTH - 1, WIDTH - 1, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('x');
    pointer('pointermove', middle, middle, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({
      refused: true,
      label:
        'Fragment jest tak duży jak mapa, a jego rzędy są przesunięte o pół pola względem jej rzędów: nie zmieści się nigdzie',
    });
    click(middle, middle);
    expect(history.nextUndo).toBeNull();
    // Mirrored back it lands where it was copied.
    key('x');
    pointer('pointermove', middle, middle, { buttons: 0 });
    expect(seen.region?.ghost?.refused).toBe(false);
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

  it('holds „Wytnij” without objects and says why, as Ctrl + X does', async () => {
    const { view, key, pointer, seen, clipboard, history } = await stage();
    key('s');
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    const objects = view.element.querySelector<HTMLButtonElement>('.editor-region .on-switch');
    objects?.click();
    const cut = [
      ...view.element.querySelectorAll<HTMLButtonElement>('.editor-region__actions .on-button'),
    ][1];
    expect(cut?.getAttribute('aria-disabled')).toBe('true');
    key('x', { ctrlKey: true });
    expect(seen.said).toEqual(['Bez obiektów wycinanie niczego nie zdejmuje: włącz „Razem z obiektami”']);
    expect(clipboard.held).toBeNull();
    expect(history.nextUndo).toBeNull();
  });
});
