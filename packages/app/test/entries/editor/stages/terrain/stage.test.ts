// @vitest-environment jsdom

import { createHistory } from '@open-northland/editor/history';
import type { Brush } from '@open-northland/editor/terrain';
import { groundRules } from '@open-northland/editor/terrain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bakedGround,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
} from '../../../../../../editor/test/support/ground.js';
import type { NodeRange } from '../../../../../src/entries/editor/layers/range.js';
import type { MapPick } from '../../../../../src/entries/editor/shell/armed.js';
import type { Vertex } from '../../../../../src/entries/editor/stages/terrain/path.js';
import {
  createTerrainStage,
  type ToolMouse,
} from '../../../../../src/entries/editor/stages/terrain/stage.js';
import { editorText, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { focusArrivesBy } from '../../../../support/keyboard-focus.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const WIDTH = 12;
const MEADOW = RULES.rankOf('meadow green');
const MOUNTAIN = RULES.rankOf('mountain all');
const WATER = RULES.rankOf('water shallow');

/**
 * The stage open over a 12 x 12 meadow at height 20, with a pond in the cell (9, 9) and, at (10, 2),
 * rock that no tool paints. One client px is a node, so the vertex of the cell (c, r) is the client
 * point (2c + (r & 1), 2r).
 */
async function stage() {
  const cells = Array.from({ length: WIDTH * WIDTH }, () => MEADOW);
  cells[9 * WIDTH + 9] = WATER;
  cells[2 * WIDTH + 10] = MOUNTAIN;
  const elevation = Array.from({ length: WIDTH * WIDTH }, () => 20);
  const { model, terrain } = openGround({ ...bakedGround(RULES, WIDTH, WIDTH, cells), elevation });
  const words = await loadEditorMessages('pol');
  const history = createHistory();
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const seen: {
    mouse: ToolMouse | null;
    outline: { at: Vertex | null; brush: Brush } | null;
    pick: MapPick | null;
    revealed: NodeRange[];
  } = { mouse: null, outline: null, pick: null, revealed: [] };
  const view = createTerrainStage({
    words,
    model,
    history,
    rules: RULES,
    swatches: Promise.resolve(new Map()),
    busy: () => false,
    map: {
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      spaceGrabs: () => false,
      armed: () => seen.pick !== null,
      outline: (at, brush) => {
        seen.outline = { at, brush };
      },
      setMouse: (mouse) => {
        seen.mouse = mouse;
      },
      arm: (pick) => {
        seen.pick = pick;
      },
      reveal: (box) => seen.revealed.push(box),
    },
  });
  document.body.append(view.element);
  view.shown(true);
  const pointer = (type: string, column: number, row: number, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(
      new MouseEvent(type, { clientX: 2 * column + (row & 1), clientY: 2 * row, bubbles: true, ...init }),
    );
  const click = (column: number, row: number, init: MouseEventInit = {}): void => {
    pointer('pointerdown', column, row, init);
    pointer('pointerup', column, row, init);
  };
  const key = (pressed: string, init: KeyboardEventInit = {}) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, bubbles: true, ...init }));
  const chosenTool = (): string | undefined =>
    view.element.querySelector<HTMLElement>('.editor-tool[aria-pressed="true"]')?.dataset.tool;
  const refusal = (): string => view.element.querySelector('.editor-terrain__refusal')?.textContent ?? '';
  const stepName = (): string | null =>
    history.nextUndo === null ? null : editorText(words, history.nextUndo.name, 'pl');
  return { view, terrain, history, seen, pointer, click, key, chosenTool, refusal, stepName };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the Terrain stage', () => {
  it("opens on „Podłoże” with the palette's first ground and says what the mouse does", async () => {
    const { seen, chosenTool } = await stage();
    expect(chosenTool()).toBe('ground');
    expect(seen.mouse?.left).toBe('maluje podłoże');
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['pobiera podłoże', 'rozmiar pędzla']);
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

  it('chooses a tool by its letter, once while the letter is held, and never under Ctrl', async () => {
    const { key, chosenTool, seen } = await stage();
    key('r');
    expect(chosenTool()).toBe('raise');
    expect(seen.mouse?.left).toBe('podnosi teren');
    // A raise takes nothing from the map with Alt.
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['rozmiar pędzla']);
    key('w', { repeat: true });
    key('w', { ctrlKey: true });
    expect(chosenTool()).toBe('raise');
    // A tool that is not built has no key.
    key('s');
    expect(chosenTool()).toBe('raise');
  });

  it('steps the brush with [ and ] inside its range and outlines it under the pointer', async () => {
    const { view, key, seen } = await stage();
    view.hover({ col: 8, row: 6 });
    expect(seen.outline).toEqual({ at: { column: 4, row: 3 }, brush: { size: 3, shape: 'circle' } });
    key(']');
    expect(seen.outline?.brush.size).toBe(5);
    key('[');
    key('[');
    key('[');
    expect(seen.outline?.brush.size).toBe(1);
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
    expect(view.element.querySelector('.on-segmented [aria-pressed="true"]')?.textContent).toBe('Płytka');
    expect(history.nextUndo).toBeNull();
  });

  it('says beside the options that no tool paints a ground, until the next choice', async () => {
    const { click, key, refusal, chosenTool } = await stage();
    click(10, 2, { altKey: true });
    expect(refusal()).toBe('Podłoża „mountain all” nie maluje żadne narzędzie, więc nic nie pobrano.');
    expect(chosenTool()).toBe('ground');
    key(']');
    expect(refusal()).toBe('');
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
    expect(view.element.querySelector('.editor-terrain__section output')?.textContent).toBe('25');
    view.element.querySelector<HTMLElement>('.editor-terrain__pick')?.click();
    expect(seen.pick?.mouse).toBe('pobiera wysokość');
    // An armed map takes the left button: the brush neither paints nor shows.
    click(7, 7);
    expect(terrain.lanes.elevation[7 * WIDTH + 7]).toBe(20);
    seen.pick?.picked({ col: 4, row: 4 }, 0);
    expect(view.element.querySelector('.editor-terrain__section output')?.textContent).toBe('50');
  });

  it('hands the keyboard to the tool when its letter hides the focused option', async () => {
    const { view, key } = await stage();
    key('r');
    focusArrivesBy('keyboard');
    const strength = view.element.querySelector<HTMLInputElement>('.editor-slider input');
    strength?.focus();
    key('b');
    const focused = document.activeElement;
    expect(focused instanceof HTMLElement ? focused.dataset.tool : undefined).toBe('ground');
  });

  it("gives the keyboard to the tool's tile once a press on the map took it to the page", async () => {
    const { key, click } = await stage();
    key('g');
    click(4, 4);
    const focused = document.activeElement;
    expect(focused instanceof HTMLElement ? focused.dataset.tool : undefined).toBe('smooth');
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
    expect(seen.revealed).toEqual([{ x0: 6, x1: 11, y0: 6, y1: 10 }]);
  });
});
