import { fx, nodeOfPosition, positionOfNode } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import type { BuildingDoorInfo } from '../../../src/view/projections/index.js';
import { computeConstructionSigns } from '../../../src/view/projections/index.js';
import { buildingInfoOf } from '../../support/building-info.js';

/**
 * computeConstructionSigns - one player-coloured construction stand per building carrying
 * `UnderConstruction` (a fresh build or a running upgrade), planted at the type's `GfxFlagPoint` sign
 * post when the content has one, else at the DOOR node itself (the stand marks the site entrance).
 */

/** A building site at tile `(x, y)`: a Building + Position + UnderConstruction, optionally owned. */
function site(id: number, typeId: number, x: number, y: number, player?: number): Ent {
  return {
    id,
    components: {
      Building: { buildingType: typeId },
      Position: { x: fx.fromInt(x), y: fx.fromInt(y) },
      UnderConstruction: { labor: 0 },
      ...(player !== undefined ? { Owner: { player } } : {}),
    },
  };
}

describe('computeConstructionSigns', () => {
  it('plants one sign per under-construction building at its door node, carrying the owner slot', () => {
    const types = new Map<number, BuildingDoorInfo>([[7, { footprint: { door: { dx: 0, dy: 2 } } }]]);
    const snap = snapshotOf([site(1, 7, 4, 4, 3)]);

    const signs = computeConstructionSigns(snap, buildingInfoOf(types));

    expect(signs).toHaveLength(1);
    const anchor = nodeOfPosition(fx.fromInt(4), fx.fromInt(4));
    const door = positionOfNode(anchor.hx + 0, anchor.hy + 2);
    expect(signs[0]).toEqual({ id: 1, x: door.x, y: door.y, player: 3 });
  });
});
