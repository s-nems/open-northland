import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { drawGrid } from '../../../../src/entries/editor/layers/grid.js';

/** A Graphics that keeps the line segments it was given, as sorted point pairs. */
function recordingGraphics(): { graphics: Graphics; segments: string[] } {
  const segments: string[] = [];
  let at: readonly [number, number] = [0, 0];
  const point = ([x, y]: readonly [number, number]): string => `${x},${y}`;
  const graphics = {
    clear: () => graphics,
    moveTo: (x: number, y: number) => {
      at = [x, y];
      return graphics;
    },
    lineTo: (x: number, y: number) => {
      segments.push([point(at), point([x, y])].sort().join(' '));
      at = [x, y];
      return graphics;
    },
    stroke: () => graphics,
  };
  return { graphics: graphics as unknown as Graphics, segments };
}

const LIFT = 7;
/** Ten cells a side, lifted everywhere but on the border ring, which the ground mesh keeps flat. */
const LIFTED = { width: 10, height: 10, liftAt: () => LIFT };

describe('drawGrid', () => {
  it('outlines every node of the range once, each a diamond a node step wide and two rows tall, lifted with the ground', () => {
    const { graphics, segments } = recordingGraphics();
    drawGrid(graphics, { x0: 3, x1: 4, y0: 3, y1: 4 }, LIFTED, false);
    // A node (hx, hy) stands at (34 hx + 17 (hy & 1), 19 hy); its corners half a node step and a row away.
    const expected = new Set<string>();
    for (const hy of [3, 4]) {
      for (const hx of [3, 4]) {
        const x = 34 * hx + 17 * (hy & 1);
        const y = 19 * hy - LIFT;
        const corners = [`${x},${y - 19}`, `${x + 17},${y}`, `${x},${y + 19}`, `${x - 17},${y}`];
        corners.forEach((corner, index) => {
          const next = corners[(index + 1) % corners.length] ?? corner;
          expected.add([corner, next].sort().join(' '));
        });
      }
    }
    expect(new Set(segments)).toEqual(expected);
    expect(segments).toHaveLength(expected.size);
  });

  it('keeps the border ring flat, as the ground mesh does', () => {
    const { graphics, segments } = recordingGraphics();
    drawGrid(graphics, { x0: 3, x1: 3, y0: 0, y1: 0 }, LIFTED, false);
    // Node (3, 0) on the top row: its top, left and right corners lie on the border ring.
    expect(segments).toContain(['85,0', '102,-19'].sort().join(' '));
    expect(segments).toContain(['102,-19', '119,0'].sort().join(' '));
  });
});
