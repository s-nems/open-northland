import { describe, expect, it } from 'vitest';
import {
  DeliveryFlag,
  KilledBy,
  MoveGoal,
  Palisade,
  PalisadeBlocking,
  Position,
  SiteAssignment,
  Stockpile,
  setStockAmount,
  UnderConstruction,
  WorkFlag,
} from '../../../src/components/index.js';
import {
  type Entity,
  nodeOfPosition,
  positionOfNode,
  type ScriptLandscapeType,
  Simulation,
} from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { placeCarcass } from '../../../src/systems/economy/carcasses.js';
import { advanceConstructionLabor, constructionSystem } from '../../../src/systems/economy/construction.js';
import { claimSite } from '../../../src/systems/economy/site-claim.js';
import { dynamicBlockOverlay, vehicleFootprintNodes } from '../../../src/systems/footprint/index.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import { fighterAt } from '../conflict/engagement/support.js';

const VIKING = 1;
const WOODCUTTER = 1;
const OWNER = 0;
const WOOD = 5;
const MEAT = 21;
const SKIN_ATOMIC = 33;
const CATAPULT = 5;
const WIDTH = 24;
const HEIGHT = 20;

const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: {
    maxHitpoints: 100,
    repairPerStrike: 3,
    construction: [{ goodType: WOOD, amount: 1 }],
  },
};

function fresh(): { sim: Simulation; terrain: TerrainGraph } {
  const base = grassNodeMap(WIDTH, HEIGHT);
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    map: { ...base, landscapes: { types: [WALL], placements: [] } },
  });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('expected a mapped simulation');
  return { sim, terrain };
}

function placeWall(sim: Simulation, hx: number, hy: number, underConstruction = false): void {
  sim.enqueueSetup({
    kind: 'placePalisade',
    gfxIndex: WALL.typeId,
    x: hx,
    y: hy,
    tribe: VIKING,
    owner: OWNER,
    ...(underConstruction ? { underConstruction: true } : {}),
  });
}

function siteAt(sim: Simulation, hx: number, hy: number): Entity {
  const centre = positionOfNode(hx, hy);
  for (const e of sim.world.query(Palisade, UnderConstruction, Position)) {
    const p = sim.world.get(e, Position);
    if (p.x === centre.x && p.y === centre.y) return e;
  }
  throw new Error(`expected a wall site at ${hx},${hy}`);
}

/** Deliver the site's wood and land its one strike from a claim holder. */
function hammer(sim: Simulation, site: Entity, wood = 1): void {
  setStockAmount(sim.world, site, WOOD, wood);
  const builder = sim.world.create();
  sim.world.add(builder, SiteAssignment, { site, pinned: false });
  claimSite(sim.world, site, builder);
  expect(advanceConstructionLabor(sim.world, ctxOf(sim), site, builder)).toBe(true);
}

function nodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
  const p = sim.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

function standing(sim: Simulation, hx: number, hy: number): Entity {
  const e = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: OWNER });
  sim.world.add(e, Position, positionOfNode(hx, hy));
  return e;
}

describe('a wall site that rises', () => {
  it('pushes an idle occupant off its body and stands', () => {
    const { sim, terrain } = fresh();
    placeWall(sim, 6, 6, true);
    sim.step();
    const site = siteAt(sim, 6, 6);
    const idler = standing(sim, 6, 6);

    hammer(sim, site);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(site, PalisadeBlocking)).toBe(true);
    const landed = nodeOf(sim, idler);
    expect(
      dynamicBlockOverlay(sim.world, ctxOf(sim), terrain).has(terrain.nodeAt(landed.hx, landed.hy)),
    ).toBe(false);
  });

  it('moves the loose goods and the work flag it would bury', () => {
    const { sim, terrain } = fresh();
    const gatherer = standing(sim, 2, 2);
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: gatherer, x: 6, y: 6 });
    sim.enqueueSetup({ kind: 'dropGood', good: WOOD, x: 6, y: 6, amount: 2 });
    sim.step();
    const flag = sim.world.get(gatherer, WorkFlag).flag;
    expect(nodeOf(sim, flag)).toEqual({ hx: 6, hy: 6 });
    placeWall(sim, 6, 6, true);
    sim.step();
    const site = siteAt(sim, 6, 6);

    hammer(sim, site);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(site, PalisadeBlocking)).toBe(true);
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    const piles = [...sim.world.query(Stockpile, Position)].filter(
      (e) => !sim.world.has(e, Palisade) && (sim.world.get(e, Stockpile).amounts.get(WOOD) ?? 0) > 0,
    );
    expect(piles).toHaveLength(1);
    expect(sim.world.has(flag, DeliveryFlag)).toBe(true);
    for (const e of [...piles, flag]) {
      const at = nodeOf(sim, e);
      expect(blocked.has(terrain.nodeAt(at.hx, at.hy)), `entity ${e}`).toBe(false);
    }
  });

  it('moves the catapult parked on its cell and the carcass it was ordered over', () => {
    const { sim, terrain } = fresh();
    const hunter = standing(sim, 2, 2);
    placeCarcass(sim.world, sim.content, 6, 6, {
      resource: { goodType: MEAT, remaining: 2, harvestAtomic: SKIN_ATOMIC },
      layers: [],
      killedBy: hunter,
    });
    placeWall(sim, 6, 6, true);
    sim.step();
    const site = siteAt(sim, 6, 6);
    // A site is open ground until it stands, so a vehicle may stop on it.
    const catapult = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: CATAPULT,
      x: 6,
      y: 6,
      tribe: VIKING,
      owner: OWNER,
    });
    if (catapult === null) throw new Error('setup: no catapult in the content');

    hammer(sim, site);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(site, PalisadeBlocking)).toBe(true);
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    const disc = vehicleFootprintNodes(sim.world, sim.content, terrain, catapult);
    expect(disc.filter((node) => blocked.has(node))).toEqual([]);
    const carcasses = [...sim.world.query(KilledBy, Position)].map((e) => nodeOf(sim, e));
    expect(carcasses).toHaveLength(1);
    expect(carcasses).not.toContainEqual({ hx: 6, hy: 6 });
  });

  it('moves the catapult it seals in to free ground on that side of the line', () => {
    const { sim, terrain } = fresh();
    // The line runs along row 9 to the site and on along row 10; two posts south of it leave gaps only a
    // man passes, so the catapult between them has its last way out north past the site.
    const site = { hx: 12, hy: 10 };
    for (let hx = 0; hx < WIDTH; hx++) if (hx !== site.hx) placeWall(sim, hx, hx < site.hx ? 9 : 10);
    placeWall(sim, 10, 13);
    placeWall(sim, 13, 13);
    placeWall(sim, site.hx, site.hy, true);
    sim.step();
    const catapult = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: CATAPULT,
      x: 12,
      y: 12,
      tribe: VIKING,
      owner: OWNER,
    });
    if (catapult === null) throw new Error('setup: no catapult in the content');
    // Men on the near ground, so free ground past the line lies nearer than any on this side.
    for (const hy of [12, 14, 16]) for (let hx = 5; hx <= 19; hx += 2) standing(sim, hx, hy);

    hammer(sim, siteAt(sim, site.hx, site.hy));
    constructionSystem(sim.world, ctxOf(sim));
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    const disc = vehicleFootprintNodes(sim.world, sim.content, terrain, catapult);
    expect(disc.filter((node) => blocked.has(node))).toEqual([]);
    expect(nodeOf(sim, catapult)).not.toEqual({ hx: 12, hy: 12 });
    expect(nodeOf(sim, catapult).hy).toBeGreaterThan(site.hy);
  });

  it('waits out a traveller crossing its cells, then stands', () => {
    const { sim, terrain } = fresh();
    placeWall(sim, 6, 6, true);
    sim.step();
    const site = siteAt(sim, 6, 6);
    const walker = standing(sim, 6, 6);
    sim.world.add(walker, MoveGoal, { cell: terrain.nodeAt(2, 2) });

    hammer(sim, site);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(site, UnderConstruction)).toBe(true);
    expect(nodeOf(sim, walker)).toEqual({ hx: 6, hy: 6 });

    sim.world.remove(walker, MoveGoal);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(site, UnderConstruction)).toBe(false);
  });
});
