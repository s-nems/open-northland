import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { HEX_WASH } from '../../../../src/entries/editor/layers/catalogue.js';
import { turnedBox, washTexels, writeTurnedUv } from '../../../../src/entries/editor/layers/walk.js';

const RGBA = 4;
const ALPHA = 3;
const BYTE = 0xff;
/** How far towards each corner of its diamond a sampled point lies. */
const NEAR_CORNER = 0.9;
/** A node's diamond reaches half a node step across and a row step up and down. */
const HALF_ACROSS = 17;
const HALF_DOWN = 19;

/** A 12 x 12 lattice whose states run through walking and building, walking only and no way through. */
function stripes(): NodeFactsAnswer {
  const width = 12;
  const facts = Uint8Array.from({ length: width * width }, (_, node) => {
    const state = (node % width) + Math.floor(node / width);
    return [NODE_FACT.walk | NODE_FACT.build, NODE_FACT.walk, NODE_FACT.blocked][state % 3] ?? 0;
  });
  return {
    width,
    height: width,
    facts,
    taken: new Uint32Array(),
    takerEntities: new Int32Array(),
    takerLandscapes: new Int32Array(),
    ground: new Uint8Array(),
  };
}

describe('the walking and building wash', () => {
  it("samples every hex's own state across its diamond, as the ground's lattice maps the texture", () => {
    const hexes = stripes();
    const range = { x0: 2, x1: 9, y0: 2, y1: 9 };
    const box = turnedBox(range);
    const texels = washTexels(range, box, hexes);
    // The lattice's uvs are affine in the unlifted plane: fit them from three cell centre nodes.
    const fit = [
      [0, 0],
      [2, 0],
      [1, 2],
    ].map(([hx = 0, hy = 0]) => {
      const uv = new Float32Array(2);
      writeTurnedUv(hx, hy, box, uv, 0);
      return { x: halfCellToScreenX(hx, hy), y: halfCellToScreenY(hy), u: uv[0] ?? 0, v: uv[1] ?? 0 };
    });
    const [p, q, r] = fit as [(typeof fit)[0], (typeof fit)[0], (typeof fit)[0]];
    const det = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y);
    const at = (x: number, y: number, of: 'u' | 'v'): number => {
      const s = ((x - p.x) * (r.y - p.y) - (r.x - p.x) * (y - p.y)) / det;
      const t = ((q.x - p.x) * (y - p.y) - (x - p.x) * (q.y - p.y)) / det;
      return p[of] + s * (q[of] - p[of]) + t * (r[of] - p[of]);
    };
    const alphaAt = (x: number, y: number): number => {
      const column = Math.floor(at(x, y, 'u') * box.width);
      const row = Math.floor(at(x, y, 'v') * box.height);
      return texels[(row * box.width + column) * RGBA + ALPHA] ?? 0;
    };
    for (let hy = range.y0; hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const state = (hx + hy) % 3;
        const wash = [HEX_WASH.build, HEX_WASH.walk, HEX_WASH.blocked][state];
        const alpha = Math.round((wash?.alpha ?? 0) * BYTE);
        const x = halfCellToScreenX(hx, hy);
        const y = halfCellToScreenY(hy);
        for (const [dx, dy] of [
          [0, 0],
          [0, -HALF_DOWN],
          [HALF_ACROSS, 0],
          [0, HALF_DOWN],
          [-HALF_ACROSS, 0],
        ] as const) {
          expect(alphaAt(x + dx * NEAR_CORNER, y + dy * NEAR_CORNER)).toBe(alpha);
        }
      }
    }
  });
});
