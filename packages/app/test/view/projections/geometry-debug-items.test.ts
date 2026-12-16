import { fx, nodeOfPosition } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { building, type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import {
  buildingSetFingerprint,
  computeGeometryDebugItems,
  createGeometryDebugOverlay,
  type GeometryBuildingInfo,
  type GeometryBuildingInfoOf,
} from '../../../src/view/projections/index.js';

/**
 * The `?debug=geometry` projection - pure snapshot → overlay items, and the building-set fingerprint
 * that gates its rebuild. The icon anchor must match the door-badge path (both go through
 * `workerIconNode`), including the doorless fallback the old inline copy dropped.
 */

const TYPES = new Map<number, GeometryBuildingInfo>([
  [
    7,
    {
      id: 'work_well_00',
      footprint: {
        blocked: [{ dx: 0, dy: 0 }],
        familyBody: [{ dx: 0, dy: 0 }],
        reserved: [{ dx: 1, dy: 1 }],
        door: { dx: 0, dy: 2 },
        workArea: [],
      },
    },
  ],
]);
const geometryOf: GeometryBuildingInfoOf = (typeId) => (typeId === undefined ? undefined : TYPES.get(typeId));

describe('computeGeometryDebugItems', () => {
  it('projects footprint cells, the door, and the workerIconNode-derived icon anchor', () => {
    const items = computeGeometryDebugItems(snapshotOf([building(1, 7, 4, 4)]), geometryOf);
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item?.anchor).toEqual(nodeOfPosition(fx.fromInt(4), fx.fromInt(4)));
    expect(item?.blocked).toEqual([{ dx: 0, dy: 0 }]);
    expect(item?.reserved).toEqual([{ dx: 1, dy: 1 }]);
    expect(item?.door).toEqual({ dx: 0, dy: 2 });
    // Default worker-icon offset: one node right of the door node (8,10), as an ABSOLUTE node -
    // the overlay draws it verbatim (the door-badge path's own composition).
    expect(item?.iconAnchor).toEqual({ hx: 9, hy: 10 });
    expect(item?.label).toBe('work_well_00');
  });

  it('marks the icon anchor beside the ANCHOR for a doorless/unknown type (matching the badge fallback)', () => {
    const items = computeGeometryDebugItems(snapshotOf([building(1, 99, 4, 4)]), geometryOf);
    const item = items[0];
    expect(item?.door).toBeUndefined();
    expect(item?.iconAnchor).toEqual({ hx: 9, hy: 8 }); // anchor (8,8) + the default offset - the badge draws here
    expect(item?.label).toBe('#99');
  });

  it("reads the geometry of the building's own house", () => {
    /** A look of type 7 the content would hold for another nation's house. */
    const SARACEN_LOOK = 12;
    const looks: (number | undefined)[] = [];
    const saracenHouse: Ent = {
      id: 1,
      components: {
        Building: { buildingType: 7, look: SARACEN_LOOK },
        Position: { x: fx.fromInt(4), y: fx.fromInt(4) },
      },
    };
    computeGeometryDebugItems(snapshotOf([saracenHouse]), (typeId, house) => {
      looks.push(house?.look);
      return geometryOf(typeId, house);
    });
    expect(looks).toEqual([SARACEN_LOOK]);
  });

  it('skips non-building entities', () => {
    const settler: Ent = { id: 3, components: { Settler: { jobType: 1 } } };
    expect(computeGeometryDebugItems(snapshotOf([settler]), geometryOf)).toEqual([]);
  });
});

describe('buildingSetFingerprint', () => {
  it('moves when a building is added, upgraded IN PLACE, or moved - and not otherwise', () => {
    const base = snapshotOf([building(1, 7, 4, 4)]);
    const fp = buildingSetFingerprint(base);
    expect(buildingSetFingerprint(snapshotOf([building(1, 7, 4, 4)]))).toBe(fp); // same set
    // In-place level-up (same entity, new type) - the case placementBlockerVersion misses.
    expect(buildingSetFingerprint(snapshotOf([building(1, 8, 4, 4)]))).not.toBe(fp);
    expect(buildingSetFingerprint(snapshotOf([building(1, 7, 4, 4), building(2, 7, 9, 9)]))).not.toBe(fp);
    expect(buildingSetFingerprint(snapshotOf([building(1, 7, 5, 4)]))).not.toBe(fp); // moved
  });

  it('ignores non-building churn (a felled tree must not force an overlay rebuild)', () => {
    const buildingOnly = snapshotOf([building(1, 7, 4, 4)]);
    const withResource = snapshotOf([
      building(1, 7, 4, 4),
      { id: 9, components: { Resource: { goodType: 2, remaining: 4 } } },
    ]);
    expect(buildingSetFingerprint(withResource)).toBe(buildingSetFingerprint(buildingOnly));
  });
});

describe('createGeometryDebugOverlay', () => {
  it('can be enabled live and clears the renderer when disabled', () => {
    const pushed: unknown[][] = [];
    const overlay = createGeometryDebugOverlay({
      enabled: false,
      geometryOf,
      setItems: (items) => pushed.push(items),
    });
    const snapshot = snapshotOf([building(1, 7, 4, 4)]);

    overlay.update(snapshot);
    expect(pushed).toEqual([]);
    overlay.setEnabled(true);
    overlay.update(snapshot);
    expect(pushed.at(-1)).toHaveLength(1);
    overlay.setEnabled(false);
    expect(pushed.at(-1)).toEqual([]);
  });
});
