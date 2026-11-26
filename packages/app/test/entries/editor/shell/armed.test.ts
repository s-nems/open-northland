// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createArmedMap, type MapPick } from '../../../../src/entries/editor/shell/armed.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import type { Tile } from '../../../../src/view/picking.js';

/** One client px a node, so a pointer's client point is the node it stands on. */
async function armedMap(grabs = false) {
  const view = document.body.appendChild(document.createElement('div'));
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const hints: (string | null)[] = [];
  const kept: boolean[] = [];
  const toolHints: (string | null)[] = [];
  const map = createArmedMap({
    words: (await loadEditorMessages('pol')).shell,
    view,
    canvas,
    nodeAt: (x, y) => ({ col: x, row: y }),
    spaceGrabs: () => grabs,
    armed: (mouse, keepPane) => {
      hints.push(mouse);
      kept.push(keepPane);
    },
    hint: (mouse) => toolHints.push(mouse),
  });
  const pointer = (type: string, col: number, row: number, button = 0, altKey = false) =>
    canvas.dispatchEvent(new MouseEvent(type, { clientX: col, clientY: row, button, altKey, bubbles: true }));
  return { view, canvas, map, hints, kept, toolHints, pointer };
}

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
  it('names its purpose in the banner and the status bar until the pick lands', async () => {
    const { view, map, hints, pointer } = await armedMap();
    const area = pick('range');
    map.arm(area.spec);
    expect(view.querySelector('.editor-armed')?.textContent).toBe('Wskaż punktAnuluj');
    expect(view.hasAttribute('data-armed')).toBe(true);
    pointer('pointerdown', 10, 10);
    pointer('pointerup', 13, 10);
    expect(area.picked).toEqual([[{ col: 10, row: 10 }, 3, false]]);
    expect(hints).toEqual(['wskazuje punkt', null]);
    expect(map.current()).toBeNull();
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

  it('waits on the banner, picks the middle of the view on Enter, and says whether the pane stays', async () => {
    const { view, map, kept } = await armedMap();
    view.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 60 }) as DOMRect;
    const entered: Tile[] = [];
    const point = pick(null);
    map.arm({ ...point.spec, enter: (at) => entered.push(at), keepsPane: true, continuous: true });
    const cancel = view.querySelector<HTMLButtonElement>('.editor-armed button');
    expect(document.activeElement).toBe(cancel);
    expect(map.current()?.continuous).toBe(true);
    cancel?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(entered).toEqual([{ col: 60, row: 50 }]);
    expect([map.current(), kept]).toEqual([null, [false, true]]);
  });

  it('gives the banner the keyboard back after each pick of a pick that stays', async () => {
    const { view, map, pointer } = await armedMap();
    map.arm(pick(null, true).spec);
    const cancel = view.querySelector<HTMLButtonElement>('.editor-armed button');
    (document.activeElement as HTMLElement | null)?.blur();
    pointer('pointerdown', 3, 3);
    pointer('pointerup', 3, 3);
    expect(document.activeElement).toBe(cancel);
  });

  it('arms a tool without a banner, tells it the pointer and Alt, and gives the keyboard back', async () => {
    const { view, map, hints, toolHints, pointer } = await armedMap();
    const control = document.body.appendChild(document.createElement('button'));
    control.focus();
    const hovered: [Tile | null, boolean][] = [];
    const place = pick(null, true);
    map.arm({ ...place.spec, tool: true, hovering: (at, offMap) => hovered.push([at, offMap]) });
    expect([
      view.querySelector<HTMLElement>('.editor-armed')?.hidden,
      view.hasAttribute('data-armed'),
    ]).toEqual([true, false]);
    map.hover({ col: 4, row: 2 }, false);
    map.hover({ col: -3, row: 2 }, true);
    map.hover(null, false);
    map.hint('nic nie stawia: poza mapą');
    pointer('pointerdown', 5, 6, 0, true);
    // A press on the canvas takes the focus from the control, as the browser does.
    control.blur();
    pointer('pointerup', 5, 6);
    expect(hovered).toEqual([
      [{ col: 4, row: 2 }, false],
      [{ col: -3, row: 2 }, true],
      [null, false],
    ]);
    expect(place.picked).toEqual([[{ col: 5, row: 6 }, 0, true]]);
    expect(document.activeElement).toBe(control);
    map.current()?.close();
    expect([hints, toolHints]).toEqual([[], ['wskazuje punkt', 'nic nie stawia: poza mapą', null]]);
  });
});
