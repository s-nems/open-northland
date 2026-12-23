import { describe, expect, it } from 'vitest';
import { cellNode, elevationLiftPerUnit } from '../../../src/data/terrain/index.js';
import { buildSpriteScene, makeElevationField, projectTile, tileToScreen } from '../../../src/index.js';
import { entity, snapshotOf } from '../../support/fixtures.js';

/** Elevation lifts by elevation/16 half-row-steps, from observed map alignment. */
const LIFT = elevationLiftPerUnit();

describe('makeElevationField.liftAt', () => {
  // 3×2 grid, row-major: row0 = [0,10,20], row1 = [30,40,50].
  const field = makeElevationField([0, 10, 20, 30, 40, 50], 3, 2);

  it('bilinearly interpolates fractional positions (a walking settler between cell centres)', () => {
    // Along a row: halfway between col 0 (0) and col 1 (10) → 5.
    expect(field.liftAt(0.5, 0)).toBeCloseTo(5 * LIFT, 6);
    // Down a column: halfway between row0 col0 (0) and row1 col0 (30) → 15.
    expect(field.liftAt(0, 0.5)).toBeCloseTo(15 * LIFT, 6);
    // Centre of the 2×2 block {0,10,30,40} → mean 20.
    expect(field.liftAt(0.5, 0.5)).toBeCloseTo(20 * LIFT, 6);
  });
});

describe('projectTile - the ground anchor a tile coordinate is drawn at', () => {
  const field = makeElevationField([0, 10, 20, 30, 40, 50], 3, 2);

  it('drops the projected point onto the slope under it', () => {
    const flat = tileToScreen(1.5, 0.5);
    const lifted = projectTile(field, 1.5, 0.5);
    expect(lifted.x).toBe(flat.x);
    expect(lifted.y).toBe(flat.y - field.liftAt(1.5, 0.5));
    expect(field.liftAt(1.5, 0.5)).toBeGreaterThan(0);
  });
});

describe('makeElevationField.liftAtNode - parity-aware on cell rows', () => {
  // 4×4 grid, elevation(col,row) = col·10 + row - every cell distinct so a parity slip is visible.
  const W = 4;
  const H = 4;
  const elev: number[] = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) elev.push(c * 10 + r);
  const field = makeElevationField(elev, W, H);

  it("a cell-centre node lifts by its OWN cell's value on BOTH row parities (the mesh-vertex match)", () => {
    for (const [col, row] of [
      [2, 2],
      [1, 3], // odd row - the staggered hx = 2·col+1 must not blend into the east neighbour
      [2, 1],
    ] as const) {
      const [hx, hy] = cellNode(col, row);
      expect(field.liftAtNode(hx, hy)).toBeCloseTo((col * 10 + row) * LIFT, 6);
    }
  });

  it('a mid-edge node on a cell row blends the two straddling cells exactly (the mesh edge midpoint)', () => {
    // Between centres (1,3) and (2,3): centres at hx 3 and 5 → the node at hx 4, hy 6.
    expect(field.liftAtNode(4, 6)).toBeCloseTo(((13 + 23) / 2) * LIFT, 6);
  });
});

describe('elevation lift on sprites - draw up, but sort by PRE-LIFT row', () => {
  // Only the near cell is raised, so its bilinear lift is exactly 200×LIFT.
  const W = 3;
  const H = 10;
  const elev = new Array<number>(W * H).fill(0);
  elev[8 * W + 1] = 200; // cell (col 1, row 8)
  const field = makeElevationField(elev, W, H);

  const far = entity(1, 1, 2, { Settler: { tribe: 0 } }); // smaller row
  const near = entity(2, 1, 8, { Settler: { tribe: 0 } }); // larger row, on the hill

  it('draws the lifted-up near sprite above the far one yet still sorts it in front (depth = pre-lift row)', () => {
    const items = buildSpriteScene(snapshotOf([far, near]), { elevation: field });
    const nearItem = items.find((d) => d.ref === 2);
    const farItem = items.find((d) => d.ref === 1);
    if (nearItem === undefined || farItem === undefined) throw new Error('missing item');
    // Drawn screen y = anchor y − lift.
    const nearDrawY = nearItem.y - (nearItem.lift ?? 0);
    const farDrawY = farItem.y - (farItem.lift ?? 0);
    expect(nearDrawY).toBeLessThan(farDrawY);
    // The painter key is the pre-lift feet row, so the nearer sprite still sorts in front.
    expect(nearItem.depth).toBeGreaterThan(farItem.depth);
    expect(items.indexOf(nearItem)).toBeGreaterThan(items.indexOf(farItem));
    // The anchor y is the pre-lift projected feet; the lift lives only in `lift`.
    expect(nearItem.y).toBe(tileToScreen(1, 8).y);
  });
});
