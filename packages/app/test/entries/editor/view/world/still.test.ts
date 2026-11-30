import { fx, positionOfNode } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { unitsAtRest } from '../../../../../src/entries/editor/view/world/still.js';

const NODE = { hx: 9, hy: 4 };
/** A walk's first stretch, in tiles: well short of the half-tile between two nodes of a row. */
const STEPS_PER_TILE = 8;
const STEPPED = fx.div(fx.fromInt(1), fx.fromInt(STEPS_PER_TILE));

it('stands a walker back on the node it steps off, with no walk, swing or turn left to draw', () => {
  const at = positionOfNode(NODE.hx, NODE.hy);
  const settler = { Settler: { jobType: 1 }, Owner: { player: 0 } };
  const standing = { id: 1, components: { ...settler, Position: at } };
  const walking = {
    id: 2,
    components: {
      ...settler,
      Position: { x: fx.add(at.x, STEPPED), y: at.y },
      PathFollow: { towardX: at.x, towardY: at.y },
      MoveGoal: { cell: 0 },
      WalkFacing: { direction: 0 },
      CurrentAtomic: { atomicId: 1 },
    },
  };
  const [still, rested] = unitsAtRest([standing, walking]);
  expect(still).toBe(standing);
  expect(rested).toEqual({ id: 2, components: { ...settler, Position: at } });
});
