import { footprintCellDx, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Palisade, Position, RoadSite, Stockpile } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { nodeOfPosition, type ScriptLandscapeType, Simulation } from '../../../src/index.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import {
  grassMap,
  HUT_FOOTPRINT,
  placementContent,
  VIKING,
  WOODCUTTER,
} from './building-placement/support.js';

/** A wall or road skirts the ground a standing building keeps for its upgrade unless told to take it, and
 *  the upgrade razes what was built there. */

const WALL_GOOD = 5;
const GROWING_HUT = 11;
const GROWN_HUT = 12;
const GROWING_AT = { hx: 6, hy: 6 } as const;
/** Body cells of the longer chains: A and B stand at every level, OLD only at the shrinking chain's first,
 *  C only at the top. */
const CELL_A = { dx: 0, dy: 0 } as const;
const CELL_B = { dx: 1, dy: 0 } as const;
const CELL_C = { dx: 1, dy: 1 } as const;
const CELL_OLD = { dx: 0, dy: 1 } as const;
/** First type ids of a chain whose second level is smaller than its first, and of one that only grows. */
const SHRINKING = 61;
const STEPPING = 71;
/** A two-node wall row, for a segment only partly on a body. */
const WIDE_WALL: ScriptLandscapeType = {
  typeId: 692,
  walk: [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
  ],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: WALL_GOOD, amount: 1 }] },
};
/** `HUT_FOOTPRINT`'s family body cell its level-0 body does not cover. */
const GROWTH = { dx: 1, dy: 1 } as const;
const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: WALL_GOOD, amount: 1 }] },
};

function upgradeContent() {
  const base = placementContent();
  const hut = { kind: 'workplace', workers: [{ jobType: WOODCUTTER, count: 1 }], stock: [], recipes: [] };
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          ...hut,
          typeId: GROWING_HUT,
          id: 'growing_hut',
          upgradeTarget: GROWN_HUT,
          footprint: HUT_FOOTPRINT,
        },
        {
          ...hut,
          typeId: GROWN_HUT,
          id: 'grown_hut',
          // A bill keeps an upgrade a site until it is finished on purpose.
          construction: [{ goodType: WALL_GOOD, amount: 1 }],
          footprint: { ...HUT_FOOTPRINT, blocked: HUT_FOOTPRINT.familyBody },
        },
        ...chain(hut, SHRINKING, [
          [CELL_A, CELL_B, CELL_OLD],
          [CELL_A, CELL_B],
          [CELL_A, CELL_B, CELL_C],
        ]),
        ...chain(hut, STEPPING, [[CELL_A], [CELL_A, CELL_B], [CELL_A, CELL_B, CELL_C]]),
      ],
    }),
  );
}

/** Three levels from `firstType` up, each standing on its row of `bodies`, sharing the union as family body. */
function chain(hut: object, firstType: number, bodies: readonly (readonly { dx: number; dy: number }[])[]) {
  const family = [...new Map(bodies.flat().map((c) => [`${c.dx},${c.dy}`, c])).values()];
  return bodies.map((blocked, level) => ({
    ...hut,
    typeId: firstType + level,
    id: `chain_${firstType + level}`,
    ...(level < bodies.length - 1 ? { upgradeTarget: firstType + level + 1 } : {}),
    footprint: { ...HUT_FOOTPRINT, blocked, familyBody: family },
  }));
}

function buildingAt(sim: Simulation, at: { hx: number; hy: number }): Entity {
  for (const e of sim.world.query(Building, Position)) {
    const { x, y } = sim.world.get(e, Position);
    const node = nodeOfPosition(x, y);
    if (node.hx === at.hx && node.hy === at.hy) return e;
  }
  throw new Error(`no building at ${at.hx},${at.hy}`);
}

function placed(sim: Simulation, buildingType: number, at: { hx: number; hy: number }): Entity {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.hx,
    y: at.hy,
    force: true,
  });
  sim.step();
  return buildingAt(sim, at);
}

function wallMapSim(): Simulation {
  return new Simulation({
    seed: 1,
    content: upgradeContent(),
    map: { ...grassMap(16, 8), landscapes: { types: [WALL, WIDE_WALL], placements: [] } },
  });
}

/** The node a footprint cell of a building anchored at `at` covers. */
function cellNode(at: { hx: number; hy: number }, c: { dx: number; dy: number }): { hx: number; hy: number } {
  return { hx: at.hx + footprintCellDx(at.hy, c), hy: at.hy + c.dy };
}

function growthOf(at: { hx: number; hy: number }): { hx: number; hy: number } {
  return { hx: at.hx + footprintCellDx(at.hy, GROWTH), hy: at.hy + GROWTH.dy };
}

const growth = growthOf(GROWING_AT);

function orderWall(
  sim: Simulation,
  at: { hx: number; hy: number },
  overUpgradeGround?: boolean,
  gfxIndex = WALL.typeId,
): void {
  sim.enqueueSetup({
    kind: 'placePalisade',
    gfxIndex,
    x: at.hx,
    y: at.hy,
    tribe: VIKING,
    underConstruction: true,
    ...(overUpgradeGround === undefined ? {} : { overUpgradeGround }),
  });
  sim.step();
}

function orderRoad(sim: Simulation, at: { hx: number; hy: number }, overUpgradeGround?: boolean): void {
  sim.enqueueSetup({
    kind: 'placeRoadSite',
    x: at.hx,
    y: at.hy,
    tribe: VIKING,
    ...(overUpgradeGround === undefined ? {} : { overUpgradeGround }),
  });
  sim.step();
}

/** Goods on the ground or in a wall or road site: everything held outside a building. */
function goodsOutsideBuildings(sim: Simulation): number {
  let held = 0;
  for (const e of sim.world.query(Stockpile)) {
    if (sim.world.has(e, Building)) continue;
    for (const amount of sim.world.get(e, Stockpile).amounts.values()) held += amount;
  }
  return held;
}

describe('a line over upgrade ground', () => {
  it('takes the growth only when told to', () => {
    const sim = wallMapSim();
    placed(sim, GROWING_HUT, GROWING_AT);
    orderWall(sim, growth);
    orderRoad(sim, growth);
    expect([...sim.world.query(Palisade)]).toHaveLength(0);
    expect([...sim.world.query(RoadSite)]).toHaveLength(0);

    orderWall(sim, growth, true);
    expect([...sim.world.query(Palisade)]).toHaveLength(1);
  });

  it('is razed again as the upgrade finishes, when it was ordered while the upgrade stood', () => {
    const sim = wallMapSim();
    const hut = placed(sim, GROWING_HUT, GROWING_AT);
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: hut });
    sim.step();
    orderWall(sim, growth, true);
    expect([...sim.world.query(Palisade)]).toHaveLength(1);

    sim.enqueueSetup({ kind: 'debugCompleteConstruction', target: hut });
    sim.step();

    expect(sim.world.get(hut, Building).buildingType).toBe(GROWN_HUT);
    expect([...sim.world.query(Palisade)]).toHaveLength(0);
  });

  it('waits on the upgrade ground of a building site through that site finishing', () => {
    const sim = wallMapSim();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, GROWING_HUT, VIKING),
      x: GROWING_AT.hx,
      y: GROWING_AT.hy,
      underConstruction: true,
      force: true,
    });
    sim.step();
    const site = buildingAt(sim, GROWING_AT);
    orderRoad(sim, growth, true);

    sim.enqueueSetup({ kind: 'debugCompleteConstruction', target: site });
    sim.step();

    expect([...sim.world.query(RoadSite)]).toHaveLength(1);
    expect(goodsOutsideBuildings(sim)).toBe(0);
  });

  it('is never ordered without the switch, so a new building cancels it and spills its stone', () => {
    const sim = wallMapSim();
    orderRoad(sim, growth);
    for (const site of sim.world.query(RoadSite)) sim.world.mut(site, Stockpile).amounts.set(WALL_GOOD, 1);
    placed(sim, GROWING_HUT, GROWING_AT);
    expect([...sim.world.query(RoadSite)]).toHaveLength(0);
    expect(goodsOutsideBuildings(sim)).toBe(1);
  });
});

describe('upgrade ground over a longer chain', () => {
  it('razes only what the next level stands on, a wall partly on it included', () => {
    const sim = wallMapSim();
    const hut = placed(sim, STEPPING, GROWING_AT);
    orderWall(sim, cellNode(GROWING_AT, CELL_B), true, WIDE_WALL.typeId);
    orderWall(sim, cellNode(GROWING_AT, CELL_C), true);
    expect([...sim.world.query(Palisade)]).toHaveLength(2);

    sim.enqueueSetup({ kind: 'upgradeBuilding', building: hut });
    sim.step();

    const left = [...sim.world.query(Palisade)].map((e) => sim.world.get(e, Palisade).gfxIndex);
    expect(left).toEqual([WALL.typeId]);
  });
});
