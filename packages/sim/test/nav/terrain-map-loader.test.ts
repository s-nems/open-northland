import { describe, expect, it } from 'vitest';
import { MoveGoal, Position } from '../../src/components/index.js';
import { cellAnchorNode, fx, halfCellMapFromCells, Simulation, scenario } from '../../src/index.js';
import type { CellTerrainMap } from '../../src/nav/terrain/index.js';
import { testContent } from '../fixtures/content.js';

/**
 * A map's cell grid drives the sim in place of the synthetic grass grid: the grid is upsampled at the
 * loader→sim seam, built into a terrain graph and navigated through the harness.
 */

const GRASS = 0; // fixture landscape typeId 0 - walkable
const WATER = 1; // fixture landscape typeId 1 - not walkable

/**
 * A 5×5 grass field with a water wall down column x=2 except a gap at the bottom row (y=4) - a route
 * exists only around the wall, so a pathing settler must detour.
 */
function walledField(): CellTerrainMap {
  const W = 5;
  const H = 5;
  const typeIds: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      typeIds.push(x === 2 && y !== 4 ? WATER : GRASS);
    }
  }
  return { width: W, height: H, typeIds };
}

describe('a loaded map drives the sim in place of the synthetic grass grid', () => {
  it('feeds the grid through scenario({ map }) into a real terrain graph', () => {
    const sim = scenario(testContent(), { seed: 7, map: halfCellMapFromCells(walledField()) }).run(0).sim;
    // The 5×5 cell grid was converted at the loader→sim seam into the 10×10 half-cell lattice.
    expect(sim.terrain?.nodeCount).toBe(100);
    expect(sim.terrain?.isWalkable(sim.terrain.nodeAt(4, 0))).toBe(false); // water cell x=2 → nodes x=4..5
    expect(sim.terrain?.isWalkable(sim.terrain.nodeAt(4, 8))).toBe(true); // gap at cell (2,4)
  });

  it('a settler navigates the loaded map (detours around the water wall)', () => {
    const sim = new Simulation({ seed: 7, content: testContent(), map: halfCellMapFromCells(walledField()) });
    // A lone mover at (0,0) given only a MoveGoal to (4,0): the navigation planner must issue a
    // PathRequest, A* must route around the water wall through the y=4 gap, MovementSystem walks it.
    const target = cellAnchorNode(4, 0);
    const goal = sim.terrain?.nodeAt(target.hx, target.hy) ?? 0;
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
    sim.world.add(e, MoveGoal, { cell: goal });
    let ticks = 0;
    while (sim.world.has(e, MoveGoal) && ticks < 500) {
      sim.step();
      ticks++;
    }
    expect(ticks).toBeLessThan(500); // it actually reached the goal, not timed out
  });
});
