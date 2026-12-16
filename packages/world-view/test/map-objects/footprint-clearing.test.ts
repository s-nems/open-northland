import type { FootprintCell } from '@open-northland/data';
import { type Entity, positionOfNode, type SimEvent, type WorldSnapshot } from '@open-northland/sim';
import type { HouseLooks } from '@open-northland/world/game/snapshot/house';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../world/test/support/snapshot.js';
import { bindFootprintClearing } from '../../src/map-objects/footprint-clearing.js';
import { SightDeferral } from '../../src/map-objects/sight-deferral.js';
import { testSight } from '../support/sight.js';

/** The static-layer half of a building's landscape clearing: which placed sprites leave the layer when
 *  a building stands on their node. Sprites are opaque handles, so the fixtures name themselves. */

const HOUSE = 2;
const HALL = 3;
const VIKING = 1;
const SARACEN = 4;
/** A type with no footprint. */
const UNKNOWN_TYPE = 99;
/** A body standing on `cells`. */
const body = (cells: readonly FootprintCell[]) => ({
  blocked: [...cells],
  familyBody: [...cells],
  reserved: [...cells],
  workArea: [],
});
const record = (tribeId: number) => ({ tribeId, editName: `house ${tribeId}` });
/** A viking house blocks its anchor node and the nodes in front of and behind it, a saracen's only its
 *  anchor; a hall its anchor and the node beside it. A look is its row here. */
const LOOKS: HouseLooks = [
  {
    set: 'viking',
    typeId: HOUSE,
    record: record(VIKING),
    footprint: body([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ]),
  },
  { set: 'saracen', typeId: HOUSE, record: record(SARACEN), footprint: body([{ dx: 0, dy: 0 }]) },
  {
    set: 'viking',
    typeId: HALL,
    record: record(VIKING),
    footprint: body([
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]),
  },
  // A type the graphics table omits stands on no footprint.
  { set: 'viking', typeId: UNKNOWN_TYPE, record: record(VIKING) },
];
const lookOf = (typeId: number, tribe: number): number =>
  LOOKS.findIndex((look) => look.typeId === typeId && look.record.tribeId === tribe);

/** The map's width in half-cell nodes, the stride of a road node id. */
const NODE_WIDTH = 64;

/** `[hx, hy, typeIndex]` placements around a house anchored on the odd row 11, where its odd-`dy`
 *  cells stamp one node to +x; the type index is irrelevant to the clearing. */
const PLACEMENTS = [
  [10, 11, 0], // ordinal 0: on the house anchor
  [11, 12, 0], // ordinal 1: the shifted cell in front of it
  [11, 10, 0], // ordinal 2: the shifted cell behind it
  [10, 10, 0], // ordinal 3: the unshifted cell behind it, which the house does not cover
  [20, 20, 0], // ordinal 4: elsewhere
  [20, 20, 1], // ordinal 5: a second sprite on the same node
].flat();
const SPRITES = new Map([
  [0, 'anchor-grass'],
  [1, 'front-grass'],
  [2, 'back-bush'],
  [3, 'unshifted-fern'],
  [4, 'far-grass'],
  [5, 'far-mushroom'],
]);

/** A road shard carrier holding the given half-cell nodes. */
function roadShard(id: number, nodes: readonly (readonly [number, number])[]): Ent {
  return {
    id,
    components: {
      RoadShard: { block: 0, nodes: nodes.map(([hx, hy]) => hy * NODE_WIDTH + hx), revision: 1 },
    },
  };
}

/** A building entity anchored at half-cell node `(hx, hy)`. */
function buildingAt(id: number, typeId: number, hx: number, hy: number, tribe = VIKING): Ent {
  const look = lookOf(typeId, tribe);
  return { id, components: { Building: { buildingType: typeId, look }, Position: positionOfNode(hx, hy) } };
}

function bind(
  entities: readonly Ent[],
  seesNode: (hx: number, hy: number) => boolean = () => true,
  mapRoads: readonly number[] = [],
) {
  const removed: string[] = [];
  let snapshot = snapshotOf(entities);
  const view = testSight(seesNode);
  const sight = new SightDeferral(view);
  const onEvents = bindFootprintClearing(
    { removeMapObject: (sprite: string) => removed.push(sprite) },
    PLACEMENTS,
    SPRITES,
    mapRoads,
    { buildingLooks: LOOKS },
    () => snapshot,
    NODE_WIDTH,
    sight,
  );
  const look = (): void => {
    view.look();
    sight.flush();
  };
  return { removed, onEvents, look, setSnapshot: (next: WorldSnapshot) => (snapshot = next) };
}

const placed = (entity: number, hx: number, hy: number): SimEvent => ({
  kind: 'buildingPlaced',
  entity: entity as Entity,
  at: { hx, hy },
});
const upgraded = (entity: number): SimEvent => ({
  kind: 'buildingUpgraded',
  entity: entity as Entity,
  level: 1,
});

describe('footprint clearing of static landscape sprites', () => {
  it('clears the walk-block cells of every building standing when bound, with the odd-row shift', () => {
    const { removed } = bind([buildingAt(1, HOUSE, 10, 11)]);
    expect(removed.sort()).toEqual(['anchor-grass', 'back-bush', 'front-grass']);
  });

  it("clears only the walk-block cells of the building's own tribe", () => {
    const { removed } = bind([buildingAt(1, HOUSE, 10, 11, SARACEN)]);
    expect(removed).toEqual(['anchor-grass']);
  });

  it('clears under a building as its placement event arrives, and every sprite on a covered node', () => {
    const { removed, onEvents, setSnapshot } = bind([]);
    expect(removed).toEqual([]);
    setSnapshot(snapshotOf([buildingAt(1, HALL, 19, 20)]));
    onEvents([placed(1, 19, 20)]);
    expect(removed.sort()).toEqual(['far-grass', 'far-mushroom']);
  });

  it("keeps scenery under a building raised in the fog until the viewer sees it, the map's own at once", () => {
    let watching = false;
    const { removed, onEvents, look, setSnapshot } = bind([buildingAt(1, HALL, 10, 11)], () => watching);
    expect(removed).toEqual(['anchor-grass']);
    setSnapshot(snapshotOf([buildingAt(1, HALL, 10, 11), buildingAt(2, HALL, 19, 20)]));
    onEvents([placed(2, 19, 20)]);
    look();
    expect(removed).toEqual(['anchor-grass']);
    watching = true;
    look();
    expect(removed.sort()).toEqual(['anchor-grass', 'far-grass', 'far-mushroom']);
  });

  it('clears the grown footprint when an upgrade swaps the building type', () => {
    const { removed, onEvents, setSnapshot } = bind([buildingAt(1, HALL, 10, 11)]);
    expect(removed).toEqual(['anchor-grass']);
    setSnapshot(snapshotOf([buildingAt(1, HOUSE, 10, 11)]));
    onEvents([upgraded(1)]);
    expect(removed.sort()).toEqual(['anchor-grass', 'back-bush', 'front-grass']);
  });

  it('removes each sprite once and ignores events for entities the snapshot no longer holds', () => {
    const { removed, onEvents } = bind([buildingAt(1, HOUSE, 10, 11)]);
    onEvents([placed(1, 10, 11), placed(7, 10, 11), upgraded(1)]);
    expect(removed.sort()).toEqual(['anchor-grass', 'back-bush', 'front-grass']);
  });

  it('leaves a footprint-less type and other events alone', () => {
    const { removed, onEvents, setSnapshot } = bind([]);
    setSnapshot(snapshotOf([buildingAt(1, UNKNOWN_TYPE, 10, 11)]));
    onEvents([placed(1, 10, 11), { kind: 'buildingFinished', entity: 1 as Entity }]);
    expect(removed).toEqual([]);
  });

  it('clears the scenery under every road, road site and wall standing when bound', () => {
    const { removed } = bind([
      roadShard(1, [[10, 11]]),
      { id: 2, components: { RoadSite: {}, Position: positionOfNode(11, 12) } },
      {
        id: 3,
        components: { Palisade: { placementWalk: [{ dx: 0, dy: 0 }] }, Position: positionOfNode(20, 20) },
      },
    ]);
    expect(removed.sort()).toEqual(['anchor-grass', 'far-grass', 'far-mushroom', 'front-grass']);
  });

  it('keeps the scenery the map stands on its own painted roads and clears it under any other road', () => {
    const painted = 11 * NODE_WIDTH + 10;
    const { removed } = bind(
      [
        roadShard(1, [
          [10, 11],
          [20, 20],
        ]),
      ],
      () => true,
      [painted],
    );
    expect(removed.sort()).toEqual(['far-grass', 'far-mushroom']);
  });

  it('clears the scenery on the nodes a road or wall clears as the event arrives', () => {
    const { removed, onEvents } = bind([]);
    onEvents([
      {
        kind: 'groundCleared',
        nodes: [
          { hx: 11, hy: 12 },
          { hx: 10, hy: 10 },
        ],
        razed: [],
      },
    ]);
    expect(removed.sort()).toEqual(['front-grass', 'unshifted-fern']);
  });
});
