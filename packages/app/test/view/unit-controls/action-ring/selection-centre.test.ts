import { JOB_COLLECTOR, JOB_SCOUT } from '@open-northland/content/catalog/jobs';
import { fx } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { selectionCentre } from '../../../../src/view/unit-controls/action-ring/selection-centre.js';

const TRIBE = 1;

const standing = (id: number, x: number, y: number, jobType = JOB_COLLECTOR): Ent => ({
  id,
  components: {
    Settler: { tribe: TRIBE, jobType },
    Position: { x: fx.fromInt(x), y: fx.fromInt(y) },
  },
});

const world = snapshotOf([standing(1, 2, 2), standing(2, 6, 2), standing(3, 20, 20, JOB_SCOUT)]);

describe('selectionCentre', () => {
  it('averages the selected settlers', () => {
    const two = selectionCentre(world, new Set([1, 2]));
    const one = selectionCentre(world, new Set([1]));
    if (two === null || one === null) throw new Error('expected a centre for a live selection');

    expect(two.ids).toEqual([1, 2]);
    // Two settlers on the same row: the centroid sits between them, on that row.
    expect(two.y).toBe(one.y);
    expect(two.x).toBeGreaterThan(one.x);
  });

  it('places a rider aboard its cart at the cart, so the ring opens for it', () => {
    const riding = snapshotOf([
      { id: 1, components: { Vehicle: {}, Position: { x: fx.fromInt(6), y: fx.fromInt(2) } } },
      { id: 2, components: { Settler: { tribe: TRIBE, jobType: JOB_COLLECTOR }, Rider: { vehicle: 1 } } },
    ]);
    expect(selectionCentre(riding, new Set([2]))).toEqual({
      ...selectionCentre(world, new Set([2])),
      ids: [2],
    });
  });
});
