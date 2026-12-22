import { terrainWorldBounds } from '@open-northland/render';
import { minimapLayout } from '@open-northland/world-view/minimap/model';
import { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createGoalMarks } from '../../../src/hud/minimap/goal-marks.js';
import { createLostGoals } from '../../../src/view/unit-controls/lost-goals.js';

const MAP_CELLS = 16;
const NODE_WIDTH = 2 * MAP_CELLS;
const OWN_SEAT = 0;
const OTHER_SEAT = 1;
const node = (hx: number, hy: number): number => hy * NODE_WIDTH + hx;
const TREE = node(5, 7);
const STORE = node(20, 3);

const SCREEN_W = 1600;

const SCREEN_H = 900;

const UI_SCALE = 1;

const lostSettler = (id: number, goal: number | null, owner = OWN_SEAT): Ent => ({
  id,
  components: {
    Settler: { jobType: 1 },
    Owner: { player: owner },
    LostWay: { cutOff: false, since: 0, goal },
  },
});
const settledSettler = (id: number): Ent => ({
  id,
  components: { Settler: { jobType: 1 }, Owner: { player: OWN_SEAT } },
});

describe('createLostGoals - the refused goals of the selected lost settlers', () => {
  const world = snapshotOf([
    lostSettler(1, TREE),
    lostSettler(2, STORE),
    lostSettler(3, TREE),
    lostSettler(4, null),
    settledSettler(5),
    lostSettler(6, STORE, OTHER_SEAT),
  ]);

  it('marks each selected settler goal once, on its half-cell node', () => {
    const goals = createLostGoals(NODE_WIDTH);
    expect(goals(world, new Set([1, 2, 3, 4, 5]), OWN_SEAT)).toEqual([
      { node: TREE, hx: 5, hy: 7 },
      { node: STORE, hx: 20, hy: 3 },
    ]);
  });

  it("keeps another seat's goal to a whole-map view", () => {
    const goals = createLostGoals(NODE_WIDTH);
    expect(goals(world, new Set([6]), OWN_SEAT)).toEqual([]);
    expect(goals(world, new Set([6]), null)).toEqual([{ node: STORE, hx: 20, hy: 3 }]);
  });
});

describe('createGoalMarks - the minimap diamonds', () => {
  const fills = (g: Graphics): number => g.context.instructions.filter((i) => i.action === 'fill').length;
  const bounds = terrainWorldBounds(MAP_CELLS, MAP_CELLS);
  const layout = minimapLayout(bounds, SCREEN_H, UI_SCALE, 'm', SCREEN_W);
  const marks = () => {
    const graphics = new Graphics();
    const clear = vi.spyOn(graphics, 'clear');
    return { graphics, clear, goals: createGoalMarks(graphics) };
  };
  it('draws a new goal list once and leaves the same list, layout and scale alone', () => {
    const { graphics, clear, goals } = marks();
    const nodes = [{ hx: 5, hy: 7 }];
    goals.draw(layout, bounds, nodes, UI_SCALE);
    goals.draw(layout, bounds, nodes, UI_SCALE);
    expect(fills(graphics)).toBe(1);
    expect(clear).not.toHaveBeenCalled();
    goals.draw(layout, bounds, [...nodes], UI_SCALE);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(fills(graphics)).toBe(1);
  });
});
