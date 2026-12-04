import { components, SnapshotDeltaStream, SnapshotMirror, takeSnapshot, World } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type DrawItem, newDrawItem } from '../../../src/data/scene/draw-item.js';
import {
  assignStaticFields,
  copyStaticFields,
} from '../../../src/data/scene/snapshot-readers/static-readers.js';
import { buildingLandscapeOverlays } from '../../../src/data/sprites/layered.js';
import { lookBinding } from '../../support/fixtures.js';

function newDrawItemWith(ref: number, fields: Partial<DrawItem>): DrawItem {
  return { ...newDrawItem('building', ref, 0, 0, 0, undefined), ...fields };
}

describe('scripted house layers', () => {
  it('reads on/off slots, retains them in fog and drops layers during construction', () => {
    const item = newDrawItem('building', 1, 0, 0, 0, undefined);
    assignStaticFields(item, 'building', {
      Building: { buildingType: 42, look: 2, built: 65536 },
      HouseLandscapeOverlays: {
        slots: [
          [0, true],
          [1, false],
          [6, true],
        ],
      },
    });
    expect(item.landscapeOverlayMask).toBe(65);
    const ghost = newDrawItem('building', 1, 0, 0, 0, undefined);
    copyStaticFields(ghost, item);
    expect(ghost.landscapeOverlayMask).toBe(65);
    const overlays = [{ slot: 0, layer: 'flame', frames: [4], x: 0, y: 0, animated: false }];
    const binding = lookBinding(
      { 2: { stages: [{ bodies: [1], landscapeOverlays: overlays }] } },
      { default: 1 },
    );
    expect(buildingLandscapeOverlays(binding, item)).toBe(overlays);
    expect(buildingLandscapeOverlays(binding, { ...item, builtPct: 50 })).toEqual([]);
    expect(buildingLandscapeOverlays(binding, { ...item, landscapeOverlayMask: 0 })).toEqual([]);
  });

  it("draws only the slots its look lists at the building's stage", () => {
    const LIGHTHOUSE = 47;
    const LIGHTHOUSE_LOOK = 4;
    const TOP_STAGE = 2;
    const fire = [{ slot: 0, layer: 'fire', frames: [4], x: 0, y: 0, animated: true }];
    const binding = lookBinding(
      {
        [LIGHTHOUSE_LOOK]: {
          stages: [{ bodies: [1] }, { bodies: [2] }, { bodies: [3], landscapeOverlays: fire }],
        },
      },
      { default: 1 },
    );
    const lit = (level: number) =>
      newDrawItemWith(1, { typeId: LIGHTHOUSE, look: LIGHTHOUSE_LOOK, level, landscapeOverlayMask: 1 });
    expect(buildingLandscapeOverlays(binding, lit(TOP_STAGE))).toBe(fire);
    expect(buildingLandscapeOverlays(binding, lit(0))).toEqual([]);
  });

  it('reads the slots a sim write sends through a snapshot and the worker mirror', () => {
    const world = new World();
    const source = { world, tick: 0, events: { current: () => [] } };
    const stream = new SnapshotDeltaStream(source);
    const mirror = new SnapshotMirror();
    const house = world.create();
    world.add(house, components.HouseLandscapeOverlays, {
      slots: new Map([
        [3, true],
        [0, true],
        [5, false],
      ]),
    });
    const delta = stream.next();
    if (delta === null) throw new Error('delta expected');
    mirror.apply(delta);
    for (const snapshot of [takeSnapshot(world, 0, []), mirror.snapshot()]) {
      const read = snapshot.entities[0]?.components;
      if (read === undefined) throw new Error('house expected');
      const item = newDrawItem('building', 1, 0, 0, 0, undefined);
      assignStaticFields(item, 'building', read);
      expect(item.landscapeOverlayMask).toBe(0b1001);
    }
  });
});
