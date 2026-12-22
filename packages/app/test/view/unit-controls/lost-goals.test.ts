import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createLostGoals } from '../../../src/view/unit-controls/lost-goals.js';

const MAP_CELLS = 16;
const NODE_WIDTH = 2 * MAP_CELLS;
const OWN_SEAT = 0;
const OTHER_SEAT = 1;
const node = (hx: number, hy: number): number => hy * NODE_WIDTH + hx;
const TREE = node(5, 7);
const STORE = node(20, 3);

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
