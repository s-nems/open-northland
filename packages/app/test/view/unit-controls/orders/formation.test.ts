import { halfCellToScreen, tileToScreen } from '@open-northland/render';
import type { Tile } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import {
  assignFormation,
  type FormationUnit,
  formationTiles,
  pairFormation,
} from '../../../../src/view/unit-controls/orders/formation.js';

const NONE = (): boolean => false;

/**
 * Headless tests for the pure FORMATION math (a group move order → per-unit destination nodes). The
 * agent-verifiable half of group commands - the DOM/mouse controller that calls it is human-judged in
 * the browser. Slots are HALF-CELL nodes on the `2W×2H` lattice; the load-bearing properties are that
 * no two paths cross and the group translates rather than shuffles. The screen→node picking inverse
 * that produces the clicked {@link Tile} is tested in `picking.test.ts`.
 */

describe('formationTiles', () => {
  it('spaces military rows at 34×38px while keeping one unit exactly on the click', () => {
    const tiles = formationTiles({ col: 8, row: 8 }, 9, 30, 30, NONE, 2);
    expect(tiles[0]).toEqual({ col: 8, row: 8 });
    expect(new Set(tiles.map((tile) => tile.col))).toEqual(new Set([7, 8, 9]));
    expect(new Set(tiles.map((tile) => tile.row))).toEqual(new Set([6, 8, 10]));
  });

  it('spreads a group to distinct tiles nearest-first around the target (target cell first)', () => {
    const tiles = formationTiles({ col: 5, row: 5 }, 5, 20, 20, NONE);
    expect(tiles).toHaveLength(5);
    expect(tiles[0]).toEqual({ col: 5, row: 5 }); // ring 0 - the clicked cell
    // all distinct, and each within one Chebyshev ring of the target
    const keys = new Set(tiles.map((t) => `${t.col},${t.row}`));
    expect(keys.size).toBe(5);
    for (const t of tiles) expect(Math.max(Math.abs(t.col - 5), Math.abs(t.row - 5))).toBeLessThanOrEqual(1);
  });

  it('skips blocked cells (occupied ground) and keeps searching outward', () => {
    // Block the whole target cell + its 8 neighbours: the first eligible tiles must be on ring 2.
    const blocked = (c: number, r: number): boolean => Math.max(Math.abs(c - 5), Math.abs(r - 5)) <= 1;
    const tiles = formationTiles({ col: 5, row: 5 }, 3, 20, 20, blocked);
    expect(tiles).toHaveLength(3);
    for (const t of tiles) expect(Math.max(Math.abs(t.col - 5), Math.abs(t.row - 5))).toBe(2);
  });
});

describe('pairFormation', () => {
  it('keeps the first free slot in input order when several units prefer the same middle slot', () => {
    const target = { col: 20, row: 20 };
    const left = { col: 19, row: 20 };
    const right = { col: 21, row: 20 };
    const units = [3, 2, 1].map((ref) => ({ ref, ...halfCellToScreen(target.col, target.row) }));
    expect(pairFormation(units, target, [left, target, right])).toEqual([
      { ref: 3, tile: target },
      { ref: 2, tile: left },
      { ref: 1, tile: right },
    ]);
  });
});

describe('assignFormation', () => {
  it.each([
    { col: 220, row: 160 },
    { col: 50, row: 50 },
  ])(
    'translates all 1000 members without folding or shuffling their neighbourhoods towards $col,$row',
    (target) => {
      const origin = { col: 100, row: 100 };
      const slots = formationTiles(origin, 1000, 400, 300, NONE);
      const units = slots.map((slot, i) => ({ ref: i + 1, ...halfCellToScreen(slot.col, slot.row) }));
      const expected = slots.map((slot, i) => ({
        ref: i + 1,
        tile: {
          col: slot.col + target.col - origin.col,
          row: slot.row + target.row - origin.row,
        },
      }));
      expect(assignFormation(units, target, 400, 300, NONE)).toEqual(expected);
      expect(assignFormation([...units].reverse(), target, 400, 300, NONE).reverse()).toEqual(expected);
    },
  );

  it('gives every unit a distinct slot (no two units ordered onto the same tile)', () => {
    const units: FormationUnit[] = Array.from({ length: 8 }, (_, i) => ({
      ref: i + 1,
      x: i * 40,
      y: 0,
    }));
    const orders = assignFormation(units, { col: 6, row: 6 }, 20, 20, NONE);
    expect(orders).toHaveLength(8);
    const tiles = new Set(orders.map((o) => `${o.tile.col},${o.tile.row}`));
    expect(tiles.size).toBe(8); // all distinct
    const refs = new Set(orders.map((o) => o.ref));
    expect(refs.size).toBe(8); // every unit ordered once
  });

  it('achieves the brute-force minimum total squared travel (optimality cross-check)', () => {
    // The axis-aligned fixtures above have few competitive pairings, so a subtly broken assignment
    // core (a bad dual update or path unwind) could still pass them. Scattered, asymmetric layouts
    // cross-check the returned pairing against every permutation of the same slot set.
    const at = (ref: number, col: number, row: number): FormationUnit => ({
      ref,
      ...tileToScreen(col, row),
    });
    const layouts: FormationUnit[][] = [
      [at(1, 2, 7), at(2, 5, 3), at(3, 3, 4), at(4, 8, 6)],
      [at(1, 1, 1), at(2, 2, 9), at(3, 9, 2), at(4, 7, 7), at(5, 4, 5)],
    ];
    const target = { col: 6, row: 5 };
    const cost = (u: FormationUnit, s: Tile): number => {
      // Slots are node coords - project them exactly as the assigner does.
      const p = halfCellToScreen(s.col, s.row);
      return (u.x - p.x) ** 2 + (u.y - p.y) ** 2;
    };
    const permutations = <T>(items: readonly T[]): T[][] =>
      items.length <= 1
        ? [[...items]]
        : items.flatMap((item, i) =>
            permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
          );
    for (const units of layouts) {
      const orders = assignFormation(units, target, 20, 20, NONE);
      expect(orders).toHaveLength(units.length);
      const byRef = new Map(units.map((u) => [u.ref, u] as const));
      const total = orders.reduce((sum, o) => sum + cost(byRef.get(o.ref) as FormationUnit, o.tile), 0);
      const slots = formationTiles(target, units.length, 20, 20, NONE);
      let best = Number.POSITIVE_INFINITY;
      for (const perm of permutations(slots)) {
        const sum = perm.reduce((s, slot, i) => s + cost(units[i] as FormationUnit, slot), 0);
        if (sum < best) best = sum;
      }
      expect(total).toBe(best);
    }
  });
});
