import { describe, expect, it } from 'vitest';
import type { Viewport } from '../../../src/data/projection/index.js';
import { packedQuadsReach } from '../../../src/gpu/world-batch/quad-reach.js';

const VIEW: Viewport = { minX: 100, minY: 100, maxX: 200, maxY: 200 };
/** Floats a test vertex holds: its position and one more, so a stride mistake reads the wrong float. */
const VERTEX_FLOATS = 3;
const QUAD_FLOATS = 4 * VERTEX_FLOATS;
const FILLER = 150;

type Corner = readonly [number, number];
/** An axis-aligned quad's corners. */
function box(minX: number, minY: number, maxX: number, maxY: number): Corner[] {
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

/** Quads packed back to back, a filler float after each position that lies inside the view. */
function pack(...quads: Corner[][]): Float32Array {
  return new Float32Array(quads.flatMap((quad) => quad.flatMap(([x, y]) => [x, y, FILLER])));
}

const reaches = (...quads: Corner[][]): boolean =>
  packedQuadsReach(pack(...quads), VERTEX_FLOATS, quads.length * QUAD_FLOATS, VIEW, 0);

describe('packedQuadsReach', () => {
  it('finds a quad overlapping the view over any edge, and none among quads past one', () => {
    expect(
      reaches(box(0, 0, 99, 300), box(201, 0, 300, 300), box(0, 0, 300, 99), box(0, 201, 300, 300)),
    ).toBe(false);
    expect(reaches(box(0, 120, 100, 130))).toBe(true);
    expect(reaches(box(200, 120, 300, 130))).toBe(true);
    expect(reaches(box(120, 0, 130, 100))).toBe(true);
    expect(reaches(box(120, 200, 130, 300))).toBe(true);
  });

  it('counts a quad that covers the view with every corner outside it', () => {
    expect(reaches(box(0, 0, 300, 300))).toBe(true);
    // A sheared quad's corners straddle the view across and down.
    expect(
      reaches([
        [50, 250],
        [150, 250],
        [250, 50],
        [150, 50],
      ]),
    ).toBe(true);
  });
});
