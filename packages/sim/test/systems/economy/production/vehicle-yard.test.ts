import { type ContentSet, footprintCellDx, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  JobAssignment,
  MissionObjectId,
  Owner,
  type Paper,
  Position,
  Production,
  ProductionCounters,
  productionCountOf,
  SettlerProgress,
  SiteAssignment,
  Stockpile,
  UnderConstruction,
  Vehicle,
  VehicleYardRefusals,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type Fixed, fx, ONE, playerCommand, Simulation, type TerrainMap } from '../../../../src/index.js';
import {
  type HalfCellNode,
  hexagonRing,
  hexDistance,
  nodeOfPosition,
  positionOfNode,
} from '../../../../src/nav/halfcell.js';
import {
  constructionWorkCells,
  dynamicBlockOverlay,
  findVehicleSite,
  SHIP_SITE_RINGS,
  VEHICLE_SITE_RINGS,
  vehicleSiteWorkPoint,
} from '../../../../src/systems/footprint/index.js';
import { plannerSystem } from '../../../../src/systems/index.js';
import { setBuildForbidden } from '../../../../src/systems/landscape/edits.js';
import { setProductionCount, setProductionGoods } from '../../../../src/systems/orders/index.js';
import { BUILD_HOUSE_ATOMIC_ID } from '../../../../src/systems/settlers/atomics/start.js';
import { UNREACHABLE_GOAL_MEMO_TICKS } from '../../../../src/systems/settlers/unreachable-goals.js';
import { createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing, standingHouse } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { SHIP_DOOR, SHIP_HULL, SHIP_WORK_AREA } from '../../../fixtures/ship-yard.js';
import { grassCellMap, waterColumnMap } from '../../../fixtures/terrain.js';

/**
 * The VEHICLE YARD drive (docs/formats/VEHICLES.md "Construction"): a workshop operator whose rotation
 * reaches a vehicle good raises the good's yard house as a hidden site beside the workshop, crews it
 * like a builder, and the finished site launches the vehicle. The yard rows are appended below to the
 * shared fixture: a handcart good and its 2-wood yard, a ship good and its yard on the water, and a
 * wainwright, the joinery shape that makes planks beside the two vehicles; the HQ holds the wood.
 */

const P0 = 0;
const P1 = 1;
const VIKING = 1;
const GRASS = 0;
const WATER = 1;
const WOOD = 1;
const PLANK = 2;
const HANDCART_GOOD = 50;
const SHIP_GOOD = 51;
/** Takes two wood, so a single one on the shelf leaves it waiting. */
const BENCH = 52;
const HANDCART_YARD = 50;
const SHIP_YARD = 51;
const WAINWRIGHT = 52;
const HEADQUARTERS = 1;
const CARPENTER = 2;
/** A builder trade, free in the shared fixture's job ids. */
const BUILDER = 8;
/** The fixture's civilian job, one its small ship seats. */
const CIVILIAN = 6;
/** The fixture's tech enabler: a plank is producible once a woodcutter lives in the tribe. */
const WOODCUTTER = 1;
const HANDCART = 1;
const SHIP_SMALL = 3;
const HANDCART_WOOD = 2;
/** The fixture's `needforgood PLANK` gate: the wood track's raw XP that clears it. */
const WOOD_TRACK = 1;
const PLANK_GATE_RAW_XP = 300;
const MAP_CELLS = 24;
/** Open water cell rows above the shore of the off-shore ship map. */
const OFF_SHORE_WATER_ROWS = 8;
/** A ship site's anchor row two cell rows short of that shore: one node row of water parts its hull from
 *  the land, which only its work area's outer row reaches. */
const OFF_SHORE_ANCHOR_ROW = OFF_SHORE_WATER_ROWS - 2;
/** A cell row of land amid that water whose lower node row borders the off-shore hull's top row. */
const ISLET_ROW = OFF_SHORE_ANCHOR_ROW - 2;
/** Cell columns of a mainland strand running up the off-shore map's west edge past the islet. */
const STRAND_COLS = 4;
/** The islet's first cell column, two water columns east of the strand. */
const ISLET_FROM_COL = STRAND_COLS + 2;
/** The cell column of the river that splits the reuse map into two banks, east of the workshop. */
const RIVER_COLUMN = 14;
/** Well past the 2-wood site's fetch, delivery and hammering. */
const BUILD_BUDGET_TICKS = 3000;
/** Well past a walk from the yard's work point to a moored ship's door and the step aboard. */
const BOARD_BUDGET_TICKS = 600;
/** The original's yard placement ring (`r < 10`), which the wider owner-ruled search outgrows. */
const ORIGINAL_PLACEMENT_RINGS = 10;
/** Well past the first plan and the plank batch it starts. */
const PLANK_START_BUDGET_TICKS = 200;
/** Well past the refused ship turn and the cart turn after it. */
const CART_TURN_BUDGET_TICKS = 200;

/** The shared fixture plus the yard rows; local to this file so the save fixture's content fingerprint
 *  stays put. */
function yardContent(): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC_ID] }],
      // Each vehicle good pairs with the yard house that builds it (the real `vehicleHouse` shape).
      goods: [
        ...base.goods,
        { typeId: BENCH, id: 'bench', weight: 1 },
        { typeId: HANDCART_GOOD, id: 'handcart', weight: 1, vehicleHouse: HANDCART_YARD },
        { typeId: SHIP_GOOD, id: 'ship_small', weight: 1, vehicleHouse: SHIP_YARD },
      ],
      buildings: [
        ...base.buildings,
        {
          // The handcart yard (the real house 42 shape: `vehicle` kind, `logicvehicletype 1`, 2 wood) with
          // the real footprint, door on the south-west.
          typeId: HANDCART_YARD,
          id: 'handcart_yard',
          kind: 'vehicle',
          vehicleType: HANDCART,
          construction: [{ goodType: WOOD, amount: HANDCART_WOOD }],
          hitpoints: 100,
          footprint: {
            blocked: [
              { dx: 0, dy: -1 },
              { dx: 0, dy: 0 },
              { dx: 1, dy: 0 },
              { dx: 0, dy: 1 },
            ],
            familyBody: [
              { dx: 0, dy: -1 },
              { dx: 0, dy: 0 },
              { dx: 1, dy: 0 },
              { dx: 0, dy: 1 },
            ],
            reserved: [
              { dx: -1, dy: -1 },
              { dx: 0, dy: -1 },
              { dx: 1, dy: -1 },
              { dx: -1, dy: 0 },
              { dx: 0, dy: 0 },
              { dx: 1, dy: 0 },
              { dx: 2, dy: 0 },
              { dx: -1, dy: 1 },
              { dx: 0, dy: 1 },
              { dx: 1, dy: 1 },
            ],
            door: { dx: -1, dy: 1 },
          },
        },
        {
          // The small-ship yard (the real house 44: `logicignorecontinentsflag 1`, a hull two rows deep
          // either side of the anchor, its work area the ring around it): the hull's shoreward rows lie
          // against the land, so only the anchor carries the ship's `logicSize` 2 clearance.
          typeId: SHIP_YARD,
          id: 'ship_yard',
          kind: 'vehicle',
          vehicleType: SHIP_SMALL,
          ignoreContinents: true,
          construction: [{ goodType: WOOD, amount: 3 }],
          hitpoints: 100,
          footprint: {
            blocked: SHIP_HULL,
            familyBody: SHIP_HULL,
            reserved: SHIP_HULL,
            door: SHIP_DOOR,
            workArea: SHIP_WORK_AREA,
          },
        },
        {
          // The joinery shape that lists vehicle goods among its products (real joinery 02:
          // `logicproduction 59`, `logicstock 59 20 0`) beside wood -> plank.
          typeId: WAINWRIGHT,
          id: 'wainwright',
          kind: 'workplace',
          workers: [{ jobType: CARPENTER, count: 1 }],
          // A bill, so its foundation stands open for a builder's pin.
          construction: [{ goodType: WOOD, amount: 1 }],
          stock: [
            { goodType: WOOD, capacity: 20, input: false },
            { goodType: PLANK, capacity: 20, input: false },
            { goodType: BENCH, capacity: 20, input: false },
            { goodType: HANDCART_GOOD, capacity: 20, input: false },
            { goodType: SHIP_GOOD, capacity: 20, input: false },
          ],
          produces: [PLANK, BENCH, HANDCART_GOOD, SHIP_GOOD],
          recipes: [
            { inputs: [{ goodType: WOOD, amount: 1 }], outputs: [{ goodType: PLANK, amount: 1 }], ticks: 20 },
            { inputs: [{ goodType: WOOD, amount: 2 }], outputs: [{ goodType: BENCH, amount: 1 }], ticks: 20 },
            { inputs: [], outputs: [{ goodType: HANDCART_GOOD, amount: 1 }], ticks: 20 },
            { inputs: [], outputs: [{ goodType: SHIP_GOOD, amount: 1 }], ticks: 20 },
          ],
        },
      ],
    }),
  );
}

function sim(map: TerrainMap = grassCellMap(MAP_CELLS, MAP_CELLS)): Simulation {
  return new Simulation({ seed: 5, content: yardContent(), map });
}

/** `waterRows` cell rows of open water along the map's top edge (or its bottom edge with `south`), land
 *  elsewhere. */
function shoreMap(waterRows: number, south = false): TerrainMap {
  const first = south ? MAP_CELLS - waterRows : 0;
  return cellMap((row) => row >= first && row < first + waterRows);
}

/** The off-shore map's water with an islet strip at {@link ISLET_ROW}, and a mainland strand up the west
 *  edge that reaches the islet's row across open water. */
function isletStrandMap(): TerrainMap {
  return cellMap(
    (row, col) =>
      row < OFF_SHORE_WATER_ROWS && col >= STRAND_COLS && !(row === ISLET_ROW && col >= ISLET_FROM_COL),
  );
}

/** Open water on continent 1 in the cells `water` names, land elsewhere; land nodes read continent 0. */
function cellMap(water: (row: number, col: number) => boolean): TerrainMap {
  const width = MAP_CELLS * 2;
  const height = MAP_CELLS * 2;
  const nodeTypes = new Array<number>(width * height);
  const waterContinents = new Array<number>(width * height);
  for (let hy = 0; hy < height; hy++) {
    for (let hx = 0; hx < width; hx++) {
      const t = water(hy >> 1, hx >> 1) ? WATER : GRASS;
      nodeTypes[hy * width + hx] = t;
      waterContinents[hy * width + hx] = t === WATER ? 1 : 0;
    }
  }
  return { resolution: 'half-cell', width, height, typeIds: nodeTypes, waterContinents };
}

function buildingAt(s: Simulation, buildingType: number, x: number, y: number, owner = P0): Entity {
  const e = s.world.create();
  s.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  s.world.add(e, Building, { ...standingHouse(s.content, buildingType, VIKING), built: ONE, level: 0 });
  s.world.add(e, Stockpile, { amounts: new Map() });
  s.world.add(e, Owner, { player: owner });
  return e;
}

function siteAt(s: Simulation, buildingType: number, x: number, y: number, owner = P0): Entity {
  const e = buildingAt(s, buildingType, x, y, owner);
  s.world.mut(e, Building).built = fx.fromInt(0);
  s.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  return e;
}

function carpenterAt(s: Simulation, x: number, y: number, workplace: Entity, owner = P0): Entity {
  const e = personAt(s, { x: fx.fromInt(x), y: fx.fromInt(y) }, CARPENTER, owner);
  s.world.add(e, JobAssignment, { workplace });
  return e;
}

function personAt(
  s: Simulation,
  at: { readonly x: Fixed; readonly y: Fixed },
  jobType: number,
  owner = P0,
): Entity {
  const e = s.world.create();
  s.world.add(e, Position, { x: at.x, y: at.y });
  addPerson(s.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  s.world.add(e, Owner, { player: owner });
  return e;
}

function anchorOf(s: Simulation, e: Entity): HalfCellNode {
  const p = s.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

function sitesOf(s: Simulation, buildingType: number): Entity[] {
  return [...s.world.query(Building, UnderConstruction)].filter(
    (e) => s.world.get(e, Building).buildingType === buildingType,
  );
}

/** Step until the worker's crew membership is gone, within the next plan or so. */
function stepUntilReleased(s: Simulation, worker: Entity, budget = 100): boolean {
  for (let i = 0; i < budget && s.world.has(worker, SiteAssignment); i++) s.step();
  return !s.world.has(worker, SiteAssignment);
}

function vehiclesOf(s: Simulation, vehicleType: number): Entity[] {
  return [...s.world.query(Vehicle)].filter((e) => s.world.get(e, Vehicle).vehicleType === vehicleType);
}

/** Narrow `worker`'s products to `goods`, as the player's product choice does. */
function craftOnly(s: Simulation, worker: Entity, goods: readonly number[]): void {
  setProductionGoods(s.world, ctxOf(s), { kind: 'setProductionGoods', entity: worker, goods: [...goods] });
}

/** A wainwright at the map's middle with its carpenter on the door and an HQ full of wood beside it, or
 *  at `storeAt`. */
function yardWorld(
  s: Simulation,
  select: readonly number[] = [HANDCART_GOOD],
  storeAt: { readonly x: number; readonly y: number } = { x: 6, y: 12 },
) {
  const shop = buildingAt(s, WAINWRIGHT, 12, 12);
  const store = buildingAt(s, HEADQUARTERS, storeAt.x, storeAt.y);
  s.world.mut(store, Stockpile).amounts.set(WOOD, 10);
  const worker = carpenterAt(s, 12, 13, shop);
  craftOnly(s, worker, select);
  return { shop, store, worker };
}

/** The cart yard `worker` opens on its first plans. */
function openedYard(s: Simulation, worker: Entity): Entity {
  for (let i = 0; i < CART_TURN_BUDGET_TICKS && !s.world.has(worker, SiteAssignment); i++) s.step();
  return s.world.get(worker, SiteAssignment).site;
}

function startedBench(s: Simulation, shop: Entity): boolean {
  return s.world.tryGet(shop, Production)?.cycles.some((c) => c.goodType === BENCH) === true;
}

/** A wainwright three cell rows above a sea along the map's bottom, its carpenter asked for a ship, after
 *  one plan; with `blocker`, a cart yard stands at that node from the start. */
function southShoreYard(blocker?: HalfCellNode) {
  const s = sim(shoreMap(MAP_CELLS / 2, true));
  const terrain = s.terrain;
  if (terrain === undefined) throw new Error('mapped sim');
  if (blocker !== undefined) {
    const yard = s.world.create();
    s.world.add(yard, Position, positionOfNode(blocker.hx, blocker.hy));
    s.world.add(yard, Building, { ...standingHouse(s.content, HANDCART_YARD, VIKING), built: ONE, level: 0 });
  }
  const shop = buildingAt(s, WAINWRIGHT, 12, MAP_CELLS / 2 - 3);
  const worker = carpenterAt(s, 12, MAP_CELLS / 2 - 2, shop);
  craftOnly(s, worker, [SHIP_GOOD]);
  plannerSystem(s.world, ctxOf(s));
  const [site] = sitesOf(s, SHIP_YARD);
  if (site === undefined) throw new Error('no ship yard opened');
  const here = anchorOf(s, worker);
  const shore = terrain.componentOf(terrain.nodeAt(here.hx, here.hy));
  const workPoint = vehicleSiteWorkPoint(s.world, ctxOf(s), terrain, site, shore);
  return { s, terrain, worker, site, at: anchorOf(s, site), shore, workPoint };
}

describe('the yard site search', () => {
  it('opens the site at the first admissible ring point of the work centre, inside the yard rings', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s);
    plannerSystem(s.world, ctxOf(s));
    const [site] = sitesOf(s, HANDCART_YARD);
    if (site === undefined) throw new Error('no yard site opened');
    const centre = anchorOf(s, shop);
    const at = anchorOf(s, site);
    expect(hexDistance(centre, at)).toBeLessThan(VEHICLE_SITE_RINGS);
    // The walk visits the rings in the original's order: ring 0 is the workshop's own node and every
    // ring-1 anchor keeps that node inside the yard's reserved margin, so ring 2's first point, two steps
    // north-west of the centre, takes the site.
    const [first] = [...hexagonRing(centre, 2)];
    expect(at).toEqual(first?.point);
    expect(s.world.get(worker, SiteAssignment)).toEqual({ site, pinned: false });
    expect(s.world.get(site, Owner).player).toBe(P0);
    expect(s.world.get(site, Building)).toMatchObject(standingHouse(s.content, HANDCART_YARD, VIKING));
  });

  it('reuses an unfinished yard of the owner inside the yard rings instead of opening another', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s);
    const centre = anchorOf(s, shop);
    const near = siteAt(s, HANDCART_YARD, 12 + 7, 12); // 14 hex steps east, inside r < 20
    expect(hexDistance(centre, anchorOf(s, near))).toBeLessThan(VEHICLE_SITE_RINGS);
    plannerSystem(s.world, ctxOf(s));
    expect(sitesOf(s, HANDCART_YARD)).toEqual([near]);
    expect(s.world.get(worker, SiteAssignment).site).toBe(near);
  });

  it('leaves an unfinished yard across the water to its own bank and opens one on the worker’s', () => {
    const s = sim(waterColumnMap(MAP_CELLS, MAP_CELLS, RIVER_COLUMN));
    const { shop, worker } = yardWorld(s);
    const across = siteAt(s, HANDCART_YARD, RIVER_COLUMN + 2, 12);
    expect(hexDistance(anchorOf(s, shop), anchorOf(s, across))).toBeLessThan(VEHICLE_SITE_RINGS);
    plannerSystem(s.world, ctxOf(s));
    const mine = s.world.get(worker, SiteAssignment).site;
    expect(mine).not.toBe(across);
    expect(sitesOf(s, HANDCART_YARD)).toHaveLength(2);
  });

  it('two workmates planned in one pass share the yard the first of them opened', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s);
    const mate = carpenterAt(s, 13, 13, shop);
    craftOnly(s, mate, [HANDCART_GOOD]);
    plannerSystem(s.world, ctxOf(s));
    const [site, ...others] = sitesOf(s, HANDCART_YARD);
    expect(others).toEqual([]);
    expect(s.world.get(worker, SiteAssignment).site).toBe(site);
    expect(s.world.get(mate, SiteAssignment).site).toBe(site);
  });

  it('leaves a yard past the yard rings, and another player’s yard, alone', () => {
    const s = sim(grassCellMap(2 * MAP_CELLS, MAP_CELLS));
    const { shop } = yardWorld(s);
    const centre = anchorOf(s, shop);
    const far = siteAt(s, HANDCART_YARD, 12 + 11, 12); // 22 hex steps east, past r < 20
    expect(hexDistance(centre, anchorOf(s, far))).toBeGreaterThanOrEqual(VEHICLE_SITE_RINGS);
    const rival = siteAt(s, HANDCART_YARD, 12, 12 + 4, P1);
    plannerSystem(s.world, ctxOf(s));
    const sites = sitesOf(s, HANDCART_YARD);
    expect(sites).toHaveLength(3);
    expect(sites).toContain(far);
    expect(sites).toContain(rival);
  });

  it('searches past the original rings when the ground around the workshop is taken', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const centre = anchorOf(s, shop);
    setBuildForbidden(s.world, terrain, centre, ORIGINAL_PLACEMENT_RINGS, true);
    plannerSystem(s.world, ctxOf(s));
    const [site] = sitesOf(s, HANDCART_YARD);
    if (site === undefined) throw new Error('no yard site opened');
    const distance = hexDistance(centre, anchorOf(s, site));
    expect(distance).toBeGreaterThanOrEqual(ORIGINAL_PLACEMENT_RINGS);
    expect(distance).toBeLessThan(VEHICLE_SITE_RINGS);
    expect(s.world.get(worker, SiteAssignment).site).toBe(site);
  });

  it('reports the yard occupied when a parked cart is all that stands in the one spot', () => {
    // A 2x2-cell map with the wainwright on its top-left node leaves exactly one anchor whose reserved
    // margin fits the map and misses the workshop.
    const s = sim(grassCellMap(2, 2));
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const shop = buildingAt(s, WAINWRIGHT, 0, 0);
    const centre = anchorOf(s, shop);
    const here = terrain.nodeAt(centre.hx, centre.hy);
    // Park a cart on each spot the search opens in turn: a parked cart is skipped where it stands, and
    // once nothing else fits the verdict names the cart rather than the ground.
    const taken: HalfCellNode[] = [];
    let verdict = findVehicleSite(s.world, ctxOf(s), terrain, HANDCART_YARD, VIKING, centre, here);
    while (verdict.kind === 'site' && taken.length < 8) {
      expect(taken).not.toContainEqual(verdict.node);
      taken.push(verdict.node);
      createVehicle(s.world, ctxOf(s), {
        vehicleType: HANDCART,
        x: verdict.node.hx,
        y: verdict.node.hy,
        tribe: VIKING,
      });
      verdict = findVehicleSite(s.world, ctxOf(s), terrain, HANDCART_YARD, VIKING, centre, here);
    }
    expect(taken.length).toBeGreaterThan(0);
    expect(verdict).toEqual({ kind: 'occupied' });
  });

  it('reports no site on ground too small for the yard, once, and skips the turn', () => {
    const s = sim(grassCellMap(2, 2));
    const shop = buildingAt(s, WAINWRIGHT, 1, 1);
    const worker = carpenterAt(s, 1, 1, shop);
    craftOnly(s, worker, [HANDCART_GOOD]);
    const refusals = () =>
      s.events
        .current()
        .flatMap((ev) => (ev.kind === 'vehicleSiteRefused' ? [`${ev.entity}:${ev.reason}`] : []));
    s.step();
    expect(refusals()).toEqual([`${worker}:notFound`]);
    s.step();
    expect(refusals()).toEqual([]);
    expect(sitesOf(s, HANDCART_YARD)).toEqual([]);
    expect(s.world.has(worker, SiteAssignment)).toBe(false);
  });

  it('lands a ship yard on the water beside the shipyard with its work point on the worker’s shore', () => {
    const s = sim(shoreMap(MAP_CELLS / 2));
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const shop = buildingAt(s, WAINWRIGHT, 12, 13); // two cell rows below the shore
    const worker = carpenterAt(s, 12, 14, shop);
    craftOnly(s, worker, [SHIP_GOOD]);
    plannerSystem(s.world, ctxOf(s));
    const [site] = sitesOf(s, SHIP_YARD);
    if (site === undefined) throw new Error('no ship yard opened');
    const at = anchorOf(s, site);
    expect(terrain.isWalkable(terrain.nodeAt(at.hx, at.hy))).toBe(false);
    expect(hexDistance(anchorOf(s, shop), at)).toBeLessThan(SHIP_SITE_RINGS);
    // The hull's last row lies against the shore, and the builder works it from the land.
    expect(terrain.isWalkable(terrain.nodeAt(at.hx, at.hy + 2))).toBe(false);
    expect(terrain.isWalkable(terrain.nodeAt(at.hx, at.hy + 3))).toBe(true);
    const workerNode = terrain.nodeAt(anchorOf(s, worker).hx, anchorOf(s, worker).hy);
    const workPoint = vehicleSiteWorkPoint(s.world, ctxOf(s), terrain, site, terrain.componentOf(workerNode));
    expect(workPoint === null ? false : terrain.isWalkable(workPoint)).toBe(true);
  });

  it('lands a ship yard on a shore with the water to its south, worked from its work area', () => {
    const opened = southShoreYard();
    const { s, terrain, at, shore, workPoint } = opened;
    // The door, south of the hull, lies in the sea; the ring's first cell on the worker's land is worked.
    expect(terrain.isWater(terrain.nodeAt(at.hx - 2, at.hy + 3))).toBe(true);
    const firstOnShore = SHIP_WORK_AREA.map((cell) =>
      terrain.nodeAt(at.hx + footprintCellDx(at.hy, cell), at.hy + cell.dy),
    ).find((node) => terrain.componentOf(node) === shore);
    expect(workPoint).toBe(firstOnShore);
    expect(s.world.get(opened.worker, SiteAssignment).site).toBe(opened.site);

    // A cart yard standing on that cell from the start moves the work point on to the next free one.
    if (workPoint === null) throw new Error('no work point');
    const blocked = southShoreYard({ hx: terrain.xOf(workPoint), hy: terrain.yOf(workPoint) });
    expect(blocked.at).toEqual(at);
    expect(blocked.workPoint).not.toBeNull();
    expect(blocked.workPoint).not.toBe(workPoint);
    expect(blocked.workPoint === null ? null : terrain.componentOf(blocked.workPoint)).toBe(shore);
  });

  it('refuses the ship once for the whole crew, which then skips it unsearched', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [SHIP_GOOD]);
    const mate = carpenterAt(s, 13, 13, shop);
    craftOnly(s, mate, [SHIP_GOOD]);
    const refusals = () => s.events.current().filter((ev) => ev.kind === 'vehicleSiteRefused').length;
    s.step();
    expect(refusals()).toBe(1);
    expect(s.world.get(shop, VehicleYardRefusals).entries.map((entry) => entry.houseType)).toEqual([
      SHIP_YARD,
    ]);
    s.step();
    expect(refusals()).toBe(0);
    expect(s.world.has(worker, SiteAssignment) || s.world.has(mate, SiteAssignment)).toBe(false);
  });

  it('searches again once the refusal lapses, and sheds it when the crew stops making vehicles', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [SHIP_GOOD]);
    const refused = () => s.events.current().some((ev) => ev.kind === 'vehicleSiteRefused');
    s.step();
    expect(refused()).toBe(true);
    let again = false;
    for (let i = 0; i <= UNREACHABLE_GOAL_MEMO_TICKS && !again; i++) {
      s.step();
      again = refused();
    }
    expect(again).toBe(true);
    craftOnly(s, worker, [PLANK]);
    for (let i = 0; i <= 2 * UNREACHABLE_GOAL_MEMO_TICKS && s.world.has(shop, VehicleYardRefusals); i++)
      s.step();
    expect(s.world.has(shop, VehicleYardRefusals)).toBe(false);
  });

  it('still opens the cart yard of a shipyard whose ship found no water', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [SHIP_GOOD]);
    s.step();
    craftOnly(s, worker, [SHIP_GOOD, HANDCART_GOOD]);
    for (let i = 0; i < CART_TURN_BUDGET_TICKS && sitesOf(s, HANDCART_YARD).length === 0; i++) s.step();
    expect(s.world.get(shop, VehicleYardRefusals).entries.map((entry) => entry.houseType)).toEqual([
      SHIP_YARD,
    ]);
    expect(sitesOf(s, HANDCART_YARD)).toHaveLength(1);
  });

  it('skips the ship turn of a shipyard with no water in reach and makes its planks', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [SHIP_GOOD, PLANK]);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 5);
    s.world.mut(worker, SettlerProgress).experience.set(WOOD_TRACK, PLANK_GATE_RAW_XP); // planks are earned
    s.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 4, y: 4, tribe: VIKING, owner: P0 }); // and unlocked
    let plankStarted = false;
    for (let i = 0; i < PLANK_START_BUDGET_TICKS && !plankStarted; i++) {
      s.step();
      plankStarted = s.world.tryGet(shop, Production)?.cycles.some((c) => c.goodType === PLANK) === true;
    }
    expect(plankStarted).toBe(true);
    expect(sitesOf(s, SHIP_YARD)).toEqual([]);
  });

  it('finishes its running batch before it walks out for the vehicle turn after it', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [PLANK, HANDCART_GOOD]);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 5);
    s.world.mut(worker, SettlerProgress).experience.set(WOOD_TRACK, PLANK_GATE_RAW_XP);
    s.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 4, y: 4, tribe: VIKING, owner: P0 });
    const plankRuns = () =>
      s.world.tryGet(shop, Production)?.cycles.some((c) => c.goodType === PLANK) === true;
    for (let i = 0; i < PLANK_START_BUDGET_TICKS && !plankRuns(); i++) s.step();
    expect(plankRuns()).toBe(true);
    for (let i = 0; i < PLANK_START_BUDGET_TICKS && plankRuns(); i++) {
      s.step();
      expect(s.world.has(worker, SiteAssignment)).toBe(false);
    }
    expect(s.world.get(shop, Stockpile).amounts.get(PLANK)).toBe(1);
  });
});

describe('a yard site’s ground plot', () => {
  it('lays a foundation under a house, none under a cart or a ship', () => {
    const s = sim();
    const cart = siteAt(s, HANDCART_YARD, 4, 4);
    const ship = siteAt(s, SHIP_YARD, 12, 4);
    const house = siteAt(s, WAINWRIGHT, 18, 12);
    const foundations = new Map(s.constructionPlots().map((plot) => [plot.ref, plot.foundation]));
    expect(foundations.get(cart)).toBe(false);
    expect(foundations.get(ship)).toBe(false);
    expect(foundations.get(house)).toBe(true);
  });
});

describe('building the vehicle', () => {
  it('pins no builder to a yard on the player’s order, though it pins one to a house site', () => {
    const s = sim();
    const yard = siteAt(s, HANDCART_YARD, 4, 4);
    const house = siteAt(s, WAINWRIGHT, 18, 12);
    const builder = personAt(s, { x: fx.fromInt(10), y: fx.fromInt(10) }, BUILDER);
    s.enqueue(playerCommand(P0, { kind: 'assignBuilder', entity: builder, site: yard }));
    s.step();
    // The drive may crew the open house on its own, never the yard, and the order pinned nothing.
    expect(s.world.tryGet(builder, SiteAssignment)?.site).not.toBe(yard);
    expect(s.world.tryGet(builder, SiteAssignment)?.pinned ?? false).toBe(false);
    s.enqueue(playerCommand(P0, { kind: 'assignBuilder', entity: builder, site: house }));
    s.step();
    expect(s.world.get(builder, SiteAssignment)).toEqual({ site: house, pinned: true });
  });

  it('fetches the bill through the site, launches the cart on it, and never shelves the good', () => {
    const s = sim();
    const { shop, store, worker } = yardWorld(s);
    let ticks = 0;
    let shelved = 0;
    while (vehiclesOf(s, HANDCART).length === 0 && ticks < BUILD_BUDGET_TICKS) {
      s.step();
      ticks++;
      shelved = Math.max(shelved, s.world.get(shop, Stockpile).amounts.get(HANDCART_GOOD) ?? 0);
    }
    const [cart] = vehiclesOf(s, HANDCART);
    if (cart === undefined) throw new Error(`no handcart after ${ticks} ticks`);
    expect(shelved).toBe(0);
    expect(sitesOf(s, HANDCART_YARD)).toEqual([]); // the site left with the launch
    expect(s.world.get(cart, Owner).player).toBe(P0);
    expect(s.world.get(cart, Vehicle)).toMatchObject({ vehicleType: HANDCART, tribe: VIKING });
    // The two wood went into the cart, from the HQ, through the site: nothing else consumed wood.
    expect(s.world.get(store, Stockpile).amounts.get(WOOD)).toBe(10 - HANDCART_WOOD);
    expect(s.world.get(shop, Stockpile).amounts.get(WOOD) ?? 0).toBe(0);
    // With carts the only product picked, the next turn is a cart again: a fresh site opens and the
    // worker crews it, so the joinery keeps turning out carts.
    for (let i = 0; i < 20 && sitesOf(s, HANDCART_YARD).length === 0; i++) s.step();
    const [next] = sitesOf(s, HANDCART_YARD);
    expect(next).toBeDefined();
    expect(s.world.get(worker, SiteAssignment).site).toBe(next);
    expect(s.checkInvariants()).toEqual([]);
  });

  it('lets go of a worker posted at the yard as the vehicle is launched', () => {
    const s = sim();
    const { worker } = yardWorld(s);
    for (let i = 0; i < BUILD_BUDGET_TICKS && sitesOf(s, HANDCART_YARD).length === 0; i++) s.step();
    const [yard] = sitesOf(s, HANDCART_YARD);
    if (yard === undefined) throw new Error('no yard opened');
    const hauler = personAt(s, { x: fx.fromInt(10), y: fx.fromInt(10) }, CIVILIAN);
    s.world.add(hauler, JobAssignment, { workplace: yard });

    for (let i = 0; i < BUILD_BUDGET_TICKS && vehiclesOf(s, HANDCART).length === 0; i++) s.step();

    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(s.world.has(hauler, JobAssignment)).toBe(false);
    expect(s.world.has(worker, JobAssignment)).toBe(true); // the workshop's own crew keeps its post
  });

  /** The yard world on `map`, its store at `storeAt`, with a ship site anchored off the shore and its crew
   *  asked for a ship, and the lands the site's perimeter borders. */
  function offShoreShip(map: TerrainMap, storeAt?: { readonly x: number; readonly y: number }) {
    const s = sim(map);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const { store, worker } = yardWorld(s, [SHIP_GOOD], storeAt);
    const site = siteAt(s, SHIP_YARD, 12, OFF_SHORE_ANCHOR_ROW);
    const here = anchorOf(s, worker);
    const blocked = dynamicBlockOverlay(s.world, ctxOf(s), terrain);
    const perimeter = constructionWorkCells(s.world, ctxOf(s), terrain, site, blocked);
    return {
      s,
      store,
      worker,
      site,
      crewLand: terrain.componentOf(terrain.nodeAt(here.hx, here.hy)),
      perimeterLands: perimeter.map((cell) => terrain.componentOf(cell)),
    };
  }

  /** The crew raises the off-shore `site` from the store's wood within the build budget. */
  function expectRaised({ s, store, worker, site }: ReturnType<typeof offShoreShip>): void {
    const stocked = s.world.get(store, Stockpile).amounts.get(WOOD) ?? 0;
    const raised = () => s.world.get(site, UnderConstruction).labor > 0;
    for (let i = 0; i < BUILD_BUDGET_TICKS && !raised(); i++) s.step();
    expect(raised()).toBe(true);
    expect(s.world.get(worker, SiteAssignment).site).toBe(site);
    expect(s.world.get(store, Stockpile).amounts.get(WOOD)).toBeLessThan(stocked);
    expect(s.world.verifyCaches()).toEqual([]);
  }

  it('takes a ship’s bill where its crew stands when the hull touches no land, and raises it', () => {
    const ship = offShoreShip(shoreMap(OFF_SHORE_WATER_ROWS));
    expect(ship.perimeterLands).toEqual([]);
    expectRaised(ship);
  });

  it('takes a ship’s bill on its crew’s shore when the hull borders only an islet nearer the store', () => {
    // The store stands on the strand at the islet's row, so the islet's stands lie nearer it than the
    // crew's own.
    const ship = offShoreShip(isletStrandMap(), { x: STRAND_COLS / 2, y: ISLET_ROW });
    expect(ship.perimeterLands.length).toBeGreaterThan(0);
    expect(ship.perimeterLands).not.toContain(ship.crewLand);
    expectRaised(ship);
  });

  it('moors a ship launched nearer an islet on its crew’s shore, where a settler there boards it', () => {
    const ship = offShoreShip(isletStrandMap(), { x: STRAND_COLS / 2, y: ISLET_ROW });
    const { s, worker, crewLand } = ship;
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    expect(ship.perimeterLands).not.toContain(crewLand); // the islet is the land nearest the hull
    for (let i = 0; i < BUILD_BUDGET_TICKS && vehiclesOf(s, SHIP_SMALL).length === 0; i++) s.step();
    const [launched] = vehiclesOf(s, SHIP_SMALL);
    if (launched === undefined) throw new Error('no ship launched');
    const { moored, mooring } = s.world.get(launched, Vehicle);
    if (mooring === null) throw new Error('ship launched at sea');
    expect(moored).toBe(true);
    expect(terrain.componentOf(terrain.nodeAt(mooring.hx, mooring.hy))).toBe(crewLand);
    const passenger = personAt(s, s.world.get(worker, Position), CIVILIAN);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: passenger, vehicle: launched }));
    const aboard = () =>
      s.world.get(launched, Vehicle).passengers.some((seat) => seat?.entity === passenger && seat.inside);
    for (let i = 0; i < BOARD_BUDGET_TICKS && !aboard(); i++) s.step();
    expect(aboard()).toBe(true);
  });

  it('builds from the workshop’s own wood before the store’s, though wood is the workshop’s recipe input', () => {
    const s = sim();
    const { shop, store } = yardWorld(s);
    const shelved = HANDCART_WOOD + 3;
    s.world.mut(shop, Stockpile).amounts.set(WOOD, shelved);
    for (let i = 0; i < BUILD_BUDGET_TICKS && vehiclesOf(s, HANDCART).length === 0; i++) s.step();
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(s.world.get(shop, Stockpile).amounts.get(WOOD)).toBe(shelved - HANDCART_WOOD);
    expect(s.world.get(store, Stockpile).amounts.get(WOOD)).toBe(10);
  });

  it('stands a yard house a map places finished as its cart, and one placed unfinished as a yard', () => {
    const s = sim();
    const place = {
      kind: 'placeBuilding',
      ...placing(s.content, HANDCART_YARD, VIKING),
      owner: P0,
      force: true,
    } as const;
    s.enqueueSetup({ ...place, x: 8, y: 8, missionId: 7 });
    s.enqueueSetup({ ...place, x: 30, y: 30, underConstruction: true });
    s.step();
    const [cart] = vehiclesOf(s, HANDCART);
    if (cart === undefined) throw new Error('the finished yard house stood no cart');
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(anchorOf(s, cart)).toEqual({ hx: 8, hy: 8 });
    expect(s.world.get(cart, Owner).player).toBe(P0);
    expect(s.world.get(cart, Vehicle)).toMatchObject({ vehicleType: HANDCART, tribe: VIKING });
    expect(s.world.has(cart, MissionObjectId)).toBe(false);
    expect(sitesOf(s, HANDCART_YARD).map((e) => anchorOf(s, e))).toEqual([{ hx: 30, hy: 30 }]);
    expect([...s.world.query(Building)].filter((e) => !s.world.has(e, UnderConstruction))).toEqual([]);
  });

  it('spends no open paper on a vehicle house, and a paper naming one stands its cart', () => {
    const s = sim();
    const open: Paper = { kind: 'placeAny', param: 0 };
    const named: Paper = { kind: 'placeHouse', param: HANDCART_YARD };
    s.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: P0, tribes: [VIKING] });
    s.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIAN, x: 8, y: 8, tribe: VIKING, owner: P0 });
    s.enqueueSetup({ kind: 'grantPaper', player: P0, paper: open });
    s.enqueueSetup({ kind: 'grantPaper', player: P0, paper: named });
    s.step();
    const command = {
      kind: 'placeBuilding',
      ...placing(s.content, HANDCART_YARD, VIKING),
      x: 14,
      y: 14,
    } as const;
    s.enqueue(playerCommand(P0, { ...command, paper: open }));
    s.step();
    expect(vehiclesOf(s, HANDCART)).toEqual([]);
    expect(s.papers(P0)).toEqual([open, named]);
    s.enqueue(playerCommand(P0, { ...command, paper: named }));
    s.step();
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(s.papers(P0)).toEqual([open]);
  });

  it('alternates: the cart turn follows a plank start and the rotation moves past it once built', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [PLANK, HANDCART_GOOD]);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 5);
    s.world.mut(worker, SettlerProgress).experience.set(WOOD_TRACK, PLANK_GATE_RAW_XP); // planks are earned
    s.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 4, y: 4, tribe: VIKING, owner: P0 }); // and unlocked
    let ticks = 0;
    let plankStarted = false;
    while (vehiclesOf(s, HANDCART).length === 0 && ticks < BUILD_BUDGET_TICKS) {
      s.step();
      ticks++;
      plankStarted ||= s.world.tryGet(shop, Production)?.cycles.some((c) => c.goodType === PLANK) === true;
    }
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(plankStarted).toBe(true); // the plank turn came first, and its batch waits for the operator
    expect(stepUntilReleased(s, worker)).toBe(true);
    expect(s.world.get(worker, ProductionCounters).cursor).toBe(0); // past the cart, back to the plank
  });

  it('finishes a cart begun while the bench had no wood, though the last one reaches the shelf', () => {
    const s = sim();
    const { shop, store, worker } = yardWorld(s, [BENCH, HANDCART_GOOD]);
    setProductionCount(s.world, ctxOf(s), {
      kind: 'setProductionCount',
      entity: worker,
      goodType: HANDCART_GOOD,
      count: 1,
    });
    const site = openedYard(s, worker);
    // The bill is paid and the bench's first wood is the last there is: it waits for its second for good.
    s.world.mut(store, Stockpile).amounts.set(WOOD, 0);
    s.world.mut(site, Stockpile).amounts.set(WOOD, HANDCART_WOOD);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 1);
    for (let i = 0; i < BUILD_BUDGET_TICKS && vehiclesOf(s, HANDCART).length === 0; i++) s.step();
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(stepUntilReleased(s, worker)).toBe(true);
    // The one cart ordered is counted off, though the bench stood first in the rotation.
    expect(productionCountOf(s.world.get(worker, ProductionCounters), HANDCART_GOOD)).toBe(0);
    expect(sitesOf(s, HANDCART_YARD)).toEqual([]);
  });

  it('takes the cart turn when the bench waits for a second wood no store holds', () => {
    const s = sim();
    const { shop, store, worker } = yardWorld(s, [BENCH, HANDCART_GOOD]);
    s.world.mut(store, Stockpile).amounts.set(WOOD, 0);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 1);
    const site = openedYard(s, worker);
    for (let i = 0; i < BUILD_BUDGET_TICKS && !s.world.get(site, Stockpile).amounts.get(WOOD); i++) s.step();
    expect(s.world.get(site, Stockpile).amounts.get(WOOD)).toBe(1); // the shelf's one wood went into it
  });

  it('finishes the cart first when the player lets the worker make a product ahead of it', () => {
    const s = sim();
    const { shop, worker } = yardWorld(s, [HANDCART_GOOD]);
    openedYard(s, worker);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 2);
    craftOnly(s, worker, [BENCH, HANDCART_GOOD]);
    let benchFirst = false;
    for (let i = 0; i < BUILD_BUDGET_TICKS && vehiclesOf(s, HANDCART).length === 0; i++) {
      s.step();
      benchFirst ||= startedBench(s, shop);
    }
    expect(vehiclesOf(s, HANDCART)).toHaveLength(1);
    expect(benchFirst).toBe(false);
  });

  it('leaves the cart once the player stops it', () => {
    const s = sim();
    const { shop, store, worker } = yardWorld(s, [HANDCART_GOOD]);
    const site = openedYard(s, worker);
    s.world.mut(store, Stockpile).amounts.set(WOOD, 0);
    s.world.mut(site, Stockpile).amounts.set(WOOD, HANDCART_WOOD);
    s.world.mut(shop, Stockpile).amounts.set(WOOD, 2);
    craftOnly(s, worker, [BENCH]);
    for (let i = 0; i < BUILD_BUDGET_TICKS && !startedBench(s, shop); i++) s.step();
    expect(startedBench(s, shop)).toBe(true);
    expect(s.world.get(site, UnderConstruction).labor).toBe(fx.fromInt(0));
  });
});
