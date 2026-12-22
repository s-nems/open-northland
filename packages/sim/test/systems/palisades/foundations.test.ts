import { parseContentSet, type WallJoint } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  GateControl,
  Health,
  Owner,
  Palisade,
  PalisadeBlocking,
  Position,
  SiteAssignment,
  Stockpile,
  setStockAmount,
  UnderConstruction,
  WallFoundation,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  fx,
  ONE,
  positionOfNode,
  restoreSimulation,
  type ScriptLandscapeType,
  Simulation,
} from '../../../src/index.js';
import { advanceConstructionLabor, constructionSystem } from '../../../src/systems/economy/construction.js';
import { claimSite } from '../../../src/systems/economy/site-claim.js';
import { dynamicBlockOverlay } from '../../../src/systems/footprint/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const VIKING = 1;
const HUMAN = 0;
const FOE = 1;
const STONE = 1;
const WOOD = 2;
const IDLE = 0;
const BUILDER = 7;
const BUILD_HOUSE_ATOMIC = 39;
const BUILD_WALL_ATOMIC = 42;
const STORE = 1;
const HOUSE = 2;
const GRASS = 0;
const ROW = 6;
const WALL_ROW = ROW;
const MAP_WIDTH = 64;
const MAP_HEIGHT = 12;
const ZERO = fx.fromInt(0);

const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [],
  groups: [],
  wall: {
    maxHitpoints: 100,
    repairPerStrike: 3,
    construction: [{ goodType: WOOD, amount: 1 }],
  },
};

const GATE_POSTS: ScriptLandscapeType['walk'] = [
  { dx: -2, dy: 0 },
  { dx: 2, dy: 0 },
];

const GATE_MAX_HITPOINTS = 100;
const GATE_WALL = {
  maxHitpoints: GATE_MAX_HITPOINTS,
  repairPerStrike: 1,
  construction: [{ goodType: WOOD, amount: 1 }],
};

const CLOSED_GATE: ScriptLandscapeType = {
  typeId: 696,
  walk: [...GATE_POSTS, { dx: -1, dy: 0 }, { dx: 0, dy: 0 }, { dx: 1, dy: 0 }],
  build: [],
  groups: [],
  wall: { ...GATE_WALL, gate: { open: false, counterpartGfxIndex: 700 } },
};

/** An open gate's body is its two posts alone. */
const OPEN_GATE: ScriptLandscapeType = {
  ...CLOSED_GATE,
  typeId: 700,
  walk: GATE_POSTS,
  wall: { ...GATE_WALL, gate: { open: true, counterpartGfxIndex: 696 } },
};

const PIECE_JOINTS: readonly WallJoint[] = [
  { q: -6, r: 0, line: 'h', toward: -1 },
  { q: 6, r: 0, line: 'h', toward: 1 },
];
const STONE_WALL_RECORD = {
  maxHitpoints: 400,
  repairPerStrike: 4,
  construction: [{ goodType: STONE, amount: 2 }],
};
const STONE_PIECE: ScriptLandscapeType = {
  typeId: 901,
  walk: [
    { dx: -2, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
    { dx: 2, dy: 0 },
  ],
  build: [],
  groups: [],
  wall: { ...STONE_WALL_RECORD, joints: PIECE_JOINTS },
};
const STONE_GATE_WALL = { ...STONE_WALL_RECORD, joints: PIECE_JOINTS };
const STONE_GATE_CLOSED: ScriptLandscapeType = {
  typeId: 902,
  walk: [
    { dx: -2, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
    { dx: 2, dy: 0 },
  ],
  build: [],
  groups: [],
  wall: { ...STONE_GATE_WALL, gate: { open: false, counterpartGfxIndex: 903 } },
};
const STONE_GATE_OPEN: ScriptLandscapeType = {
  ...STONE_GATE_CLOSED,
  typeId: 903,
  walk: GATE_POSTS,
  wall: { ...STONE_GATE_WALL, gate: { open: true, counterpartGfxIndex: 902 } },
};

function builderContent() {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
      ],
      jobs: [
        { typeId: IDLE, id: 'idle' },
        { typeId: BUILDER, id: 'builder', allowedAtomics: [BUILD_HOUSE_ATOMIC, BUILD_WALL_ATOMIC] },
      ],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        {
          typeId: STORE,
          id: 'headquarters',
          kind: 'storage',
          stock: [
            { goodType: STONE, capacity: 10 },
            { goodType: WOOD, capacity: 10 },
          ],
        },
        {
          typeId: HOUSE,
          id: 'home_small',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: STONE, amount: 1 }],
        },
      ],
    }),
  );
}

function foundationSim() {
  const map = {
    ...grassNodeMap(MAP_WIDTH, MAP_HEIGHT),
    landscapes: {
      types: [WALL, CLOSED_GATE, OPEN_GATE, STONE_PIECE, STONE_GATE_CLOSED, STONE_GATE_OPEN],
      placements: [],
    },
  };
  const sim = new Simulation({ seed: 7, content: builderContent(), map });
  return { sim, map };
}

function buildingAt(sim: Simulation, buildingType: number, hx: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, buildingType, VIKING),
    built: ONE,
    level: 0,
  });
  sim.world.add(e, Stockpile, {
    amounts: new Map([
      [STONE, 5],
      [WOOD, 5],
    ]),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

function builderAt(sim: Simulation, hx: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: BUILDER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

function enemyAt(sim: Simulation, hx: number, hy = ROW): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: IDLE,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: FOE });
  sim.world.add(e, Health, { hitpoints: 100, max: 100 });
  return e;
}

function placeWall(
  sim: Simulation,
  hx: number,
  gfxIndex: number = WALL.typeId,
  options: { underConstruction?: boolean; owner?: number | null; hy?: number } = {},
): Entity {
  const before = new Set(sim.world.query(Palisade));
  const owner = options.owner === undefined ? HUMAN : options.owner;
  sim.enqueueSetup({
    kind: 'placePalisade',
    gfxIndex,
    x: hx,
    y: options.hy ?? WALL_ROW,
    tribe: VIKING,
    ...(owner === null ? {} : { owner }),
    ...(options.underConstruction === true ? { underConstruction: true } : {}),
  });
  sim.step();
  const placed = [...sim.world.query(Palisade)].find((e) => !before.has(e));
  if (placed === undefined) throw new Error(`setup: wall at ${hx} refused`);
  return placed;
}

function palisadesAt(sim: Simulation, hx: number, hy = WALL_ROW): Entity[] {
  const centre = positionOfNode(hx, hy);
  return [...sim.world.query(Palisade, Position)].filter((e) => {
    const p = sim.world.get(e, Position);
    return p.x === centre.x && p.y === centre.y;
  });
}

function foundationAt(sim: Simulation, hx: number, hy = WALL_ROW): Entity {
  const found = palisadesAt(sim, hx, hy).find((e) => sim.world.has(e, WallFoundation));
  if (found === undefined) throw new Error(`expected a wall foundation at ${hx},${hy}`);
  return found;
}

function strikeOnce(sim: Simulation, site: Entity): Entity {
  setStockAmount(sim.world, site, WOOD, 1);
  const claimant = sim.world.create();
  sim.world.add(claimant, SiteAssignment, { site, pinned: false });
  expect(claimSite(sim.world, site, claimant)).toBe(true);
  expect(advanceConstructionLabor(sim.world, ctxOf(sim), site, claimant)).toBe(true);
  return claimant;
}

/** Hammer a stone piece foundation to full labor, as its house-like crew would, and return the swings. */
function raiseStoneFoundation(sim: Simulation, site: Entity): number {
  setStockAmount(sim.world, site, STONE, 10);
  const claimant = sim.world.create();
  sim.world.add(claimant, SiteAssignment, { site, pinned: false });
  expect(claimSite(sim.world, site, claimant)).toBe(true);
  let swings = 0;
  for (; swings < 1000 && sim.world.get(site, UnderConstruction).labor < ONE; swings++) {
    expect(advanceConstructionLabor(sim.world, ctxOf(sim), site, claimant)).toBe(true);
  }
  expect(sim.world.get(site, UnderConstruction).labor).toBe(ONE);
  return swings;
}

describe('destroyed palisades and gates leave foundations', () => {
  it('replaces an owned wall with a marked foundation at once, even with an enemy near, and stays walkable', () => {
    const { sim, map } = foundationSim();
    buildingAt(sim, STORE, 4);
    const wall = placeWall(sim, 24);
    const enemy = enemyAt(sim, 28);
    expect(Math.abs(28 - 24)).toBeLessThanOrEqual(12);

    sim.world.mut(wall, Health).hitpoints = 0;
    sim.step();

    expect(sim.world.isAlive(wall)).toBe(false);
    expect(sim.world.isAlive(enemy)).toBe(true);
    const foundation = foundationAt(sim, 24);
    expect(foundation).not.toBe(wall);
    expect(sim.world.get(foundation, Owner).player).toBe(HUMAN);
    expect(sim.world.get(foundation, Palisade)).toMatchObject({
      gfxIndex: WALL.typeId,
      built: ZERO,
      gate: null,
      reservation: null,
    });
    expect(sim.world.get(foundation, WallFoundation)).toEqual({});
    expect(sim.world.get(foundation, UnderConstruction).labor).toBe(ZERO);
    expect(sim.world.get(foundation, Health)).toEqual({ hitpoints: 1, max: WALL.wall?.maxHitpoints });
    expect(sim.world.has(foundation, Stockpile)).toBe(true);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(false);

    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected mapped simulation');
    expect(dynamicBlockOverlay(sim.world, ctxOf(sim), terrain).has(terrain.nodeAt(24, ROW))).toBe(false);
    expect(sim.palisadeProbe(WALL.typeId)?.canPlace(24, ROW)).toBe(false);

    const restored = restoreSimulation(exportSaveGame(sim), { content: sim.content, map });
    expect(restored.hashState()).toBe(sim.hashState());
    expect(restored.world.has(foundation, WallFoundation)).toBe(true);
    expect(restored.world.get(foundation, UnderConstruction).labor).toBe(ZERO);
  });

  it('keeps builders off a foundation while an enemy is within 12 points, then rebuilds once it leaves', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const wall = placeWall(sim, 24);
    const enemy = enemyAt(sim, 36);
    const builder = builderAt(sim, 8);

    sim.world.mut(wall, Health).hitpoints = 0;
    sim.step();
    const foundation = foundationAt(sim, 24);

    // Exactly 12 map points away: the foundation may stand, but no builder works it.
    for (let tick = 0; tick < 150; tick++) {
      sim.world.add(enemy, Position, positionOfNode(36, ROW));
      sim.step();
      expect(sim.world.tryGet(builder, SiteAssignment)?.site, `tick ${tick}`).not.toBe(foundation);
      expect(sim.world.has(foundation, UnderConstruction), `tick ${tick}`).toBe(true);
      expect(sim.world.get(foundation, UnderConstruction).labor, `tick ${tick}`).toBe(ZERO);
      expect(sim.world.has(foundation, PalisadeBlocking), `tick ${tick}`).toBe(false);
    }

    sim.world.destroy(enemy);
    for (let tick = 0; tick < 4000 && sim.world.has(foundation, UnderConstruction); tick++) sim.step();
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, WallFoundation)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(foundation, Palisade).built).toBe(ONE);
    expect(sim.world.get(foundation, Health).hitpoints).toBe(WALL.wall?.maxHitpoints);
  });

  it('holds a struck foundation ready until the enemy leaves, and keeps a pinned builder off it', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const wall = placeWall(sim, 24);
    const enemy = enemyAt(sim, 28);
    const builder = builderAt(sim, 8);

    sim.world.mut(wall, Health).hitpoints = 0;
    sim.step();
    const foundation = foundationAt(sim, 24);
    expect(sim.world.get(foundation, UnderConstruction).labor).toBe(ZERO);

    sim.enqueueSetup({ kind: 'assignBuilder', entity: builder, site: foundation });
    sim.step();
    for (let tick = 0; tick < 100; tick++) {
      sim.world.add(enemy, Position, positionOfNode(28, ROW));
      sim.step();
      expect(sim.world.has(foundation, UnderConstruction), `tick ${tick}`).toBe(true);
      expect(sim.world.get(foundation, UnderConstruction).labor, `tick ${tick}`).toBe(ZERO);
      expect(sim.world.get(foundation, Palisade).reservation, `tick ${tick}`).toBeNull();
      expect(sim.world.has(foundation, PalisadeBlocking), `tick ${tick}`).toBe(false);
    }

    strikeOnce(sim, foundation);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(true);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(false);
    expect(sim.world.get(foundation, Stockpile).amounts.get(WOOD)).toBe(1);

    sim.world.destroy(enemy);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, WallFoundation)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
  });

  it('turns a destroyed closed gate into a closed gate foundation that rebuilds shut', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const gate = placeWall(sim, 30, CLOSED_GATE.typeId);
    const enemy = enemyAt(sim, 34);

    sim.world.mut(gate, Health).hitpoints = 0;
    sim.step();

    const foundation = foundationAt(sim, 30);
    expect(sim.world.get(foundation, WallFoundation)).toEqual({});
    expect(sim.world.get(foundation, Palisade)).toMatchObject({
      gfxIndex: CLOSED_GATE.typeId,
      gate: { open: false, counterpartGfxIndex: OPEN_GATE.typeId },
      walk: CLOSED_GATE.walk,
    });
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(false);

    strikeOnce(sim, foundation);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(true);

    sim.world.destroy(enemy);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, WallFoundation)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(foundation, Palisade).gate).toEqual({
      open: false,
      counterpartGfxIndex: OPEN_GATE.typeId,
    });
    expect(sim.world.get(foundation, Palisade).walk).toEqual(CLOSED_GATE.walk);
  });

  it('resolves a destroyed open gate to its closed counterpart foundation', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const gate = placeWall(sim, 30, OPEN_GATE.typeId);
    expect(sim.world.get(gate, Palisade).gate?.open).toBe(true);

    sim.world.mut(gate, Health).hitpoints = 0;
    sim.step();

    const foundation = foundationAt(sim, 30);
    expect(sim.world.get(foundation, Palisade)).toMatchObject({
      gfxIndex: CLOSED_GATE.typeId,
      gate: { open: false, counterpartGfxIndex: OPEN_GATE.typeId },
      walk: CLOSED_GATE.walk,
      placementWalk: CLOSED_GATE.walk,
    });
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(false);

    strikeOnce(sim, foundation);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(foundation, Palisade).gate?.open).toBe(false);
    expect(sim.world.get(foundation, Palisade).gfxIndex).toBe(CLOSED_GATE.typeId);
  });

  it('keeps a stone piece a piece in its foundation and raises it like a house', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const wall = placeWall(sim, 24, STONE_PIECE.typeId);
    expect(sim.world.get(wall, Palisade).piece).toBe(true);

    sim.world.mut(wall, Health).hitpoints = 0;
    sim.step();

    const foundation = foundationAt(sim, 24);
    expect(sim.world.get(foundation, Palisade)).toMatchObject({
      gfxIndex: STONE_PIECE.typeId,
      piece: true,
      built: ZERO,
      gate: null,
    });
    const swings = raiseStoneFoundation(sim, foundation);
    expect(swings).toBeGreaterThan(1);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(foundation, Palisade).piece).toBe(true);
    expect(sim.world.get(foundation, Health).hitpoints).toBe(STONE_WALL_RECORD.maxHitpoints);
  });

  it('keeps a stone gate automatic once its foundation is rebuilt', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const gate = placeWall(sim, 30, STONE_GATE_CLOSED.typeId);
    expect(sim.world.get(gate, Palisade).piece).toBe(true);
    expect(sim.world.has(gate, GateControl)).toBe(false);

    sim.world.mut(gate, Health).hitpoints = 0;
    sim.step();

    const foundation = foundationAt(sim, 30);
    expect(sim.world.get(foundation, Palisade)).toMatchObject({
      gfxIndex: STONE_GATE_CLOSED.typeId,
      piece: true,
      gate: { open: false, counterpartGfxIndex: STONE_GATE_OPEN.typeId },
    });
    raiseStoneFoundation(sim, foundation);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.has(foundation, PalisadeBlocking)).toBe(true);
    expect(sim.world.get(foundation, Palisade).piece).toBe(true);
    expect(sim.world.get(foundation, GateControl)).toEqual({ mode: 'automatic' });
  });

  it('keeps an automatic gate mode across its foundation and resumes opening when rebuilt', () => {
    const { sim } = foundationSim();
    buildingAt(sim, STORE, 4);
    const gate = placeWall(sim, 30, CLOSED_GATE.typeId);
    sim.world.add(gate, GateControl, { mode: 'automatic' });
    const enemy = enemyAt(sim, 34);

    sim.world.mut(gate, Health).hitpoints = 0;
    sim.step();

    const foundation = foundationAt(sim, 30);
    expect(sim.world.get(foundation, GateControl)).toEqual({ mode: 'automatic' });
    strikeOnce(sim, foundation);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(true);

    sim.world.destroy(enemy);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(foundation, UnderConstruction)).toBe(false);
    expect(sim.world.get(foundation, Palisade).gate?.open).toBe(false);
    expect(sim.world.get(foundation, GateControl)).toEqual({ mode: 'automatic' });

    sim.step();
    expect(sim.world.get(foundation, Palisade).gate?.open).toBe(true);
  });

  it('leaves nothing for an unfinished site, a destroyed foundation, a neutral wall or a player demolition', () => {
    {
      const { sim } = foundationSim();
      const site = placeWall(sim, 24, WALL.typeId, { underConstruction: true });
      sim.world.mut(site, Health).hitpoints = 0;
      sim.step();
      expect(sim.world.isAlive(site)).toBe(false);
      expect([...sim.world.query(Palisade)]).toEqual([]);
    }
    {
      const { sim } = foundationSim();
      const wall = placeWall(sim, 24);
      sim.world.mut(wall, Health).hitpoints = 0;
      sim.step();
      const foundation = foundationAt(sim, 24);
      sim.world.mut(foundation, Health).hitpoints = 0;
      sim.step();
      expect(sim.world.isAlive(foundation)).toBe(false);
      expect([...sim.world.query(Palisade)]).toEqual([]);
    }
    {
      const { sim } = foundationSim();
      const wall = placeWall(sim, 24, WALL.typeId, { owner: null });
      sim.world.mut(wall, Health).hitpoints = 0;
      sim.step();
      expect(sim.world.isAlive(wall)).toBe(false);
      expect([...sim.world.query(Palisade)]).toEqual([]);
    }
    {
      const { sim } = foundationSim();
      const wall = placeWall(sim, 24);
      sim.enqueueSetup({ kind: 'demolishPalisade', palisade: wall });
      sim.step();
      expect(sim.world.isAlive(wall)).toBe(false);
      expect([...sim.world.query(Palisade)]).toEqual([]);
    }
  });
});
