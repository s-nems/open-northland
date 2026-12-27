import { hexDistanceBetween, MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  addPerson,
  Building,
  COMPUTER_MODULE_IDS,
  type ComputerModuleId,
  CurrentAtomic,
  Health,
  LostWay,
  MoveGoal,
  Owner,
  PlayerOrder,
  Position,
  Resource,
  ResourceFootprint,
  Settler,
  Stockpile,
  setMissionBehaviour,
  WALK_RANGE_NODES,
} from '../../../src/components/index.js';
import { fx, ONE } from '../../../src/core/fixed.js';
import { TICKS_PER_SECOND } from '../../../src/core/loop.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, Simulation } from '../../../src/index.js';
import { nodeOfPosition, positionOfNode } from '../../../src/nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../src/nav/terrain/index.js';
import {
  createSignpost,
  navigationLimitFor,
  networkLimitAt,
  signpostNetwork,
  turnPersonIntoAnimal,
} from '../../../src/systems/index.js';
import { CUT_OFF_CHECK_TICKS } from '../../../src/systems/settlers/drives/cut-off.js';
import { LOST_GUIDE_DELAY_TICKS } from '../../../src/systems/settlers/drives/lost-guide.js';
import { ACCEPT_ALL, InteractionCellIndex } from '../../../src/systems/settlers/targets/cell-index.js';
import { interactionCell } from '../../../src/systems/settlers/targets/index.js';
import { rankFromSpot } from '../../../src/systems/signposts/index.js';
import { manhattan } from '../../../src/systems/spatial/metric.js';
import { rankWalk } from '../../../src/systems/spatial/walk-rank.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap as grassMap, waterColumnMap } from '../../fixtures/terrain.js';
import { makeWoodcutter, placeFellableTree, VIKING } from '../settlers/drives/gatherer-flag/support.js';
import { stampPost } from './support.js';

/**
 * Signpost navigation confinement (`setSignpostNavigation`): a civilian may only work/walk within its
 * walk range of where it stands, plus that range around every post of a signpost group it catches;
 * scouts and fighters roam globally; the rule defaults OFF so every pre-signpost world (and golden) is
 * untouched. Source basis: the original's guided pathfinding and its ranges.
 * Distances below are hex node distances: two nodes per tile E/W.
 */

const WOODCUTTER = 1;
const SCOUT = 27;
const SOLDIER = 31; // a fighter trade - exempt from confinement
const HUNTER = 15; // exempt like the scout - bounded by its work flag, never the signpost network
const CARPENTER = 2;
const CIVILIST = 6;
const STONE = 3;
const SAWMILL = 2; // the carpenter's workplace
const FAR_MILL_TILE = 60;
const RING_NODES = 2;
const P0 = 0;

function ownedUnit(sim: Simulation, x: number, y: number, jobType: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: P0 });
  return e;
}

/** A long grass strip with confinement switched on. The walk range is 50 nodes = 25 tiles E/W. */
function confinedSim(w = 128): Simulation {
  const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(w, 8) });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.step();
  return sim;
}

function ordered(sim: Simulation, e: Entity): boolean {
  return sim.world.has(e, MoveGoal) || sim.world.has(e, PlayerOrder);
}

describe('setSignpostNavigation + moveUnit - the confinement rule', () => {
  it('ON: a goal beyond the walk range is refused - the settler stays put, marked lost until it obeys', () => {
    const sim = confinedSim();
    const u = ownedUnit(sim, 2, 2, WOODCUTTER);
    sim.enqueueSetup({ kind: 'moveUnit', entity: u, x: 4 + 2 * WALK_RANGE_NODES, y: 4 });
    sim.step();
    expect(ordered(sim, u)).toBe(false);
    expect(sim.events.current()).toContainEqual({ kind: 'settlerLost', entity: u });
    expect(sim.world.has(u, LostWay)).toBe(true);
    // A second refusal is not news; a woodcutter with no tree in reach stands, so the mark stands with it.
    sim.enqueueSetup({ kind: 'moveUnit', entity: u, x: 4 + 2 * WALK_RANGE_NODES, y: 6 });
    for (let t = 0; t < 30; t++) sim.step();
    expect(sim.events.current()).not.toContainEqual({ kind: 'settlerLost', entity: u });
    expect(sim.world.has(u, LostWay)).toBe(true);
    // A goal exactly the range away is obeyed, silently, and the way is found.
    sim.enqueueSetup({ kind: 'moveUnit', entity: u, x: 4 + WALK_RANGE_NODES, y: 4 });
    sim.step();
    expect(ordered(sim, u)).toBe(true);
    expect(sim.events.current()).not.toContainEqual({ kind: 'settlerLost', entity: u });
    expect(sim.world.has(u, LostWay)).toBe(false);
  });

  it('ON: a refused order on a worker with work in reach is forgotten once it sets to work', () => {
    const sim = confinedSim(192);
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const g = makeWoodcutter(sim, 2, 2);
    sim.world.add(g, Owner, { player: P0 });
    placeFellableTree(sim, 6, 2);
    sim.enqueueSetup({ kind: 'moveUnit', entity: g, x: 4 + 2 * WALK_RANGE_NODES, y: 4 });
    sim.step();
    expect(sim.events.current()).toContainEqual({ kind: 'settlerLost', entity: g });
    for (let t = 0; t < 30 && !sim.world.has(g, MoveGoal); t++) sim.step();
    expect(sim.world.has(g, MoveGoal)).toBe(true); // off to the tree
    expect(sim.world.has(g, LostWay)).toBe(false); // the route found this tick is the way
    const felling = (): boolean => sim.world.tryGet(g, CurrentAtomic)?.effect.kind === 'harvest';
    for (let t = 0; t < 300 && !felling(); t++) sim.step();
    expect(felling()).toBe(true);
    expect(sim.world.has(g, LostWay)).toBe(false);
  });

  it('ON: scouts, fighters and hunters are exempt', () => {
    const sim = confinedSim();
    const scout = ownedUnit(sim, 2, 2, SCOUT);
    const soldier = ownedUnit(sim, 2, 4, SOLDIER);
    const hunter = ownedUnit(sim, 2, 6, HUNTER);
    sim.enqueueSetup({ kind: 'moveUnit', entity: scout, x: 220, y: 4 });
    sim.enqueueSetup({ kind: 'moveUnit', entity: soldier, x: 220, y: 8 });
    sim.enqueueSetup({ kind: 'moveUnit', entity: hunter, x: 220, y: 12 });
    sim.step();
    expect(ordered(sim, scout)).toBe(true);
    expect(ordered(sim, soldier)).toBe(true);
    // The hunter never gets lost, like the scout (design rule, user-specified) - its range is bounded
    // by its own work flag instead of the signpost network.
    expect(ordered(sim, hunter)).toBe(true);
  });

  it('ON: a controlled animal in scripted animal form ignores the signpost range', () => {
    const WOLF = 9;
    const sim = confinedSim();
    const u = ownedUnit(sim, 2, 2, WOODCUTTER);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('no terrain');
    sim.world.add(u, Health, { hitpoints: 100, max: 100 });
    expect(navigationLimitFor(sim.world, sim.content, terrain, u)).not.toBeNull();
    expect(turnPersonIntoAnimal(sim.world, ctxOf(sim), u, WOLF)).toBe(true);
    expect(navigationLimitFor(sim.world, sim.content, terrain, u)).toBeNull();
  });

  it('ON: a civilian with the unlimited walk range bit walks anywhere, and is confined again once it clears', () => {
    const sim = confinedSim();
    const u = ownedUnit(sim, 2, 2, CIVILIST);
    setMissionBehaviour(sim.world, u, MISSION_BEHAVIOUR.UNLIMITED_WALK_RANGE, true);
    sim.enqueueSetup({ kind: 'moveUnit', entity: u, x: 220, y: 4 });
    sim.step();
    expect(ordered(sim, u)).toBe(true);

    setMissionBehaviour(sim.world, u, MISSION_BEHAVIOUR.UNLIMITED_WALK_RANGE, false);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('no terrain');
    expect(navigationLimitFor(sim.world, sim.content, terrain, u)).not.toBeNull();
  });

  it('ON: a caught signpost group extends the walkable area to the range around each post', () => {
    const sim = confinedSim();
    const u = ownedUnit(sim, 2, 2, WOODCUTTER);
    // Post A at tile 12 (20 nodes east, inside the walk range) catches the settler; post B at tile 30
    // (36 nodes past A, inside the link range) carries it further east.
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2);
    // Node 104 is 100 nodes from the settler but 44 from B: allowed.
    sim.enqueueSetup({ kind: 'moveUnit', entity: u, x: 104, y: 4 });
    sim.step();
    expect(ordered(sim, u)).toBe(true);
  });

  it('ON: the druid roams like the scout, read off its content role', () => {
    const DRUID = 30;
    const FARMER = 1;
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        goods: [{ typeId: 0, id: 'none' }],
        jobs: [
          { typeId: 0, id: 'idle' },
          { typeId: FARMER, id: 'farmer' },
          { typeId: DRUID, id: 'druid' },
        ],
        buildings: [],
        landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
      }),
    );
    const sim = new Simulation({ seed: 5, content, map: grassMap(128, 8) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    const farmer = ownedUnit(sim, 2, 2, FARMER);
    const druid = ownedUnit(sim, 2, 4, DRUID);
    sim.enqueueSetup({ kind: 'moveUnit', entity: farmer, x: 220, y: 4 });
    sim.enqueueSetup({ kind: 'moveUnit', entity: druid, x: 220, y: 8 });
    sim.step();
    expect(ordered(sim, farmer)).toBe(false);
    expect(ordered(sim, druid)).toBe(true);
  });

  it('ON: a post across water is not caught, though inside the range', () => {
    const sim = new Simulation({ seed: 5, content: testContent(), map: waterColumnMap(64, 8, 10) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    const u = ownedUnit(sim, 2, 2, WOODCUTTER);
    stampPost(sim, 14, 2); // 24 nodes east, on the far bank
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const limit = navigationLimitFor(sim.world, sim.content, terrain, u);
    // Node 70 lies 42 from the post, inside its range, but 66 from the settler.
    expect(limit?.allowsNode(terrain.nodeAt(70, 4))).toBe(false);
  });

  describe('two islands across a one-cell strait', () => {
    const STRAIT_CELL_COLUMN = 20;
    const WEST_CELL = { x: 17, y: 5 };
    const EAST_CELL = { x: 23, y: 5 };
    const FAR_EAST_CELL = { x: 25, y: 5 };
    const STRAIT_CELL = { x: STRAIT_CELL_COLUMN, y: 5 };

    function islandsSim(
      widthCells = 40,
      column = STRAIT_CELL_COLUMN,
    ): { sim: Simulation; terrain: TerrainGraph } {
      const sim = new Simulation({
        seed: 5,
        content: testContent(),
        map: waterColumnMap(widthCells, 8, column),
      });
      sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
      sim.step();
      const terrain = sim.terrain;
      if (terrain === undefined) throw new Error('mapped sim');
      return { sim, terrain };
    }

    it('ON: the walk range stops at the water, though the far bank lies inside it', () => {
      const { sim, terrain } = islandsSim();
      const u = unitOnCell(sim, EAST_CELL, WOODCUTTER);
      const limit = navigationLimitFor(sim.world, sim.content, terrain, u);
      expect(rangeBetween(EAST_CELL, WEST_CELL)).toBeLessThan(WALK_RANGE_NODES);
      expect(limit?.allowsNode(cellNode(terrain, WEST_CELL))).toBe(false);
      expect(limit?.allowsNode(cellNode(terrain, FAR_EAST_CELL))).toBe(true);
      // An unwalkable goal is not judged by land: the water itself stays inside the range.
      expect(limit?.allowsNode(cellNode(terrain, STRAIT_CELL))).toBe(true);
    });

    it('ON: the far bank of a river is in reach by a ford nearby, not by one a long walk away', () => {
      const FORD_ROWS = 2;
      const bankReached = (heightCells: number): boolean | undefined => {
        const sim = new Simulation({
          seed: 5,
          content: testContent(),
          map: waterColumnMap(40, heightCells, STRAIT_CELL_COLUMN, FORD_ROWS),
        });
        sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
        sim.step();
        const terrain = sim.terrain;
        if (terrain === undefined) throw new Error('mapped sim');
        const u = unitOnCell(sim, EAST_CELL, WOODCUTTER);
        return navigationLimitFor(sim.world, sim.content, terrain, u)?.allowsNode(
          cellNode(terrain, WEST_CELL),
        );
      };
      // The ford lies a few rows below the settler, then some seventy: the walk there and back up the
      // other bank is longer than WALK_ROUTE_STEPS.
      expect(bankReached(12)).toBe(true);
      expect(bankReached(80)).toBe(false);
    });

    it("ON: a store up the settler's own bank is nearer than one a short line but a long walk across", () => {
      const FORD_ROWS = 2;
      const UP_THE_BANK_CELL = { x: 33, y: 5 };
      const sim = new Simulation({
        seed: 5,
        content: testContent(),
        map: waterColumnMap(40, 12, STRAIT_CELL_COLUMN, FORD_ROWS),
      });
      sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
      sim.step();
      const terrain = sim.terrain;
      if (terrain === undefined) throw new Error('mapped sim');
      const u = unitOnCell(sim, EAST_CELL, WOODCUTTER);
      const here = cellNode(terrain, EAST_CELL);
      const store = (cell: { x: number; y: number }): Entity => {
        const anchor = cellAnchorNode(cell.x, cell.y);
        const e = sim.world.create();
        sim.world.add(e, Position, positionOfNode(anchor.hx, anchor.hy));
        return e;
      };
      const across = store(WEST_CELL);
      const upTheBank = store(UP_THE_BANK_CELL);
      const index = new InteractionCellIndex(sim.world, ctxOf(sim), terrain, [across, upTheBank]);
      const cellOf = (e: Entity): NodeId => interactionCell(sim.world, ctxOf(sim), terrain, e, here);
      expect(manhattan(terrain, here, cellOf(across))).toBeLessThan(
        manhattan(terrain, here, cellOf(upTheBank)),
      );

      const limit = navigationLimitFor(sim.world, sim.content, terrain, u) ?? undefined;
      expect(limit?.allowsNode(cellOf(across))).toBe(true);
      const lengths = rankWalk(rankFromSpot(limit, here));
      expect(lengths?.stepsTo(cellOf(upTheBank))).toBe(rangeBetween(EAST_CELL, UP_THE_BANK_CELL));
      expect(lengths?.stepsTo(cellOf(across))).toBeGreaterThan(rangeBetween(EAST_CELL, UP_THE_BANK_CELL));
      if (lengths === undefined) throw new Error('a walk starts here');
      expect(index.nearest(here, lengths, ACCEPT_ALL, limit)?.entity).toBe(upTheBank);
      // Ranked from the node alone, the straight line decides.
      expect(index.nearest(here, here, ACCEPT_ALL, limit)?.entity).toBe(across);
    });

    it('ON: a caught post covers its own island only, though its range spans the strait', () => {
      const WIDE_STRAIT_COLUMN = 30; // far enough east that a caught post's range reaches past the own range
      const SETTLER_CELL = { x: 2, y: 3 };
      const POST_CELL = { x: 26, y: 3 };
      const OWN_BANK_CELL = { x: 28, y: 3 };
      const FAR_BANK_CELL = { x: 34, y: 3 };
      const { sim, terrain } = islandsSim(64, WIDE_STRAIT_COLUMN);
      const u = unitOnCell(sim, SETTLER_CELL, WOODCUTTER);
      stampPost(sim, POST_CELL.x, POST_CELL.y);
      for (const beyondOwnRange of [OWN_BANK_CELL, FAR_BANK_CELL]) {
        expect(rangeBetween(SETTLER_CELL, beyondOwnRange)).toBeGreaterThan(WALK_RANGE_NODES);
        expect(rangeBetween(POST_CELL, beyondOwnRange)).toBeLessThan(WALK_RANGE_NODES);
      }
      const limit = navigationLimitFor(sim.world, sim.content, terrain, u);
      expect(limit?.allowsNode(cellNode(terrain, OWN_BANK_CELL))).toBe(true);
      expect(limit?.allowsNode(cellNode(terrain, FAR_BANK_CELL))).toBe(false);
    });

    it('a worker whose only building stands across the strait is cut off', () => {
      const { sim } = islandsSim();
      const BUILDING_CELL = { x: 16, y: 5 };
      const anchor = cellAnchorNode(BUILDING_CELL.x, BUILDING_CELL.y);
      const e = sim.world.create();
      sim.world.add(e, Position, positionOfNode(anchor.hx, anchor.hy));
      sim.world.add(e, Building, { ...standingHouse(sim.content, 1, VIKING), built: ONE, level: 0 });
      sim.world.add(e, Owner, { player: P0 });
      const across = unitOnCell(sim, EAST_CELL, WOODCUTTER);
      for (let i = 0; i < CUT_OFF_CHECK_TICKS; i++) sim.step();
      expect(sim.world.tryGet(across, LostWay)?.cutOff).toBe(true);
    });
  });
});

function unitOnCell(sim: Simulation, cell: { x: number; y: number }, jobType: number): Entity {
  const e = ownedUnit(sim, 0, 0, jobType);
  const anchor = cellAnchorNode(cell.x, cell.y);
  const at = positionOfNode(anchor.hx, anchor.hy);
  const p = sim.world.mut(e, Position);
  p.x = at.x;
  p.y = at.y;
  return e;
}

function cellNode(terrain: TerrainGraph, cell: { x: number; y: number }): NodeId {
  const anchor = cellAnchorNode(cell.x, cell.y);
  return terrain.nodeAt(anchor.hx, anchor.hy);
}

function rangeBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const from = cellAnchorNode(a.x, a.y);
  const to = cellAnchorNode(b.x, b.y);
  return hexDistanceBetween(from.hx, from.hy, to.hx, to.hy);
}

describe('the cut-off mark', () => {
  function building(sim: Simulation, x: number, y: number, player: number | null = P0): void {
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
    sim.world.add(e, Building, { ...standingHouse(sim.content, 1, VIKING), built: ONE, level: 0 });
    if (player !== null) sim.world.add(e, Owner, { player });
  }

  /** Runs through one check cadence and lists who it newly marked lost. */
  function cutOffWithinOneCadence(sim: Simulation): Entity[] {
    const seen: Entity[] = [];
    for (let i = 0; i < CUT_OFF_CHECK_TICKS; i++) {
      sim.step();
      for (const ev of sim.events.current()) if (ev.kind === 'settlerLost') seen.push(ev.entity);
    }
    return seen;
  }

  function cutOff(sim: Simulation, e: Entity): boolean {
    return sim.world.tryGet(e, LostWay)?.cutOff === true;
  }

  it('an idle civilian with no signpost and no own building in reach is marked once, and stays marked', () => {
    const sim = confinedSim();
    building(sim, 2, 2);
    const stranded = ownedUnit(sim, 60, 4, WOODCUTTER);
    const near = ownedUnit(sim, 6, 4, WOODCUTTER); // within its walk range of the building: silent
    expect(cutOffWithinOneCadence(sim)).toEqual([stranded]);
    expect(cutOffWithinOneCadence(sim)).toEqual([]); // not news while it stays stranded
    expect(cutOff(sim, stranded)).toBe(true);
    expect(sim.world.has(near, LostWay)).toBe(false);
  });

  it('a door back in reach lifts the mark at the next check, though the worker still stands', () => {
    const sim = confinedSim();
    building(sim, 2, 2);
    const stranded = ownedUnit(sim, 60, 4, WOODCUTTER);
    expect(cutOffWithinOneCadence(sim)).toEqual([stranded]);
    building(sim, 62, 2);
    expect(cutOffWithinOneCadence(sim)).toEqual([]);
    expect(sim.world.has(stranded, LostWay)).toBe(false);
    expect(sim.world.has(stranded, MoveGoal)).toBe(false);
  });

  it('keeps a failed-order mark after a job change brings a door into reach', () => {
    const sim = confinedSim();
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    building(sim, 2, 2);
    const worker = ownedUnit(sim, 60, 4, WOODCUTTER);
    sim.enqueueSetup({ kind: 'moveUnit', entity: worker, x: 240, y: 4 });
    sim.step();
    expect(sim.world.get(worker, LostWay).cutOff).toBe(false);
    sim.enqueueSetup({ kind: 'setJob', entity: worker, jobType: 2 });
    building(sim, 62, 2);
    expect(cutOffWithinOneCadence(sim)).toEqual([]);
    expect(sim.world.get(worker, LostWay).cutOff).toBe(false);
  });

  it('a signpost chain back to a door of its seat keeps the note away; a lone post does not', () => {
    const sim = confinedSim();
    building(sim, 6, 2); // its door sits inside the first post's range
    const chained = ownedUnit(sim, 50, 4, WOODCUTTER);
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2); // links the first, and the settler at tile 50 catches it
    const lone = ownedUnit(sim, 100, 4, WOODCUTTER);
    stampPost(sim, 96, 4); // caught, but linked to nothing
    expect(cutOffWithinOneCadence(sim)).toEqual([lone]);
    expect(sim.world.has(chained, Settler)).toBe(true);
  });

  it('an exempt trade and a trade with no work to walk for are never announced', () => {
    const sim = confinedSim();
    building(sim, 2, 2);
    ownedUnit(sim, 100, 4, SCOUT);
    ownedUnit(sim, 60, 4, CIVILIST);
    ownedUnit(sim, 62, 4, CARPENTER); // a workshop trade with no workshop walks nowhere
    expect(cutOffWithinOneCadence(sim)).toEqual([]);
  });

  it('a seat without a building has no settlement to be cut off from', () => {
    const sim = confinedSim();
    ownedUnit(sim, 60, 4, WOODCUTTER);
    expect(cutOffWithinOneCadence(sim)).toEqual([]);
  });
});

describe('a computer seat leads its lost settlers back', () => {
  const NO_MODULES = Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, false])) as Record<
    ComputerModuleId,
    boolean
  >;
  const LEAD_TICKS = LOST_GUIDE_DELAY_TICKS + 2 * CUT_OFF_CHECK_TICKS;
  const WALK_TICKS = 120 * TICKS_PER_SECOND;

  function building(sim: Simulation, x: number, y: number): void {
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
    sim.world.add(e, Building, { ...standingHouse(sim.content, 1, VIKING), built: ONE, level: 0 });
    sim.world.add(e, Owner, { player: P0 });
  }

  function computerSeat(sim: Simulation): void {
    sim.world.add(sim.world.create(), AiControl, {
      player: P0,
      modules: NO_MODULES,
      computerEnabled: true,
      mapAiEnabled: false,
      difficulty: 'hard',
    });
  }

  function tileX(sim: Simulation, e: Entity): number {
    return fx.toInt(sim.world.get(e, Position).x);
  }

  function run(sim: Simulation, ticks: number): void {
    for (let i = 0; i < ticks; i++) sim.step();
  }

  it('walks a stranded worker to the nearest post whose network reaches a door, and the mark lifts', () => {
    const sim = confinedSim();
    computerSeat(sim);
    building(sim, 2, 2);
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2);
    const stranded = ownedUnit(sim, 60, 4, WOODCUTTER);
    run(sim, LEAD_TICKS);
    expect(sim.world.has(stranded, MoveGoal) || tileX(sim, stranded) < 60).toBe(true);
    run(sim, WALK_TICKS);
    expect(tileX(sim, stranded)).toBeLessThanOrEqual(31);
    expect(sim.world.has(stranded, LostWay)).toBe(false);
  });

  it('passes over a post whose walk reaches no door, though one lies in range across a river', () => {
    const RIVER_COLUMN = 20;
    const sim = new Simulation({
      seed: 5,
      content: testContent(),
      map: waterColumnMap(40, 80, RIVER_COLUMN, 2),
    });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    computerSeat(sim);
    building(sim, 17, 5);
    stampPost(sim, 23, 5); // on the settler's bank, the door across the water
    const stranded = ownedUnit(sim, 28, 5, WOODCUTTER);
    // The way round by the ford at the map's foot is some 150 tiles.
    run(sim, LEAD_TICKS + 4000);
    expect(tileX(sim, stranded)).toBeLessThan(RIVER_COLUMN);
    expect(sim.world.has(stranded, LostWay)).toBe(false);
  });

  it('leaves a settler sealed in a pocket where it stands, with no walk to fail', () => {
    const sim = confinedSim();
    computerSeat(sim);
    building(sim, 2, 2);
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2);
    const sealed = ownedUnit(sim, 60, 4, WOODCUTTER);
    const p = sim.world.get(sealed, Position);
    const at = nodeOfPosition(p.x, p.y);
    const rockAt = (hx: number, hy: number): void => {
      const rock = sim.world.create();
      sim.world.add(rock, Position, positionOfNode(hx, hy));
      sim.world.add(rock, Resource, { goodType: STONE, remaining: 1, harvestAtomic: 0 });
      sim.world.add(rock, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    };
    // Two nodes of rock on every side, so no diagonal squeezes between them.
    for (let dy = -RING_NODES; dy <= RING_NODES; dy++) {
      for (let dx = -RING_NODES; dx <= RING_NODES; dx++) {
        if (dx !== 0 || dy !== 0) rockAt(at.hx + dx, at.hy + dy);
      }
    }
    let walks = 0;
    for (let i = 0; i < LEAD_TICKS + WALK_TICKS; i++) {
      sim.step();
      if (sim.world.has(sealed, MoveGoal)) walks++;
    }
    expect(sim.world.has(sealed, LostWay)).toBe(true);
    expect(walks).toBe(0);
  });

  it('walks a worker posted beyond its reach to its workplace', () => {
    const sim = confinedSim();
    computerSeat(sim);
    building(sim, 2, 2); // a seat door in reach, so only the far post strands the worker
    const mill = sim.world.create();
    sim.world.add(mill, Position, { x: fx.fromInt(FAR_MILL_TILE), y: fx.fromInt(2) });
    sim.world.add(mill, Building, { ...standingHouse(sim.content, SAWMILL, VIKING), built: ONE, level: 0 });
    sim.world.add(mill, Owner, { player: P0 });
    sim.world.add(mill, Stockpile, { amounts: new Map() });
    const worker = ownedUnit(sim, 4, 4, WOODCUTTER);
    sim.enqueueSetup({ kind: 'assignWorker', entity: worker, building: mill, jobPriority: [CARPENTER] });
    run(sim, LEAD_TICKS + WALK_TICKS);
    expect(tileX(sim, worker)).toBeGreaterThan(FAR_MILL_TILE - 4);
    expect(sim.world.has(worker, LostWay)).toBe(false);
  });

  it("leaves a human seat's lost settler for the player to lead", () => {
    const sim = confinedSim();
    building(sim, 2, 2);
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2);
    const stranded = ownedUnit(sim, 60, 4, WOODCUTTER);
    run(sim, LEAD_TICKS + WALK_TICKS);
    expect(tileX(sim, stranded)).toBe(60);
    expect(sim.world.get(stranded, LostWay).cutOff).toBe(true);
  });
});

describe('networkLimitAt, the shared post coverage', () => {
  it('allows exactly the spot range plus strictly inside the range of every caught post, on either row parity', () => {
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(96, 40) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    // Posts on odd and even node rows, in two groups too far apart to link, plus a lone post of another seat.
    for (const [hx, hy] of [
      [20, 20],
      [45, 33],
      [60, 21],
      [150, 40],
      [171, 57],
    ] as const) {
      createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), P0);
    }
    createSignpost(sim.world, terrain, terrain.nodeAt(80, 30), P0 + 1);
    const posts = signpostNetwork(sim.world).get(P0) ?? [];
    expect(new Set(posts.map((s) => s.group)).size).toBe(2);

    for (const [hx, hy] of [
      [5, 5],
      [40, 30],
      [110, 41],
      [160, 70],
    ] as const) {
      const limit = networkLimitAt(sim.world, terrain, P0, hx, hy);
      if (limit === null) throw new Error('navigation is on');
      const caught = new Set(
        posts.filter((s) => hexDistanceBetween(hx, hy, s.hx, s.hy) < WALK_RANGE_NODES).map((s) => s.group),
      );
      for (let y = 0; y < terrain.height; y++) {
        for (let x = 0; x < terrain.width; x++) {
          const expected =
            hexDistanceBetween(hx, hy, x, y) <= WALK_RANGE_NODES ||
            posts.some((s) => caught.has(s.group) && hexDistanceBetween(s.hx, s.hy, x, y) < WALK_RANGE_NODES);
          if (limit.allowsNode(terrain.nodeAt(x, y)) !== expected) {
            throw new Error(`spot (${hx}, ${hy}): node (${x}, ${y}) should be ${expected ? 'in' : 'out'}`);
          }
          if (expected) {
            expect(x >= limit.bounds.minX && x <= limit.bounds.maxX).toBe(true);
            expect(y >= limit.bounds.minY && y <= limit.bounds.maxY).toBe(true);
          }
        }
      }
    }
  });
});

describe('confinement gates the gatherer scan', () => {
  it('a woodcutter ignores a tree beyond its area and harvests it once a signpost links it', () => {
    const sim = confinedSim(192);
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const g = makeWoodcutter(sim, 2, 2);
    sim.world.add(g, Owner, { player: P0 });
    // A tree 40 tiles east - far beyond the 25-tile walk range.
    const tree = placeFellableTree(sim, 42, 2);
    for (let t = 0; t < 30; t++) sim.step();
    expect(sim.world.has(g, MoveGoal)).toBe(false); // no known way to any work - idles
    expect(sim.world.get(tree, Resource).remaining).toBeGreaterThan(0);

    // A chain of two posts bridges the walk range to the tree's ground.
    stampPost(sim, 12, 2);
    stampPost(sim, 30, 2);
    for (let t = 0; t < 30 && !sim.world.has(g, MoveGoal); t++) sim.step();
    expect(sim.world.has(g, MoveGoal)).toBe(true); // the tree is now a known target
  });
});
