import type { Viewport } from '@open-northland/render';
import { FOG_MODE, FOG_STATE } from '@open-northland/sim';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import { settlerJobType } from '@open-northland/world/game/snapshot/index';
import { fixedViewerSeat, switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { building, type Ent, settler, snapshotOf } from '../../../../world/test/support/snapshot.js';
import type { StaffRoleOf } from '../../../src/view/projections/door-badges.js';
import { createFogGates, createSnapshotProjections } from '../../../src/view/projections/index.js';

/** Each staff member's role by the job he stores, which the fixtures' settlers are played as. */
const storedRoleOf: StaffRoleOf = (member) => {
  const job = settlerJobType(member);
  return job === undefined ? undefined : workerRoleOf(job);
};

/** A map wide enough for every fixture building, in cells. */
const MAP_SIZE = { width: 64, height: 64 } as const;

/**
 * The identity memo behind the frame loop's per-tick projections: an O(entities) read must run once per
 * SNAPSHOT, not once per RAF frame (the loop calls these every frame while the fixed timestep may not
 * have stepped). Pinned here because nothing else fails when the memo silently stops hitting - the cost
 * is invisible to every other test.
 */
describe('createSnapshotProjections - memoized by snapshot identity', () => {
  const HOME_TYPE = 2;
  const PLAYER = 0;

  it('re-filters the fog-gated overlays when a spectator switches seats under a held snapshot', () => {
    const viewer = switchableViewerSeat(0);
    const gates = createFogGates();
    const selected = new Set<number>([1]);
    const { doorBadgesFor, lifeHeartsFor } = createSnapshotProjections(
      viewer,
      () => undefined,
      storedRoleOf,
      gates,
      MAP_SIZE,
      { isLivestockTribe: () => false, selection: { ids: () => selected, version: () => 0 } },
    );
    const home = building(10, HOME_TYPE, 1, 1);
    const worker = settler(1, 0, 10);
    const world = snapshotOf([
      { ...home, components: { ...home.components, Owner: { player: 0 } } },
      {
        ...worker,
        components: {
          ...worker.components,
          Owner: { player: 0 },
          Position: { x: 0, y: 0 },
          Settler: { tribe: 1, jobType: 0 },
        },
      },
    ]);
    expect(doorBadgesFor(world)).toHaveLength(1);
    expect(lifeHeartsFor(world)).toHaveLength(1);

    // The new seat sees nothing: same snapshot, a fog that hides every cell.
    viewer.watch(1);
    gates.setFrame({
      player: 1,
      mode: FOG_MODE.CLASSIC_FOG_OF_WAR,
      cellsWide: 8,
      cellsHigh: 8,
      generation: 1,
      stateAt: () => FOG_STATE.UNEXPLORED,
    });
    expect(doorBadgesFor(world)).toHaveLength(0);
    expect(lifeHeartsFor(world)).toHaveLength(0);
  });

  it("lights each road side's own doors, and none under the viewer's fog, for one held snapshot", () => {
    const gates = createFogGates();
    const entered = { footprint: { door: { dx: 0, dy: 2 } }, entered: true };
    const { roadEntrancesFor } = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => entered,
      storedRoleOf,
      gates,
      MAP_SIZE,
      { isLivestockTribe: () => false },
    );
    const ownedBy = (player: number, id: number, x: number): Ent => {
      const home = building(id, HOME_TYPE, x, 2);
      return { ...home, components: { ...home.components, Owner: { player } } };
    };
    const world = snapshotOf([ownedBy(0, 10, 1), ownedBy(1, 11, 3)]);
    const screen: Viewport = { minX: 0, minY: 0, maxX: 800, maxY: 600 };

    // Tile (x, 2) anchors at node (2x, 4); the door stands two rows in front of it.
    expect(roadEntrancesFor(world, 0, screen)).toEqual([{ col: 2, row: 6 }]);
    expect(roadEntrancesFor(world, 1, screen)).toEqual([{ col: 6, row: 6 }]);
    gates.setFrame({
      player: 0,
      mode: FOG_MODE.CLASSIC_FOG_OF_WAR,
      cellsWide: 8,
      cellsHigh: 8,
      generation: 1,
      stateAt: () => FOG_STATE.UNEXPLORED,
    });
    expect(roadEntrancesFor(world, 0, screen)).toEqual([]);
  });

  it('re-reads the bubbles when the noted settlers change under a held snapshot (a paused dismissal)', () => {
    const { settlerBubblesFor } = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      { isLivestockTribe: () => false },
    );
    const snapshot = snapshotOf([
      { id: 1, components: { Settler: { tribe: 1 }, Owner: { player: 0 }, Position: { x: 0, y: 0 } } },
    ]);
    const noted: ReadonlySet<number> = new Set([1]);
    expect(settlerBubblesFor(snapshot, noted)).toBe(settlerBubblesFor(snapshot, noted));
    expect(settlerBubblesFor(snapshot, noted)).toHaveLength(1);
    expect(settlerBubblesFor(snapshot, new Set())).toHaveLength(0);
  });

  it('re-reads the hearts when the selection moves under a held snapshot (a paused pick)', () => {
    const selected = new Set<number>();
    let version = 0;
    const { lifeHeartsFor } = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      {
        isLivestockTribe: () => false,
        selection: { ids: () => selected, version: () => version },
      },
    );
    const unhurt = snapshotOf([
      { id: 1, components: { Settler: { tribe: 1 }, Owner: { player: 0 }, Position: { x: 0, y: 0 } } },
    ]);
    expect(lifeHeartsFor(unhurt)).toBe(lifeHeartsFor(unhurt)); // still memoized within one version
    expect(lifeHeartsFor(unhurt)).toHaveLength(0);

    selected.add(1);
    version++;
    expect(lifeHeartsFor(unhurt)).toHaveLength(1); // same snapshot instance - the version is the key
  });
});
