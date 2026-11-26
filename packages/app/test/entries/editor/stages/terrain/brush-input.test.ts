// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { createBrushInput } from '../../../../../src/entries/editor/stages/terrain/brush-input.js';
import type { Vertex } from '../../../../../src/entries/editor/stages/terrain/path.js';

interface Options {
  readonly grabs?: boolean;
  readonly paints?: boolean;
  readonly picks?: boolean;
  readonly spacing?: number;
  readonly reachesPointer?: boolean;
}

/** One client px a vertex, so a pointer's client point is the vertex it stands on. */
function brush(options: Options = {}) {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const told: string[] = [];
  const input = createBrushInput({
    canvas,
    vertexAt: (x, y) => (x < 0 ? null : { column: x, row: y }),
    spaceGrabs: () => options.grabs === true,
    paints: () => options.paints !== false,
    pick(at: Vertex) {
      if (options.picks !== true) return false;
      told.push(`pick ${at.column},${at.row}`);
      return true;
    },
    begin() {
      told.push('begin');
      return {
        stroke: { stamp: () => {}, end: () => told.push('end') },
        stamp: (at) => told.push(`stamp ${at.column},${at.row}`),
        spacing: options.spacing ?? 1,
        reachesPointer: options.reachesPointer !== false,
      };
    },
    stroking: (on) => told.push(on ? 'stroking' : 'idle'),
  });
  const pointer = (type: string, column: number, row: number, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(new MouseEvent(type, { clientX: column, clientY: row, bubbles: true, ...init }));
  return { input, told, pointer };
}

afterEach(() => document.body.replaceChildren());

describe('the brush on the map', () => {
  it('paints one stroke from the press to the release, a stamp at each vertex of the way', () => {
    const { told, pointer } = brush();
    pointer('pointerdown', 2, 3);
    pointer('pointermove', 4, 3);
    pointer('pointerup', 4, 3);
    expect(told).toEqual(['begin', 'stroking', 'stamp 2,3', 'stamp 3,3', 'stamp 4,3', 'end', 'idle']);
  });

  it('keeps a wide brush to its spacing and still reaches the vertex the pointer came up on', () => {
    const { told, pointer } = brush({ spacing: 3 });
    pointer('pointerdown', 0, 0);
    pointer('pointermove', 7, 0);
    pointer('pointerup', 7, 0);
    expect(told.filter((line) => line.startsWith('stamp'))).toEqual([
      'stamp 0,0',
      'stamp 3,0',
      'stamp 6,0',
      'stamp 7,0',
    ]);
  });

  it('adds no stamp on the release for a tool whose stamps add up', () => {
    const { told, pointer } = brush({ spacing: 3, reachesPointer: false });
    pointer('pointerdown', 0, 0);
    pointer('pointermove', 7, 0);
    pointer('pointerup', 7, 0);
    expect(told.filter((line) => line.startsWith('stamp'))).toEqual(['stamp 0,0', 'stamp 3,0', 'stamp 6,0']);
  });

  it('leaves the other buttons, a Space grab and a press off the map to the camera', () => {
    const grabbed = brush({ grabs: true });
    grabbed.pointer('pointerdown', 2, 3);
    const middle = brush();
    middle.pointer('pointerdown', 2, 3, { button: 1 });
    middle.pointer('pointerdown', -1, 3);
    const closed = brush({ paints: false });
    closed.pointer('pointerdown', 2, 3);
    expect([grabbed.told, middle.told, closed.told]).toEqual([[], [], []]);
  });

  it('picks with Alt where the tool takes something from the map, and paints where it takes nothing', () => {
    const picking = brush({ picks: true });
    picking.pointer('pointerdown', 2, 3, { altKey: true });
    picking.pointer('pointerup', 2, 3);
    expect(picking.told).toEqual(['pick 2,3']);
    const painting = brush();
    painting.pointer('pointerdown', 2, 3, { altKey: true });
    expect(painting.told).toEqual(['begin', 'stroking', 'stamp 2,3']);
  });

  it('ends a held stroke when the stage is left', () => {
    const { input, told, pointer } = brush();
    pointer('pointerdown', 2, 3);
    input.end();
    pointer('pointermove', 5, 3);
    expect(told).toEqual(['begin', 'stroking', 'stamp 2,3', 'end', 'idle']);
  });
});
