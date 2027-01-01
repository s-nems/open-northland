import { describe, expect, it } from 'vitest';
import {
  Building,
  Carrying,
  CurrentAtomic,
  KilledBy,
  OpenedChest,
  Owner,
  Palisade,
  Position,
  Resource,
  RoadSite,
  SiteAssignment,
  Stockpile,
  Stump,
  SupplyRun,
  setCustomRules,
  setStockAmount,
  UnderConstruction,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  adminCommand,
  hexNeighboursOf,
  type NodeArea,
  nodeGridAccepts,
  ONE,
  playerCommand,
  positionOfNode,
  type Simulation,
} from '../../../src/index.js';
import { createBerryBush } from '../../../src/systems/economy/berries.js';
import { constructionSystem } from '../../../src/systems/economy/construction.js';
import { claimSite } from '../../../src/systems/economy/site-claim.js';
import { stampResourceFootprintData } from '../../../src/systems/footprint/index.js';
import { palisadePlacementProbe as palisadeProbe } from '../../../src/systems/palisades/index.js';
import { roadSitePlan } from '../../../src/systems/roads/site-plan.js';
import { roadSitePlacementProbe } from '../../../src/systems/roads/sites.js';
import { signpostProbe } from '../../../src/systems/signposts/placement.js';
import { placing } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  BUILD_ROAD_ATOMIC,
  BUILD_TICKS,
  builderAt,
  FAR_HX,
  HUMAN,
  HUT,
  houseSiteAt,
  MAP_HEIGHT,
  MAP_WIDTH,
  MUSHROOM_GFX,
  orderRoads,
  RIVAL,
  ROW,
  roadAt,
  roadSim,
  STONE,
  STORE_HX,
  siteAt,
  storeAt,
  TREE_GFX,
  VIKING,
  WALL,
  WOOD,
  WOODEN_HOUSE,
} from './support.js';

/** Hand `site` its stone and a claim holder that has landed its one strike, then run the finish. */
function finishDirectly(sim: Simulation, site: Entity): Entity {
  const builder = builderAt(sim, STORE_HX);
  sim.world.add(builder, SiteAssignment, { site, pinned: false });
  expect(claimSite(sim.world, site, builder)).toBe(true);
  setStockAmount(sim.world, site, STONE, 1);
  sim.world.mut(site, UnderConstruction).labor = ONE;
  constructionSystem(sim.world, ctxOf(sim));
  return builder;
}

const CENTRE = { hx: 20, hy: ROW };
const SAPLING = { hx: 24, hy: ROW };
const BUSH = { hx: 26, hy: ROW };
const HEAP = { hx: 28, hy: ROW };
const MUSHROOM = { hx: 30, hy: ROW };

/** A resource on `at` stamped from landscape record `gfx` at a level that blocks nothing yet. */
function resourceAt(sim: Simulation, at: { hx: number; hy: number }, gfx: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(at.hx, at.hy));
  sim.world.add(e, Resource, { goodType: WOOD, remaining: 1, harvestAtomic: 0 });
  stampResourceFootprintData(sim.world, e, {
    walk: [],
    build: [],
    work: [{ dx: 0, dy: 0 }],
    sourceGfxIndex: gfx,
  });
  return e;
}

/** Stone lying on the ground, outside every building. */
function looseStone(sim: Simulation): number {
  let stone = 0;
  for (const e of sim.world.query(Stockpile)) {
    if (!sim.world.has(e, Building)) stone += sim.world.get(e, Stockpile).amounts.get(STONE) ?? 0;
  }
  return stone;
}
/** The dearest building cost factor, which asks a road for more stone than one ground heap holds. */
const TENFOLD_COST = 10;
/** The store's stone in the scenes that count every unit after a site goes away mid-errand. */
const STOCKED_STONE = 10;
const DIAGONAL_ROWS = 14;
const DIAGONAL_HX = 10;
/** The fewest stones that pave the three-lane diagonal, found by exhaustive search. */
const DIAGONAL_STONES = 8;

describe('road site commands', () => {
  it('place a seat-owned site costing one stone, even under a standing settler', () => {
    const sim = roadSim();
    builderAt(sim, CENTRE.hx, CENTRE.hy);
    orderRoads(sim, [CENTRE]);
    const site = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (site === undefined) throw new Error('expected a road site');
    expect(sim.world.get(site, Owner)).toEqual({ player: HUMAN });
    expect(sim.world.get(site, RoadSite).construction).toEqual([{ goodType: STONE, amount: 1 }]);
    expect(sim.world.has(site, UnderConstruction)).toBe(true);
  });

  it('refuse a node under a building, a wall, a road or another site', () => {
    const sim = roadSim();
    storeAt(sim, STORE_HX);
    sim.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL.typeId,
      x: 10,
      y: ROW,
      tribe: VIKING,
      owner: HUMAN,
    });
    orderRoads(sim, [CENTRE]);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected a mapped simulation');
    const laid = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (laid === undefined) throw new Error('expected a road site');
    finishDirectly(sim, laid);
    expect(roadAt(sim, CENTRE.hx, CENTRE.hy)).toBe(true);
    orderRoads(sim, [{ hx: 30, hy: ROW }]);

    const probe = roadSitePlacementProbe(sim.world, sim.content, terrain);
    expect(probe.canPlace(STORE_HX, ROW), 'building').toBe(false);
    expect(probe.canPlace(10, ROW), 'wall').toBe(false);
    expect(probe.canPlace(CENTRE.hx, CENTRE.hy), 'road').toBe(false);
    expect(probe.canPlace(30, ROW), 'site').toBe(false);
    expect(probe.canPlace(-1, ROW), 'off the map').toBe(false);
    expect(probe.canPlace(34, ROW), 'open grass').toBe(true);

    const before = [...sim.world.query(RoadSite)].length;
    orderRoads(sim, [{ hx: STORE_HX, hy: ROW }, { hx: 10, hy: ROW }, CENTRE, { hx: 30, hy: ROW }]);
    expect([...sim.world.query(RoadSite)]).toHaveLength(before);
  });

  it('refuses a road, a palisade and a signpost on a bridge deck, but not on the bank beside it', () => {
    const deck = { hx: 22, hy: ROW };
    const bank = { hx: 24, hy: ROW };
    const sim = roadSim(1, MAP_WIDTH, [], { types: [], placements: [] }, [deck]);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected a mapped simulation');
    const road = roadSitePlacementProbe(sim.world, sim.content, terrain);
    const wall = palisadeProbe(sim.world, sim.content, terrain, WALL.typeId);
    const signpost = signpostProbe(sim.world, sim.content, terrain, HUMAN);

    expect(road.canPlace(deck.hx, deck.hy)).toBe(false);
    expect(wall?.canPlace(deck.hx, deck.hy)).toBe(false);
    expect(signpost.canPlace(deck.hx, deck.hy)).toBe(false);
    expect(road.canPlace(bank.hx, bank.hy)).toBe(true);
    expect(wall?.canPlace(bank.hx, bank.hy)).toBe(true);
    expect(signpost.canPlace(bank.hx, bank.hy)).toBe(true);

    orderRoads(sim, [deck]);
    expect(siteAt(sim, deck.hx, deck.hy)).toBeUndefined();
    orderRoads(sim, [bank]);
    expect(siteAt(sim, bank.hx, bank.hy)).toBeDefined();
  });

  it('refuse a young tree that blocks no walk yet, and clear what grows there but a carcass', () => {
    const sim = roadSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected a mapped simulation');
    const area: NodeArea = { minHx: 0, minHy: 0, maxHx: MAP_WIDTH - 1, maxHy: MAP_HEIGHT - 1 };
    const before = sim.roadSiteAnswer(area);
    if (before === null) throw new Error('expected an answer');
    const sapling = resourceAt(sim, SAPLING, TREE_GFX);
    const mushroom = resourceAt(sim, MUSHROOM, MUSHROOM_GFX);
    const bush = createBerryBush(sim.world, { x: BUSH.hx, y: BUSH.hy });
    const stump = sim.world.create();
    sim.world.add(stump, Position, positionOfNode(CENTRE.hx, CENTRE.hy));
    sim.world.add(stump, Stump, { goodType: WOOD });
    const openedChest = sim.world.create();
    sim.world.add(openedChest, Position, positionOfNode(CENTRE.hx, CENTRE.hy));
    sim.world.add(openedChest, OpenedChest, {});
    // A hunted carcass is a walk-through resource that lies loose, like goods.
    const carcass = resourceAt(sim, HEAP, MUSHROOM_GFX);
    sim.world.add(carcass, KilledBy, { by: stump });

    const probe = roadSitePlacementProbe(sim.world, sim.content, terrain);
    expect(probe.canPlace(SAPLING.hx, SAPLING.hy), 'young tree').toBe(false);
    for (const at of [MUSHROOM, BUSH, CENTRE, HEAP]) expect(probe.canPlace(at.hx, at.hy)).toBe(true);
    const after = sim.roadSiteAnswer(area);
    if (after === null) throw new Error('expected an answer');
    expect(nodeGridAccepts(before, SAPLING.hx, SAPLING.hy)).toBe(true);
    expect(nodeGridAccepts(after, SAPLING.hx, SAPLING.hy)).toBe(false);

    orderRoads(sim, [SAPLING, MUSHROOM, BUSH, CENTRE, HEAP]);
    expect(siteAt(sim, SAPLING.hx, SAPLING.hy)).toBeUndefined();
    for (const at of [MUSHROOM, BUSH, CENTRE, HEAP]) expect(siteAt(sim, at.hx, at.hy)).toBeDefined();
    expect([sapling, mushroom, bush, stump, openedChest, carcass].map((e) => sim.world.isAlive(e))).toEqual([
      true,
      false,
      false,
      false,
      false,
      true,
    ]);
    const cleared = sim.events.current().flatMap((ev) => (ev.kind === 'groundCleared' ? ev.razed : []));
    expect([...cleared].sort((a, b) => a - b)).toEqual(
      [mushroom, bush, stump, openedChest].sort((a, b) => a - b),
    );
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('take the same ground as a wall segment, which clears it the same way', () => {
    const sim = roadSim();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected a mapped simulation');
    resourceAt(sim, SAPLING, TREE_GFX);
    const mushroom = resourceAt(sim, MUSHROOM, MUSHROOM_GFX);
    const road = roadSitePlacementProbe(sim.world, sim.content, terrain);
    const wall = palisadeProbe(sim.world, sim.content, terrain, WALL.typeId);
    for (const at of [SAPLING, MUSHROOM, CENTRE]) {
      expect(wall?.canPlace(at.hx, at.hy), `${at.hx},${at.hy}`).toBe(road.canPlace(at.hx, at.hy));
    }
    sim.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL.typeId,
      x: MUSHROOM.hx,
      y: MUSHROOM.hy,
      tribe: VIKING,
      owner: HUMAN,
    });
    sim.step();
    expect(sim.world.isAlive(mushroom)).toBe(false);
  });

  it('refuse a seat the force and laid options and a tribe it may not place', () => {
    const sim = roadSim();
    sim.enqueue(playerCommand(HUMAN, { kind: 'placeRoadSite', x: 20, y: ROW, tribe: VIKING, force: true }));
    sim.enqueue(playerCommand(HUMAN, { kind: 'placeRoadSite', x: 22, y: ROW, tribe: VIKING + 1 }));
    sim.enqueue(playerCommand(HUMAN, { kind: 'placeRoadSite', x: 24, y: ROW, tribe: VIKING, laid: true }));
    sim.step();
    expect([...sim.world.query(RoadSite)]).toEqual([]);
    expect(roadAt(sim, 24, ROW)).toBe(false);
  });

  it('lay a trusted laid road at once, on ground a site may take only', () => {
    const sim = roadSim();
    storeAt(sim, STORE_HX);
    const road = { kind: 'placeRoadSite', y: ROW, tribe: VIKING, owner: HUMAN, laid: true } as const;
    sim.enqueue(adminCommand({ ...road, x: CENTRE.hx }));
    sim.enqueue(adminCommand({ ...road, x: STORE_HX }));
    sim.step();
    expect(roadAt(sim, CENTRE.hx, ROW)).toBe(true);
    expect(roadAt(sim, STORE_HX, ROW)).toBe(false);
    expect([...sim.world.query(RoadSite)]).toEqual([]);
  });

  it('let only the owner cancel a site, spilling its stone and letting its builder go', () => {
    const sim = roadSim();
    orderRoads(sim, [CENTRE]);
    const site = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (site === undefined) throw new Error('expected a road site');
    const builder = builderAt(sim, STORE_HX);
    sim.world.add(builder, SiteAssignment, { site, pinned: false });
    claimSite(sim.world, site, builder);
    setStockAmount(sim.world, site, STONE, 1);

    sim.enqueue(playerCommand(RIVAL, { kind: 'cancelRoadSite', roadSite: site }));
    sim.step();
    expect(sim.world.isAlive(site)).toBe(true);

    sim.enqueue(playerCommand(HUMAN, { kind: 'cancelRoadSite', roadSite: site }));
    sim.step();
    expect(sim.world.isAlive(site)).toBe(false);
    expect(sim.world.tryGet(builder, SiteAssignment)?.site).not.toBe(site);
    const spilled = [...sim.world.query(Stockpile)].reduce(
      (sum, e) =>
        sum + (sim.world.has(e, Building) ? 0 : (sim.world.get(e, Stockpile).amounts.get(STONE) ?? 0)),
      0,
    );
    expect(spilled).toBe(1);
  });
});

describe('road site stone', () => {
  it('is left beside the road by a debug completion, which spends none', () => {
    const sim = roadSim();
    orderRoads(sim, [CENTRE]);
    const site = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (site === undefined) throw new Error('expected a road site');
    setStockAmount(sim.world, site, STONE, 1);
    sim.enqueueSetup({ kind: 'debugCompleteConstruction', target: site });
    sim.step();
    expect(roadAt(sim, CENTRE.hx, CENTRE.hy)).toBe(true);
    expect(looseStone(sim)).toBe(1);
  });
});

describe('road sites under a new structure', () => {
  function totalStone(sim: Simulation): number {
    let stone = 0;
    for (const e of sim.world.query(Stockpile)) stone += sim.world.get(e, Stockpile).amounts.get(STONE) ?? 0;
    return stone;
  }

  it('are withdrawn under a building body, their stone spilled, while a laid road and the margin stay', () => {
    const sim = roadSim();
    const laid = { hx: 21, hy: ROW };
    const covered = { hx: CENTRE.hx, hy: ROW };
    const margin = { hx: 22, hy: ROW };
    orderRoads(sim, [laid]);
    const laidSite = siteAt(sim, laid.hx, laid.hy);
    if (laidSite === undefined) throw new Error('expected a road site');
    const holder = finishDirectly(sim, laidSite);
    sim.world.remove(holder, SiteAssignment);
    orderRoads(sim, [covered, margin]);
    const site = siteAt(sim, covered.hx, covered.hy);
    if (site === undefined) throw new Error('expected a road site');
    setStockAmount(sim.world, site, STONE, 1);

    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'placeBuilding',
        ...placing(sim.content, HUT, VIKING),
        x: CENTRE.hx,
        y: ROW,
      }),
    );
    sim.step();
    expect([...sim.world.query(Building)]).toHaveLength(1);
    expect(sim.world.isAlive(site)).toBe(false);
    expect(siteAt(sim, margin.hx, margin.hy)).toBeDefined();
    expect(roadAt(sim, laid.hx, laid.hy)).toBe(true);
    expect(totalStone(sim)).toBe(1);
  });
});

describe('road site construction', () => {
  it('a builder fetches one stone, swings the build-road action once and lays the road', () => {
    const sim = roadSim();
    const store = storeAt(sim, STORE_HX);
    const builder = builderAt(sim, 8);
    orderRoads(sim, [CENTRE]);
    const site = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (site === undefined) throw new Error('expected a road site');

    let swings = 0;
    let swinging = false;
    for (let tick = 0; tick < BUILD_TICKS && sim.world.isAlive(site); tick++) {
      sim.step();
      const atomic = sim.world.tryGet(builder, CurrentAtomic);
      const construct = atomic?.effect.kind === 'construct';
      if (construct && !swinging) {
        expect(atomic?.atomicId).toBe(BUILD_ROAD_ATOMIC);
        swings++;
      }
      swinging = construct;
    }
    expect(sim.world.isAlive(site)).toBe(false);
    expect(swings).toBe(1);
    expect(roadAt(sim, CENTRE.hx, CENTRE.hy)).toBe(true);
    expect(sim.world.get(store, Stockpile).amounts.get(STONE)).toBe(9);
    expect(sim.world.tryGet(builder, SiteAssignment)?.site).not.toBe(site);
  });

  it('take a bill larger than a ground heap, so the builder carries no stone back to the store', () => {
    const sim = roadSim();
    setCustomRules(sim.world, { buildingCostFactor: TENFOLD_COST });
    const store = storeAt(sim, STORE_HX, TENFOLD_COST);
    builderAt(sim, STORE_HX);
    const at = { hx: STORE_HX + 3, hy: ROW };
    orderRoads(sim, [at]);
    let held = TENFOLD_COST;
    for (let tick = 0; tick < BUILD_TICKS && !roadAt(sim, at.hx, at.hy); tick++) {
      sim.step();
      const left = sim.world.get(store, Stockpile).amounts.get(STONE) ?? 0;
      expect(left, `tick ${tick}`).toBeLessThanOrEqual(held);
      held = left;
    }
    expect(roadAt(sim, at.hx, at.hy)).toBe(true);
    expect(held).toBe(0);
  });

  it('pave the six lattice neighbours that wait unclaimed and unsupplied, seven nodes for one stone', () => {
    const sim = roadSim();
    // The half-cell lattice neighbours: E and W, and two in each adjacent row, which the odd-row stagger
    // shifts half a node east.
    const ring = hexNeighboursOf(CENTRE.hx, CENTRE.hy);
    expect(ring).toEqual([
      { hx: 21, hy: 6 },
      { hx: 19, hy: 6 },
      { hx: 19, hy: 5 },
      { hx: 20, hy: 5 },
      { hx: 19, hy: 7 },
      { hx: 20, hy: 7 },
    ]);
    const beyond = { hx: 22, hy: ROW };
    orderRoads(sim, [CENTRE, ...ring, beyond]);
    const centre = siteAt(sim, CENTRE.hx, CENTRE.hy);
    if (centre === undefined) throw new Error('expected a road site');
    finishDirectly(sim, centre);

    for (const n of [CENTRE, ...ring]) {
      expect(roadAt(sim, n.hx, n.hy), `${n.hx},${n.hy}`).toBe(true);
      expect(siteAt(sim, n.hx, n.hy)).toBeUndefined();
    }
    expect(roadAt(sim, beyond.hx, beyond.hy)).toBe(false);
    expect(siteAt(sim, beyond.hx, beyond.hy)).toBeDefined();
  });

  it('come after a building site and a wall site, even when the road site is nearest', () => {
    const sim = roadSim();
    storeAt(sim, STORE_HX);
    const house = houseSiteAt(sim, FAR_HX);
    sim.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL.typeId,
      x: 30,
      y: ROW,
      tribe: VIKING,
      owner: HUMAN,
      underConstruction: true,
    });
    const builder = builderAt(sim, 8);
    orderRoads(sim, [{ hx: 10, hy: ROW }]);
    const road = siteAt(sim, 10, ROW);
    const [wall] = [...sim.world.query(Palisade)];
    if (road === undefined || wall === undefined) throw new Error('expected a road and a wall site');

    for (let tick = 0; tick < 3 * BUILD_TICKS && sim.world.isAlive(road); tick++) {
      sim.step();
      if (sim.world.tryGet(builder, SiteAssignment)?.site === road) {
        expect(sim.world.has(house, UnderConstruction), `house first, tick ${tick}`).toBe(false);
        expect(sim.world.has(wall, UnderConstruction), `wall first, tick ${tick}`).toBe(false);
      }
    }
    expect(sim.world.isAlive(road)).toBe(false);
    expect(roadAt(sim, 10, ROW)).toBe(true);
  });

  it('wait for a building site only while it holds a task the builder can do', () => {
    for (const wood of [0, 1]) {
      const sim = roadSim();
      const store = storeAt(sim, STORE_HX);
      setStockAmount(sim.world, store, WOOD, wood);
      const house = houseSiteAt(sim, 12, WOODEN_HOUSE);
      const builder = builderAt(sim, 8);
      orderRoads(sim, [{ hx: 10, hy: ROW }]);
      const road = siteAt(sim, 10, ROW);
      if (road === undefined) throw new Error('expected a road site');

      for (let tick = 0; tick < 2 * BUILD_TICKS && sim.world.isAlive(road); tick++) {
        sim.step();
        if (wood > 0 && sim.world.tryGet(builder, SiteAssignment)?.site === road) {
          expect(sim.world.has(house, UnderConstruction), `house first, tick ${tick}`).toBe(false);
        }
      }
      expect(roadAt(sim, 10, ROW), `wood ${wood}`).toBe(true);
      expect(sim.world.has(house, UnderConstruction), `wood ${wood}`).toBe(wood === 0);
    }
  });

  it('cancelled while its stone is on the way, strands no errand and loses no stone', () => {
    const sim = roadSim();
    storeAt(sim, STORE_HX, STOCKED_STONE);
    const builder = builderAt(sim, 8);
    orderRoads(sim, [{ hx: FAR_HX, hy: ROW }]);
    const site = siteAt(sim, FAR_HX, ROW);
    if (site === undefined) throw new Error('expected a road site');
    for (let tick = 0; tick < BUILD_TICKS && !sim.world.has(builder, Carrying); tick++) sim.step();
    expect(sim.world.get(builder, SupplyRun).site).toBe(site);

    sim.enqueue(playerCommand(HUMAN, { kind: 'cancelRoadSite', roadSite: site }));
    for (let tick = 0; tick < BUILD_TICKS && sim.world.has(builder, Carrying); tick++) sim.step();
    expect(sim.world.isAlive(site)).toBe(false);
    expect(sim.world.tryGet(builder, SupplyRun)?.site).not.toBe(site);
    expect(sim.world.tryGet(builder, SiteAssignment)).toBeUndefined();
    let stone = 0;
    for (const e of sim.world.query(Stockpile)) stone += sim.world.get(e, Stockpile).amounts.get(STONE) ?? 0;
    expect(stone + (sim.world.tryGet(builder, Carrying)?.amount ?? 0)).toBe(STOCKED_STONE);
  });
});

describe('road site pick', () => {
  /** Seven pending sites in a row, west to east. */
  const LINE = [10, 11, 12, 13, 14, 15, 16].map((hx) => ({ hx, hy: ROW }));

  function lineSites(sim: Simulation): Entity[] {
    orderRoads(sim, LINE);
    return LINE.map(({ hx, hy }) => {
      const site = siteAt(sim, hx, hy);
      if (site === undefined) throw new Error(`expected a road site at ${hx},${hy}`);
      return site;
    });
  }

  it('two builders take the two sites whose stone paves three, so two stones pave six of seven', () => {
    const sim = roadSim();
    const store = storeAt(sim, STORE_HX, 2);
    const builders = [builderAt(sim, 6), builderAt(sim, 7)];
    const sites = lineSites(sim);
    const firstPick = new Map<Entity, Entity>();
    for (let tick = 0; tick < BUILD_TICKS; tick++) {
      sim.step();
      for (const b of builders) {
        const site = sim.world.tryGet(b, SiteAssignment)?.site;
        if (site !== undefined && !firstPick.has(b)) firstPick.set(b, site);
      }
    }
    expect(builders.map((b) => firstPick.get(b))).toEqual([sites[1], sites[5]]);
    expect(LINE.map(({ hx, hy }) => roadAt(sim, hx, hy))).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
    expect(sim.world.get(store, Stockpile).amounts.get(STONE) ?? 0).toBe(0);
  });

  it('a builder with no stone to fetch claims no site, so the one stone paves its full cover', () => {
    const sim = roadSim();
    const store = storeAt(sim, STORE_HX, 1);
    const builders = [builderAt(sim, 6), builderAt(sim, 7)];
    const sites = lineSites(sim);
    for (let tick = 0; tick < BUILD_TICKS; tick++) {
      sim.step();
      const holders = builders.filter((b) => sim.world.has(b, SiteAssignment));
      expect(holders.length, `tick ${tick}`).toBeLessThanOrEqual(1);
    }
    expect(LINE.map(({ hx, hy }) => roadAt(sim, hx, hy))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(sim.world.get(store, Stockpile).amounts.get(STONE) ?? 0).toBe(0);
    for (const site of sites.slice(3)) expect(sim.world.get(site, RoadSite).reservation).toBeNull();
  });

  it('builds a site beside a stocked one no builder can reach, which would otherwise wait for it', () => {
    // The stocked site sits on water ringed by water but for its one pending neighbour.
    const ring = [
      CENTRE,
      ...hexNeighboursOf(CENTRE.hx, CENTRE.hy).filter((n) => n.hx !== CENTRE.hx + 1 || n.hy !== ROW),
    ];
    const sim = roadSim(1, MAP_WIDTH, ring);
    storeAt(sim, STORE_HX);
    builderAt(sim, FAR_HX);
    sim.enqueueSetup({
      kind: 'placeRoadSite',
      x: CENTRE.hx,
      y: ROW,
      tribe: VIKING,
      owner: HUMAN,
      force: true,
    });
    sim.step();
    const stocked = siteAt(sim, CENTRE.hx, ROW);
    if (stocked === undefined) throw new Error('expected a forced road site');
    setStockAmount(sim.world, stocked, STONE, 1);
    orderRoads(sim, [{ hx: CENTRE.hx + 1, hy: ROW }]);
    const terrain = sim.terrain;
    const neighbour = siteAt(sim, CENTRE.hx + 1, ROW);
    if (terrain === undefined || neighbour === undefined) throw new Error('expected the neighbour site');
    expect(roadSitePlan(sim.world, terrain, HUMAN, sim.tick).roleOf(neighbour)).toBe('waiting');
    sim.run(BUILD_TICKS);
    expect(roadAt(sim, CENTRE.hx + 1, ROW)).toBe(true);
    expect(sim.world.isAlive(stocked)).toBe(true);
  });

  it('spends the fewest stones a crew of any size can, on a three-lane diagonal', () => {
    // Fourteen rows down a south-east diagonal, three sites wide.
    const diagonal = Array.from({ length: DIAGONAL_ROWS }, (_, hy) =>
      [0, 1, 2].map((k) => ({ hx: DIAGONAL_HX + k + Math.floor(hy / 2), hy })),
    ).flat();
    for (const crew of [1, 6]) {
      const sim = roadSim();
      const store = storeAt(sim, STORE_HX, STOCKED_STONE);
      for (let i = 0; i < crew; i++) builderAt(sim, 2 + i);
      orderRoads(sim, diagonal);
      for (let tick = 0; tick < BUILD_TICKS && [...sim.world.query(RoadSite)].length > 0; tick++) sim.step();
      expect(
        diagonal.every(({ hx, hy }) => roadAt(sim, hx, hy)),
        `crew ${crew}`,
      ).toBe(true);
      expect(STOCKED_STONE - (sim.world.get(store, Stockpile).amounts.get(STONE) ?? 0), `crew ${crew}`).toBe(
        DIAGONAL_STONES,
      );
    }
  });
});
