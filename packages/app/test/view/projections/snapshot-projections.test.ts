import { DEFAULT_MINIMAP_FILTERS } from '@open-northland/client-shell/minimap/filters';
import { terrainWorldBounds, type Viewport } from '@open-northland/render';
import { FOG_MODE, FOG_STATE, fx, positionOfNode } from '@open-northland/sim';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import {
  settlerJobType,
  trainingOccupancyOf,
  trainingQueueOf,
} from '@open-northland/world/game/snapshot/index';
import { fixedViewerSeat, switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import {
  building,
  type Ent,
  idLookupVisits,
  settler,
  snapshotOf,
  visitCountingSnapshot,
} from '../../../../world/test/support/snapshot.js';
import { forEachMinimapDot, NO_PEOPLE } from '../../../../world-view/test/support/minimap-plot.js';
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
  const projectionsFor = () =>
    createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      {
        isLivestockTribe: () => false,
      },
    );
  const snap = snapshotOf([building(10, HOME_TYPE, 1, 1), settler(1, 0, 10)]);

  it('returns the identical reference for the same snapshot, a fresh one for the next', () => {
    const { hudModelFor, doorBadgesFor } = projectionsFor();
    expect(hudModelFor(snap)).toBe(hudModelFor(snap));
    expect(doorBadgesFor(snap)).toBe(doorBadgesFor(snap));

    const next = snapshotOf([building(10, HOME_TYPE, 1, 1)]); // a new tick's snapshot - a new instance
    expect(doorBadgesFor(next)).not.toBe(doorBadgesFor(snap));
  });

  it('keeps the badges while the screen scrolls within its position buckets, and re-reads them past', () => {
    const { doorBadgesFor } = projectionsFor();
    const screenAt = (x: number): Viewport => ({ minX: x, minY: 0, maxX: x + 800, maxY: 600 });
    const held = doorBadgesFor(snap, screenAt(0));
    expect(doorBadgesFor(snap, screenAt(1))).toBe(held);
    const far = doorBadgesFor(snap, screenAt(100_000));
    expect(far).not.toBe(held);
    expect(far).toEqual([]); // the home stands far off that screen
    expect(held.map((badge) => badge.id)).toEqual([10]);
  });

  it("hands a click the frame's badges of the snapshot, and the whole map's before any frame read it", () => {
    const { doorBadgesFor, drawnDoorBadgesFor } = projectionsFor();
    const screenAt = (x: number): Viewport => ({ minX: x, minY: 0, maxX: x + 800, maxY: 600 });
    const whole = drawnDoorBadgesFor(snap);
    expect(whole.map((badge) => badge.id)).toEqual([10]);
    const next = snapshotOf([building(10, HOME_TYPE, 1, 1), settler(1, 0, 10)]);
    const drawn = doorBadgesFor(next, screenAt(0));
    expect(drawnDoorBadgesFor(next)).toBe(drawn);
    expect(drawn).toEqual(whole);
  });

  it('re-reads the summary when a spectator switches seats under a held snapshot, zero for the whole map', () => {
    const viewer = switchableViewerSeat(1);
    const { hudModelFor } = createSnapshotProjections(
      viewer,
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      { isLivestockTribe: () => false },
    );
    const person = (id: number, player: number): Ent => ({
      id,
      components: { Settler: { jobType: 0 }, Person: {}, Owner: { player } },
    });
    const world = snapshotOf([person(1, 0), person(2, 1), person(3, 1)]);
    expect(hudModelFor(world)).toMatchObject({ player: 1, population: 2 });
    expect(hudModelFor(world)).toBe(hudModelFor(world));

    viewer.watch(0);
    expect(hudModelFor(world)).toMatchObject({ player: 0, population: 1 }); // same snapshot instance

    viewer.watch(null);
    expect(hudModelFor(world)).toEqual({
      tick: world.tick,
      player: null,
      population: 0,
      jobs: [],
      stocks: [],
    });
  });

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

  it('hands the renderer the same open-door set until a door moves', () => {
    const { openDoorsFor } = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => ({ footprint: { door: { dx: 0, dy: 2 } } }),
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      { isLivestockTribe: () => false },
    );
    const home = building(10, HOME_TYPE, 1, 2);
    const house: Ent = { ...home, components: { ...home.components, Owner: { player: 0 } } };
    // Tile (1, 2) anchors at node (2, 4); the door stands two rows in front of it.
    const atDoor: Ent = {
      id: 20,
      components: { Settler: { tribe: 1 }, Owner: { player: 0 }, Position: positionOfNode(2, 6) },
    };
    const screen: Viewport = { minX: 0, minY: 0, maxX: 800, maxY: 600 };

    const open = openDoorsFor(snapshotOf([house, atDoor], 1), screen);
    expect([...open]).toEqual([10]);
    expect(openDoorsFor(snapshotOf([house, atDoor], 2), screen)).toBe(open);
    expect([...openDoorsFor(snapshotOf([house], 3), screen)]).toEqual([]);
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

/**
 * The scale half of the same contract: a decoded map's entity count is dominated by scenery, so the
 * per-tick projections read the snapshot's indexes (`actorsOf` and the groups) instead of each re-walking
 * the map. Pinned by counting entities handed out, because a projection that quietly walks `entities`
 * again still returns the right answer. The heart projection also reaches for render's scene index, a
 * second walk with a memo of its own; the last case below bounds that one.
 */
describe('per-tick projections - one walk of the map between them', () => {
  const HOME_TYPE = 2;
  const SCENERY = 400;
  const PLAYER = 0;
  /** A resource node: the scenery a real map plants in the tens of thousands, read by no projection. */
  const tree = (id: number): Ent => ({
    id,
    components: { Resource: { goodType: 1 }, Position: { x: fx.fromInt(id), y: fx.fromInt(id) } },
  });
  /** A sprite cull box over the map's first tiles, where the fixtures' actors stand. */
  const SCREEN: Viewport = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  const owned = (e: Ent, x: number, y: number): Ent => ({
    id: e.id,
    components: {
      ...e.components,
      Owner: { player: PLAYER },
      Position: { x: fx.fromInt(x), y: fx.fromInt(y) },
    },
  });

  it('walks the entity list only to build the indexes, never inside a projection', () => {
    const entities: Ent[] = [owned(building(10, HOME_TYPE, 1, 1), 1, 1), owned(settler(11, 0, 10), 2, 2)];
    for (let i = 0; i < SCENERY; i++) entities.push(tree(100 + i));
    const { snapshot, visits } = visitCountingSnapshot(snapshotOf(entities));
    const project = (): void => {
      const { doorBadgesFor, settlerBubblesFor, lifeHeartsFor } = createSnapshotProjections(
        fixedViewerSeat(PLAYER),
        () => undefined,
        storedRoleOf,
        createFogGates(),
        MAP_SIZE,
        { isLivestockTribe: () => false },
      );
      doorBadgesFor(snapshot, SCREEN);
      settlerBubblesFor(snapshot, new Set(), SCREEN);
      lifeHeartsFor(snapshot, SCREEN);
      forEachMinimapDot(
        snapshot,
        {
          fog: null,
          bounds: terrainWorldBounds(8, 8),
          scale: 0.5,
          filters: DEFAULT_MINIMAP_FILTERS,
          isFighterJob: () => false,
          isHeroJob: () => false,
          people: NO_PEOPLE,
          viewer: PLAYER,
          stanceToward: () => 'neutral',
        },
        () => undefined,
      );
    };

    project(); // builds each index once; a mirror then maintains them per change
    const built = visits();
    project(); // fresh projection memos over the standing indexes
    // The minimap looks up its building and settler by id.
    expect(visits() - built).toBeLessThanOrEqual(idLookupVisits(2, entities.length));
  });

  it("builds render's scene index once for a heart-wearer mid store-exchange, however many ask", () => {
    // The one case the shared pass does not answer: a selected carrier inside a completed store is not
    // drawn, so it gets no heart - and only render's scene index knows that. Under the running renderer
    // that index already exists; a headless caller pays for it, but once per snapshot, not per projection.
    const store = owned(building(10, HOME_TYPE, 1, 1), 1, 1);
    const PEOPLE_TRIBE = 1;
    const hurt: Ent = {
      id: 11,
      components: {
        ...owned(settler(11, 0, 10), 2, 2).components,
        Settler: { jobType: 0, tribe: PEOPLE_TRIBE },
        Health: { hitpoints: 50, max: 100 },
        CurrentAtomic: { effect: { kind: 'pileup', store: store.id } },
      },
    };
    const entities: Ent[] = [store, hurt];
    for (let i = 0; i < SCENERY; i++) entities.push(tree(100 + i));
    const { snapshot, visits } = visitCountingSnapshot(snapshotOf(entities));
    const heartInputs = {
      isLivestockTribe: () => false,
      selection: { ids: () => new Set([hurt.id]), version: () => 0 },
    };

    const first = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      heartInputs,
    );
    expect(first.lifeHeartsFor(snapshot, SCREEN)).toHaveLength(0); // hidden indoors
    expect(visits()).toBe(entities.length * 2); // the position index, plus the scene index once

    const second = createSnapshotProjections(
      fixedViewerSeat(PLAYER),
      () => undefined,
      storedRoleOf,
      createFogGates(),
      MAP_SIZE,
      heartInputs,
    );
    second.lifeHeartsFor(snapshot, SCREEN);
    expect(visits()).toBe(entities.length * 2); // unchanged - both indexes key on the snapshot, not on us
  });
});

it('counts taken training seats from one index build and releases them next tick', () => {
  const entities = [
    { id: 1, components: { Settler: {}, TrainingOrder: { house: 10, seated: true } } },
    {
      id: 2,
      components: { Settler: {}, TrainingOrder: { house: 10, seated: true }, Indoors: { building: 10 } },
    },
    { id: 3, components: { Settler: {}, TrainingOrder: { house: 20, seated: true } } },
    { id: 4, components: { Settler: {}, TrainingOrder: { house: 10, seated: false } } },
    ...Array.from({ length: 400 }, (_, i) => ({ id: i + 30, components: { Settler: {} } })),
  ];
  const { snapshot, visits } = visitCountingSnapshot(snapshotOf(entities));
  expect(trainingOccupancyOf(snapshot, 10)).toBe(2);
  expect(trainingQueueOf(snapshot, 10)).toBe(1);
  const before = visits();
  expect(trainingOccupancyOf(snapshot, 20)).toBe(1);
  expect(trainingOccupancyOf(snapshot, 30)).toBe(0);
  expect(visits()).toBe(before);
  expect(trainingOccupancyOf(snapshotOf(entities.slice(1)), 10)).toBe(1);
});
