// @vitest-environment jsdom

import type { Tile } from '@open-northland/world-view/picking';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import { createArmedMap, type MapPick } from '../../../src/shell/map/armed.js';

/** One client px a node, so a pointer's client point is the node it stands on. */
async function armedMap(grabs = false) {
  const view = document.body.appendChild(document.createElement('div'));
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const hints: (string | null)[] = [];
  const kept: boolean[] = [];
  const map = createArmedMap({
    words: (await loadEditorMessages('pol')).shell,
    view,
    canvas,
    nodeAt: (x, y) => ({ col: x, row: y }),
    spaceGrabs: () => grabs,
    armed: (mouse, keepView) => {
      hints.push(mouse);
      kept.push(keepView);
    },
    hint: (mouse) => hints.push(mouse),
  });
  const pointer = (type: string, col: number, row: number, button = 0, altKey = false) =>
    canvas.dispatchEvent(new MouseEvent(type, { clientX: col, clientY: row, button, altKey, bubbles: true }));
  return { view, canvas, map, hints, kept, pointer };
}

/** Pointer `buttons`: the left, the right and the middle alone, and the left with the middle. */
const LEFT = 1;
const RIGHT = 2;
const MIDDLE = 4;
const LEFT_AND_MIDDLE = LEFT | MIDDLE;

function pick(drag: MapPick['drag'], stays = false) {
  const picked: [Tile, number, boolean][] = [];
  const cancelled = vi.fn();
  const spec: MapPick = {
    purpose: 'Wskaż punkt',
    mouse: 'wskazuje punkt',
    drag,
    picked: (at, size, press) => picked.push([at, size, press.alt]),
    stays,
    cancelled,
  };
  return { spec, picked, cancelled };
}

afterEach(() => document.body.replaceChildren());

describe('the armed map', () => {
  it('a pick that hovers says what the left button does over the node under the cursor, until it ends', async () => {
    const { map, hints, pointer } = await armedMap();
    const hovered: (Tile | null)[] = [];
    const spot = pick(null);
    map.hover({ col: 3, row: 4 }, false);
    map.arm({
      ...spot.spec,
      hovering: (at) => {
        hovered.push(at);
        return at?.col === 9 ? 'nie tutaj' : null;
      },
    });
    map.hover({ col: 9, row: 4 }, false);
    map.hover({ col: 9, row: 4 }, false);
    pointer('pointerdown', 9, 4);
    pointer('pointerup', 9, 4);
    // Armed over a node, the pick hovers it at once; the same node twice is told once, and the end of
    // the pick is told by its own answers, not by a hover.
    expect(hovered).toEqual([
      { col: 3, row: 4 },
      { col: 9, row: 4 },
    ]);
    expect(hints).toEqual(['wskazuje punkt', 'wskazuje punkt', 'nie tutaj', null]);
  });

  it('measures a square drag in nodes either way, and stays armed for members until cancelled', async () => {
    const { map, pointer } = await armedMap();
    const square = pick('half', true);
    map.arm(square.spec);
    pointer('pointerdown', 10, 10);
    pointer('pointerup', 12, 15);
    expect(square.picked).toEqual([[{ col: 10, row: 10 }, 5, false]]);
    expect(map.current()).not.toBeNull();
    map.current()?.close();
    expect(square.cancelled).toHaveBeenCalledOnce();
  });

  it('cancels on the right button, and when another pick arms the map', async () => {
    const { map, canvas } = await armedMap();
    const first = pick(null);
    map.arm(first.spec);
    map.arm(pick(null).spec);
    expect(first.cancelled).toHaveBeenCalledOnce();
    const contextMenu = new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
    canvas.dispatchEvent(contextMenu);
    expect(contextMenu.defaultPrevented).toBe(true);
    expect(map.current()).toBeNull();
  });

  it('picks nothing on a press the camera grabs with Space, and drops a press the browser takes back', async () => {
    const grabbed = await armedMap(true);
    const area = pick('range');
    grabbed.map.arm(area.spec);
    grabbed.pointer('pointerdown', 1, 1);
    grabbed.pointer('pointerup', 2, 1);
    expect(area.picked).toEqual([]);
    const { map, pointer } = await armedMap();
    const dropped = vi.fn();
    map.arm({ ...pick('range').spec, dropped });
    pointer('pointerdown', 1, 1);
    pointer('pointercancel', 1, 1);
    expect(dropped).toHaveBeenCalledOnce();
  });

  it('leaves a press with another button held to the camera, and drops one another button joins', async () => {
    const { canvas, map } = await armedMap();
    const dropped = vi.fn();
    const point = pick(null, true);
    map.arm({ ...point.spec, dropped });
    const press = (type: string, col: number, buttons: number) =>
      canvas.dispatchEvent(
        new MouseEvent(type, { clientX: col, clientY: 1, button: 0, buttons, bubbles: true }),
      );
    // The middle button pans while the left goes down.
    press('pointerdown', 1, LEFT_AND_MIDDLE);
    press('pointerup', 1, MIDDLE);
    // The middle button joins a press of the left.
    press('pointerdown', 2, LEFT);
    press('pointermove', 2, LEFT_AND_MIDDLE);
    press('pointerup', 2, MIDDLE);
    expect([point.picked, dropped.mock.calls.length]).toEqual([[], 1]);
    press('pointerdown', 3, LEFT);
    press('pointerup', 3, 0);
    expect(point.picked).toEqual([[{ col: 3, row: 1 }, 0, false]]);
  });

  it('takes back the press the right button joins and stays armed, until a right press of its own', async () => {
    const { canvas, map } = await armedMap();
    const dropped = vi.fn();
    const route = pick('range', true);
    map.arm({ ...route.spec, dropped });
    const press = (type: string, col: number, button: number, buttons: number) =>
      canvas.dispatchEvent(
        new MouseEvent(type, { clientX: col, clientY: 1, button, buttons, bubbles: true, cancelable: true }),
      );
    press('pointerdown', 1, 0, LEFT);
    press('pointermove', 4, 0, LEFT);
    // The browser tells the joining press as a move, then as a menu press.
    press('pointermove', 4, 2, LEFT | RIGHT);
    press('contextmenu', 4, 2, LEFT | RIGHT);
    press('pointerup', 4, 0, RIGHT);
    expect([route.picked, dropped.mock.calls.length, map.current() === null]).toEqual([[], 1, false]);
    press('pointerdown', 4, 2, RIGHT);
    press('contextmenu', 4, 2, RIGHT);
    expect(map.current()).toBeNull();
  });

  it('waits on the banner, picks the middle of the view on Enter, and says whether the map keeps its room', async () => {
    const { view, map, kept } = await armedMap();
    view.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 60 }) as DOMRect;
    const entered: Tile[] = [];
    const point = pick(null);
    map.arm({ ...point.spec, enter: (at) => entered.push(at), keepsView: true, continuous: true });
    const banner = view.querySelector<HTMLElement>('.editor-armed');
    const cancel = view.querySelector<HTMLButtonElement>('.editor-armed button');
    expect(document.activeElement).toBe(banner);
    expect(map.current()?.continuous).toBe(true);
    // Enter on „Anuluj” is the button's own: the browser presses it.
    const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    expect(cancel?.dispatchEvent(enter())).toBe(true);
    expect(entered).toEqual([]);
    banner?.dispatchEvent(enter());
    expect(entered).toEqual([{ col: 60, row: 50 }]);
    expect([map.current(), kept]).toEqual([null, [false, true]]);
  });

  it("takes no pick from a banner pick's press dragged away before its release, and leaves a tool's alone", async () => {
    const { map, pointer } = await armedMap();
    const point = pick(null);
    map.arm(point.spec);
    pointer('pointerdown', 3, 3);
    pointer('pointerup', 30, 3);
    expect(point.picked).toEqual([]);
    pointer('pointerdown', 3, 3);
    pointer('pointerup', 5, 4);
    expect(point.picked).toHaveLength(1);
    const stroke: Tile[] = [];
    map.arm({ tool: true, drag: null, stays: true, picked: (at) => stroke.push(at), cancelled: () => {} });
    pointer('pointerdown', 3, 3);
    pointer('pointerup', 30, 3);
    expect(stroke).toEqual([{ col: 3, row: 3 }]);
  });

  it('hands a pick armed under a still pointer the node the pointer is on', async () => {
    const { map } = await armedMap();
    const hovered: [Tile | null, boolean][] = [];
    map.hover({ col: 3, row: 4 }, false);
    map.arm({ ...pick(null, true).spec, tool: true, hovering: (at, offMap) => hovered.push([at, offMap]) });
    expect(hovered).toEqual([[{ col: 3, row: 4 }, false]]);
  });

  it('gives a tool no keyboard back to a text field after a click, so Space and the arrows move the view', async () => {
    const { map, pointer } = await armedMap();
    const search = document.body.appendChild(document.createElement('input'));
    search.type = 'search';
    search.focus();
    map.arm({ ...pick(null, true).spec, tool: true });
    pointer('pointerdown', 5, 6);
    search.blur();
    pointer('pointerup', 5, 6);
    expect(document.activeElement).not.toBe(search);
  });
});
