import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { aiControlEntity, Position, Resource, StalledPlacements } from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import { positionOfNode, Simulation, type TerrainMap } from '../../../../src/index.js';
import { spotAcceptor } from '../../../../src/systems/ai-shared/building-spot.js';
import { grassScarce } from '../../../../src/systems/computer-player/build-order/ground/grass-reserve.js';
import { HOME_FARM_MARGIN_NODES } from '../../../../src/systems/computer-player/build-order/ground/placement.js';
import {
  BUILD_SEARCH_MAX_RADIUS_NODES,
  type BuildOrder,
  type BuildOrderEntry,
  buildOrderModule,
  COMPUTER_DECISION_INTERVAL_TICKS,
  DEFAULT_BUILD_ORDER,
  enemyFire,
  STALLED_PLACEMENT_RETRY_DECISIONS,
} from '../../../../src/systems/computer-player/index.js';
import { canPlaceBuilding, stampResourceFootprintData } from '../../../../src/systems/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing, typedPlacement } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { waterColumnMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  HOME_TYPE,
  HQ_X,
  HQ_Y,
  IRON,
  MUD,
  makeAiSeat,
  oneLine,
  placeHq,
  placeResources,
  RESOURCE_SPOTS,
  SAND,
  SEAT,
  VIKING,
  WELL_TYPE,
} from '../support.js';

/** The fixture's edible good, field-farmed where a test gives it a `farming` block. */
const FOOD_GOOD = 3;

/** How near a deposit an affinity placement that keeps off it still lands (a reserved ring plus one). */
const DEPOSIT_NEIGHBOURHOOD_NODES = 4;

describe('build-order placement - affinity and ground rules', () => {
  /** A half-cell node map that is grass except where `sandy(x, y)` says otherwise. */
  function mapWithSand(width: number, height: number, sandy: (x: number, y: number) => boolean): TerrainMap {
    const typeIds = new Array<number>(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) typeIds[y * width + x] = sandy(x, y) ? SAND : 0;
    }
    return { resolution: 'half-cell', width, height, typeIds };
  }

  const ESSENTIAL_FARM: BuildOrderEntry = {
    kind: 'place',
    building: 'work_farm_00',
    count: 1,
    ground: 'plantable',
    essential: true,
  };

  function firstCommandOf(
    sim: Simulation,
    order: readonly BuildOrderEntry[] | BuildOrder,
  ): Command | undefined {
    const lines = 'lines' in order ? order : oneLine(order);
    return [...buildOrderModule(lines).run(sim.world, ctxOf(sim), SEAT)][0];
  }

  it('places the farm only on plantable ground - a barren pocket is skipped, a barren map stalls', () => {
    // Sand within 6 nodes of the HQ: the farm must land beyond it, on the first grass ring.
    const SAND_RADIUS = 6;
    const pocket = new Simulation({
      seed: 1,
      content: aiContent(),
      map: mapWithSand(64, 32, (x, y) => Math.abs(x - HQ_X) + Math.abs(y - HQ_Y) <= SAND_RADIUS),
    });
    placeHq(pocket);
    pocket.step();
    const farm = firstCommandOf(pocket, DEFAULT_BUILD_ORDER);
    if (farm?.kind !== 'placeBuilding') throw new Error('expected the farm placement');
    expect(Math.abs(farm.x - HQ_X) + Math.abs(farm.y - HQ_Y)).toBeGreaterThan(SAND_RADIUS);

    // An all-sand map stalls the farm (hard rule) even though the ground is buildable - proven by
    // a home entry placing fine on the same ground.
    const barren = new Simulation({ seed: 1, content: aiContent(), map: mapWithSand(64, 32, () => true) });
    placeHq(barren);
    barren.step();
    expect(firstCommandOf(barren, [ESSENTIAL_FARM])).toBeUndefined();
    const home = firstCommandOf(barren, [{ kind: 'place', building: 'home_level_00', count: 1 }]);
    expect(home?.kind).toBe('placeBuilding');
  });

  /** A home first, then a well still to place, which keeps a grass-short seat's reservation on. */
  const HOME_BEFORE_WELL: readonly BuildOrderEntry[] = [
    { kind: 'place', building: 'home_level_00', count: 1 },
    { kind: 'place', building: 'work_well_00', count: 1 },
  ];

  it('keeps a home off the grass on a seat short of it, and builds on the grass once nothing else is left', () => {
    // A grass patch round the HQ, far under the scarcity line, and sand beyond it.
    const GRASS_RADIUS = 8;
    const onPatch = (x: number, y: number) => Math.abs(x - HQ_X) + Math.abs(y - HQ_Y) <= GRASS_RADIUS;
    const home = HOME_BEFORE_WELL;
    const scarce = new Simulation({
      seed: 1,
      content: aiContent(),
      map: mapWithSand(64, 32, (x, y) => !onPatch(x, y)),
    });
    placeHq(scarce);
    scarce.step();
    const terrain = scarce.terrain;
    if (terrain === undefined) throw new Error('expected a mapped sim');
    expect(grassScarce(terrain, { hx: HQ_X, hy: HQ_Y })).toBe(true);
    const offGrass = firstCommandOf(scarce, home);
    if (offGrass?.kind !== 'placeBuilding') throw new Error('expected the home placement');
    expect(onPatch(offGrass.x, offGrass.y)).toBe(false);

    // The same patch ringed by water: no other ground in reach, so the home takes the grass.
    const WATER = 1;
    const typeIds = new Array<number>(64 * 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) typeIds[y * 64 + x] = onPatch(x, y) ? 0 : WATER;
    const island = new Simulation({
      seed: 1,
      content: aiContent(),
      map: { resolution: 'half-cell', width: 64, height: 32, typeIds },
    });
    placeHq(island);
    island.step();
    expect(firstCommandOf(island, home)?.kind).toBe('placeBuilding');
  });

  it('passes over a well with no grass in reach and calls no clearing gatherers for it', () => {
    const sim = new Simulation({ seed: 1, content: aiContent(), map: mapWithSand(64, 32, () => true) });
    placeHq(sim);
    sim.step();
    makeAiSeat(sim, SEAT);
    const command = firstCommandOf(sim, [
      { kind: 'place', building: 'work_well_00', count: 1 },
      { kind: 'place', building: 'home_level_00', count: 1, belowTier: 'home_level_01' },
    ]);
    expect(typedPlacement(sim.content, command)).toMatchObject({
      kind: 'placeBuilding',
      buildingType: HOME_TYPE,
    });
    // The clearing gatherers answer only a search that holds the list.
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI carrier');
    expect(sim.world.tryGet(carrier, StalledPlacements)?.holding.size ?? 0).toBe(0);
  });

  it('places a stalled placement on the first retry after room frees, not the first decision', () => {
    // One grass node on a sand map, held by a well: the farm has nowhere to go until the well is razed.
    const GRASS_AT = { x: 40, y: 16 };
    const FREED_AT_DECISION = STALLED_PLACEMENT_RETRY_DECISIONS + 5;
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: mapWithSand(64, 32, (x, y) => x !== GRASS_AT.x || y !== GRASS_AT.y),
    });
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, WELL_TYPE, VIKING),
      ...GRASS_AT,
      owner: SEAT,
    });
    sim.step();
    makeAiSeat(sim, SEAT);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected a mapped sim');
    const farm = buildOrderModule(
      oneLine([{ kind: 'place', building: 'work_farm_00', count: 1, ground: 'plantable', essential: true }]),
    );

    let placedAt: number | null = null;
    for (
      let decision = 0;
      placedAt === null && decision <= 2 * STALLED_PLACEMENT_RETRY_DECISIONS;
      decision++
    ) {
      if (decision === FREED_AT_DECISION) {
        sim.enqueueSetup({ kind: 'demolish', building: entityOfBuilding(sim, WELL_TYPE) });
        sim.step();
      }
      const commands = farm.run(
        sim.world,
        ctxOf(sim, SEAT + decision * COMPUTER_DECISION_INTERVAL_TICKS),
        SEAT,
      );
      if (commands.length > 0) placedAt = decision;
    }
    // Freed mid-interval, the farm waits for the next retry instead of the next decision.
    expect(placedAt).toBe(2 * STALLED_PLACEMENT_RETRY_DECISIONS);
  });

  it('pulls a resource-affinity placement toward the deposit while staying in the near-HQ band', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.stone]);
    sim.step();
    const spot = firstCommandOf(sim, [
      { kind: 'place', building: 'work_bakery_00', count: 1, near: [{ kind: 'resource', good: 'stone' }] },
    ]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected an affinity placement');
    const toStone = Math.abs(spot.x - RESOURCE_SPOTS.stone.x) + Math.abs(spot.y - RESOURCE_SPOTS.stone.y);
    expect(toStone).toBeLessThanOrEqual(2); // beside the deposit, not beside the HQ
    expect(Math.abs(spot.x - HQ_X) + Math.abs(spot.y - HQ_Y)).toBeLessThanOrEqual(
      BUILD_SEARCH_MAX_RADIUS_NODES,
    );
  });

  it('stands a home on the far side of the base from the field farm, off its fields', () => {
    const FIELD_RADIUS = 4;
    const base = aiContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        goods: base.goods.map((g) =>
          g.id === 'food_simple'
            ? { ...g, farming: { stages: 5, yieldPerField: 1, fieldRadius: FIELD_RADIUS, maxFields: 25 } }
            : g,
        ),
        buildings: base.buildings.map((b) => (b.id === 'work_farm_00' ? { ...b, produces: [FOOD_GOOD] } : b)),
      }),
    );
    const homeBeside = (farmX: number, entry: BuildOrderEntry) => {
      const sim = aiSim(1, content);
      placeHq(sim);
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, FARM_TYPE, VIKING),
        x: farmX,
        y: HQ_Y,
        owner: SEAT,
      });
      sim.step();
      const home = [
        ...buildOrderModule(oneLine([entry])).run(sim.world, { ...ctxOf(sim), content }, SEAT),
      ][0];
      if (home?.kind !== 'placeBuilding') throw new Error('expected the home placement');
      expect(Math.abs(home.x - farmX) + Math.abs(home.y - HQ_Y)).toBeGreaterThan(
        FIELD_RADIUS + HOME_FARM_MARGIN_NODES,
      );
      return home.x;
    };
    // A school-like `amongHomes` workshop searches as the homes do.
    for (const entry of [
      { kind: 'place', building: 'home_level_00', count: 1 },
      { kind: 'place', building: 'work_mill_00', count: 1, amongHomes: true },
    ] as const) {
      expect(homeBeside(HQ_X + 10, entry)).toBeLessThan(HQ_X);
      expect(homeBeside(HQ_X - 10, entry)).toBeGreaterThan(HQ_X);
    }
  });

  it('searches from the base when the affinity-pulled fan finds no room, so a wide settlement never stalls on its far side', () => {
    // Grass west of the water line, water east of it; a home stands far out on the water side (forced), so
    // the centre pulled to it lands out on the water and its fan never reaches the grass around the base.
    // Two fans would cover the whole reach; one cannot.
    const WATER_FROM_X = 60;
    const WIDTH = 256;
    const HEIGHT = 64;
    const GRASS = 0;
    const WATER = 1;
    const HQ = { x: 20, y: 32 };
    const FAR_HOME = { x: 100, y: 32 };
    expect(FAR_HOME.x - BUILD_SEARCH_MAX_RADIUS_NODES).toBeGreaterThan(WATER_FROM_X);
    const typeIds = new Array<number>(WIDTH * HEIGHT).fill(GRASS);
    for (let y = 0; y < HEIGHT; y++)
      for (let x = WATER_FROM_X; x < WIDTH; x++) typeIds[y * WIDTH + x] = WATER;
    const map: TerrainMap = { resolution: 'half-cell', width: WIDTH, height: HEIGHT, typeIds };
    const sim = new Simulation({ seed: 1, content: aiContent(), map });
    placeHq(sim, HQ.x, HQ.y);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: FAR_HOME.x,
      y: FAR_HOME.y,
      owner: SEAT,
      force: true,
    });
    sim.step();
    const spot = firstCommandOf(sim, [
      {
        kind: 'place',
        building: 'work_well_00',
        count: 1,
        near: [{ kind: 'building', id: 'home_level_00' }],
      },
    ]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected a placement from the base');
    expect(spot.x).toBeLessThan(WATER_FROM_X);
    expect(Math.abs(spot.x - HQ.x) + Math.abs(spot.y - HQ.y)).toBeLessThanOrEqual(
      BUILD_SEARCH_MAX_RADIUS_NODES,
    );
  });

  it('keeps a placement off the far bank of a river the builders only cross at a ford far downstream', () => {
    // Nodes 64 x 128: the river's water stands at node columns 38-39 down to the bottom cell row.
    const RIVER_CELL_COLUMN = 19;
    const RIVER_WEST_NODE = 2 * RIVER_CELL_COLUMN;
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: waterColumnMap(32, 64, RIVER_CELL_COLUMN, 1),
    });
    placeHq(sim);
    const FAR_BANK_STONE = { ...RESOURCE_SPOTS.stone, x: RIVER_WEST_NODE + 8, y: HQ_Y };
    placeResources(sim, [FAR_BANK_STONE]);
    sim.step();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: a map');
    // One land: the ford joins the banks, so only the walk tells them apart.
    expect(terrain.componentOf(terrain.nodeAt(FAR_BANK_STONE.x - 3, FAR_BANK_STONE.y))).toBe(
      terrain.componentOf(terrain.nodeAt(HQ_X, HQ_Y + 3)),
    );
    const spot = firstCommandOf(sim, [
      { kind: 'place', building: 'work_bakery_00', count: 1, near: [{ kind: 'resource', good: 'stone' }] },
    ]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected a placement on the near bank');
    expect(spot.x).toBeLessThan(RIVER_WEST_NODE);
  });

  it('keeps the acceptor off an iron deposit the engine would not refuse, not off clay or a mushroom', () => {
    // A walk-free deposit as the real records stamp clay: walkable, no walk or build block, dug from its own
    // node. Iron is scarce and stays uncovered; clay builds over (owner ruling: build wherever there is room).
    const PIT_HOUSE = 34;
    const pitFootprint = {
      blocked: [{ dx: 0, dy: 0 }],
      familyBody: [{ dx: 0, dy: 0 }],
      reserved: [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ dx, dy }))),
    };
    const MUSHROOM = 50;
    const MUSHROOM_HARVEST = 50;
    const base = aiContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        goods: [
          ...base.goods,
          { typeId: MUSHROOM, id: 'test_mushroom', weight: 1, atomics: { harvest: MUSHROOM_HARVEST } },
        ],
        buildings: [
          ...base.buildings,
          { typeId: PIT_HOUSE, id: 'test_pit_house', kind: 'home', homeSize: 1, footprint: pitFootprint },
        ],
      }),
    );
    const sim = aiSim(1, content);
    placeHq(sim);
    sim.step();
    const iron = sim.world.create();
    const { x: ironX, y: ironY, harvest } = RESOURCE_SPOTS.iron;
    sim.world.add(iron, Position, positionOfNode(ironX, ironY));
    sim.world.add(iron, Resource, { goodType: IRON, remaining: 5, harvestAtomic: harvest });
    stampResourceFootprintData(sim.world, iron, { walk: [], build: [], work: [{ dx: 0, dy: 0 }] });
    const clay = sim.world.create();
    const { x: clayX, y: clayY, harvest: clayHarvest } = RESOURCE_SPOTS.mud;
    sim.world.add(clay, Position, positionOfNode(clayX, clayY));
    sim.world.add(clay, Resource, { goodType: MUD, remaining: 5, harvestAtomic: clayHarvest });
    stampResourceFootprintData(sim.world, clay, { walk: [], build: [], work: [{ dx: 0, dy: 0 }] });
    // A meadow mushroom, walk-free like the clay: the seat may build over it.
    const MUSHROOM_SPOT = { x: 12, y: 14 };
    const mushroom = sim.world.create();
    sim.world.add(mushroom, Position, positionOfNode(MUSHROOM_SPOT.x, MUSHROOM_SPOT.y));
    sim.world.add(mushroom, Resource, { goodType: MUSHROOM, remaining: 1, harvestAtomic: MUSHROOM_HARVEST });
    stampResourceFootprintData(sim.world, mushroom, { walk: [], build: [], work: [{ dx: 0, dy: 0 }] });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    expect(
      canPlaceBuilding(
        sim.world,
        { ...ctxOf(sim), content },
        terrain,
        placing(content, PIT_HOUSE, VIKING),
        ironX,
        ironY,
      ),
    ).toBe(true);

    const [spot] = buildOrderModule(
      oneLine([
        { kind: 'place', building: 'test_pit_house', count: 1, near: [{ kind: 'resource', good: 'iron' }] },
      ]),
    ).run(sim.world, { ...ctxOf(sim), content }, SEAT);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected a placement beside the iron');
    // No gatherer works the iron, so the seat may cover it (`build-order/ground/deposit-keep.ts`); the
    // acceptor's own rule below keeps every scarce deposit.
    expect(Math.abs(spot.x - ironX) + Math.abs(spot.y - ironY)).toBeLessThanOrEqual(
      DEPOSIT_NEIGHBOURHOOD_NODES,
    );

    const accept = spotAcceptor(
      sim.world,
      { ...ctxOf(sim), content },
      terrain,
      SEAT,
      placing(content, PIT_HOUSE, VIKING),
    ).around(enemyFire([]), { hx: ironX, hy: ironY }, 0);
    expect(accept(ironX, ironY)).toBe(false);
    expect(accept(clayX, clayY)).toBe(true);
    expect(accept(MUSHROOM_SPOT.x, MUSHROOM_SPOT.y)).toBe(true);
  });
});
