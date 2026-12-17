import { describe, expect, it } from 'vitest';
import {
  Building,
  Health,
  Owner,
  Position,
  Stockpile,
  setStockAmount,
  UnderConstruction,
  Upgrading,
  Vehicle,
} from '../../../src/components/index.js';
import { fx } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  RUIN_COLLAPSE_TICKS,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { nodeOfPosition } from '../../../src/nav/halfcell.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import {
  SCRIPTED_SLOT_SPILL_CAP,
  SCRIPTED_WAREHOUSE_RATION,
} from '../../../src/systems/economy/goods-spill.js';
import { hexNodeDistance } from '../../../src/systems/spatial/metric.js';
import { MAX_GROUND_STACK } from '../../../src/systems/stores/index.js';
import { placing } from '../../fixtures/buildings.js';
import {
  grassMap,
  HUT,
  HUT_FOOTPRINT,
  mappedSim,
  placementContent,
  terrainOf,
  VIKING,
} from '../footprint/building-placement/support.js';

/**
 * A destroyed building leaves its contents on the ground under it once its collapse ends, in the ordinary
 * max-5 heaps the ground holds. `razeBuilding` is the one teardown seam the player's demolish and a combat kill share, so both
 * spill alike.
 *
 * The HUT fixture is a footprinted workplace stocking goods 1 and 2; anchored at (5,5) its body is
 * (5,5)+(6,5) with the door at (4,5).
 */

const WOOD = 1;
const PLANK = 2;
const ANCHOR = { x: 5, y: 5 };

interface Heap {
  readonly node: NodeId;
  readonly good: number;
  readonly amount: number;
}

/** Every loose ground heap in the world (a positioned stockpile that is no persistent store), keyed by
 *  its half-cell node - the canonical shape each assertion below reads. */
function heaps(sim: Simulation): Heap[] {
  const terrain = terrainOf(sim);
  const out: Heap[] = [];
  for (const e of sim.world.query(Stockpile, Position)) {
    if (sim.world.has(e, Building) || sim.world.has(e, Vehicle)) continue;
    const p = sim.world.get(e, Position);
    const n = nodeOfPosition(p.x, p.y);
    for (const [good, amount] of sim.world.get(e, Stockpile).amounts) {
      if (amount > 0) out.push({ node: terrain.nodeAt(n.hx, n.hy), good, amount });
    }
  }
  return out.sort((a, b) => a.node - b.node || a.good - b.good);
}

function unitsOf(list: readonly Heap[], good: number): number {
  return list.filter((h) => h.good === good).reduce((sum, h) => sum + h.amount, 0);
}

/** A HUT standing at `at` holding `stock` - placed through the command path, then stocked directly
 *  (the fixture writes past the type's slot capacity to stage a full store). */
function stockedHut(
  sim: Simulation,
  at: { x: number; y: number },
  stock: ReadonlyArray<[number, number]>,
): Entity {
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HUT, VIKING), x: at.x, y: at.y });
  sim.step();
  const placed = [...sim.world.query(Building)].sort((a, b) => a - b).at(-1);
  if (placed === undefined) throw new Error('the hut was not placed');
  for (const [good, amount] of stock) setStockAmount(sim.world, placed, good, amount);
  return placed;
}

/** Step through a collapse begun on the last tick, to the tick its goods land. */
function settleRuins(sim: Simulation): void {
  for (let i = 0; i < RUIN_COLLAPSE_TICKS; i++) sim.step();
}

function demolish(sim: Simulation, building: Entity): void {
  sim.enqueueSetup({ kind: 'demolish', building });
  sim.step();
  settleRuins(sim);
}

describe('a razed building spills its contents on the ground', () => {
  it('leaves every unit it held under it, in heaps of at most MAX_GROUND_STACK', () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [
      [WOOD, 7],
      [PLANK, 3],
    ]);

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(7); // nothing goes down with the building
    expect(unitsOf(spilled, PLANK)).toBe(3);
    for (const h of spilled) expect(h.amount).toBeLessThanOrEqual(MAX_GROUND_STACK);
    // One heap per tile, and they lie on the razed plot itself: the anchor tile is taken.
    expect(new Set(spilled.map((h) => h.node)).size).toBe(spilled.length);
    expect(spilled.some((h) => h.node === terrainOf(sim).nodeAt(ANCHOR.x, ANCHOR.y))).toBe(true);
  });

  it('brings a full store down as a field of max-5 heaps, one good per tile', () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [
      [WOOD, 23],
      [PLANK, 17],
    ]);

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(23);
    expect(unitsOf(spilled, PLANK)).toBe(17);
    // Each good packs into the fewest whole stacks the per-tile cap allows.
    expect(spilled.filter((h) => h.good === WOOD)).toHaveLength(5);
    expect(spilled.filter((h) => h.good === PLANK)).toHaveLength(4);
    expect(new Set(spilled.map((h) => h.node)).size).toBe(spilled.length);
  });

  it('fills a hexagon around it ring by ring, each from beside the north-west corner clockwise', () => {
    const FILLED_RINGS = 2;
    const FILLED_TILES = 1 + 6 + 12;
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, (FILLED_TILES + 1) * MAX_GROUND_STACK + 1]]);

    demolish(sim, hut);

    const terrain = terrainOf(sim);
    const ruin = terrain.nodeAt(ANCHOR.x, ANCHOR.y);
    const spilled = heaps(sim);
    const inside = spilled.filter((h) => hexNodeDistance(terrain, ruin, h.node) <= FILLED_RINGS);
    expect(inside).toHaveLength(FILLED_TILES);
    expect(inside.every((h) => h.amount === MAX_GROUND_STACK)).toBe(true);
    // The third ring's north-west corner is (4, 2).
    expect(spilled.filter((h) => !inside.includes(h))).toEqual([
      { node: terrain.nodeAt(5, 2), good: WOOD, amount: MAX_GROUND_STACK },
      { node: terrain.nodeAt(6, 2), good: WOOD, amount: 1 },
    ]);
  });

  it('holds the goods back until the salvage delay elapses', () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 4]]);
    sim.enqueueSetup({ kind: 'demolish', building: hut });
    sim.step();

    for (let i = 1; i < RUIN_COLLAPSE_TICKS; i++) sim.step();
    expect(sim.world.isAlive(hut)).toBe(false);
    expect(heaps(sim)).toEqual([]);

    sim.step();
    expect(unitsOf(heaps(sim), WOOD)).toBe(4);
  });

  it('carries a falling ruin through a save and back', () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 4]]);
    sim.enqueueSetup({ kind: 'demolish', building: hut });
    sim.step();

    const saved = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(saved)), {
      content: placementContent(),
      map: grassMap(16, 16),
    });
    settleRuins(sim);
    settleRuins(restored);

    expect(unitsOf(heaps(restored), WOOD)).toBe(4);
    expect(restored.hashState()).toBe(sim.hashState());
  });

  it('spills the same way when the building is razed in combat', () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 6]]);
    sim.world.add(hut, Health, { hitpoints: 0, max: 10 }); // the CleanupSystem reaps a drained pool

    sim.step();
    settleRuins(sim);

    expect(sim.world.isAlive(hut)).toBe(false);
    expect(unitsOf(heaps(sim), WOOD)).toBe(6);
  });

  it("spills an upgrading building's stashed inventory along with its build hold", () => {
    const sim = mappedSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 2]]); // mid-upgrade the live stockpile IS the build hold
    sim.world.add(hut, Upgrading, {
      target: sim.world.get(hut, Building).buildingType,
      savedStock: new Map([[PLANK, 4]]),
      seeded: new Map(),
    });

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(2);
    expect(unitsOf(spilled, PLANK)).toBe(4); // the stash would otherwise vanish with the entity
  });

  it("never buries a heap inside a neighbouring building's walls", () => {
    const sim = mappedSim();
    // A neighbour just outside the first hut's reserved ring, and a load big enough to scatter past it.
    const at = { x: ANCHOR.x + 5, y: ANCHOR.y };
    const neighbour = stockedHut(sim, at, []);
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 500]]);
    const terrain = terrainOf(sim);
    const ruin = terrain.nodeAt(ANCHOR.x, ANCHOR.y);
    // The neighbour's own walls, read off the fixture footprint rather than the overlay the spill uses.
    const walls = HUT_FOOTPRINT.blocked.map((c) => terrain.nodeAt(at.x + c.dx, at.y + c.dy));
    const nearestWall = Math.min(...walls.map((n) => hexNodeDistance(terrain, ruin, n)));

    demolish(sim, hut);

    expect(sim.world.isAlive(neighbour)).toBe(true);
    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(500); // the whole load still reaches the ground
    // Non-vacuous: the scatter reached past the neighbour, so its walls were candidates to skip.
    expect(Math.max(...spilled.map((h) => hexNodeDistance(terrain, ruin, h.node)))).toBeGreaterThan(
      nearestWall,
    );
    for (const h of spilled) expect(walls).not.toContain(h.node);
  });
});

describe('a razed standing building gives back half its construction bill, rounded up', () => {
  const HUT_WOOD_COST = 5;
  const HUT_PLANK_COST = 4;
  const WOOD_SALVAGE = 3;
  const PLANK_SALVAGE = 2;

  /** The placement fixture with a HUT that costs wood and planks to raise. */
  function costedHutSim(): Simulation {
    const content = placementContent();
    const buildings = content.buildings.map((type) =>
      type.typeId === HUT
        ? {
            ...type,
            construction: [
              { goodType: WOOD, amount: HUT_WOOD_COST },
              { goodType: PLANK, amount: HUT_PLANK_COST },
            ],
          }
        : type,
    );
    return new Simulation({ seed: 1, content: { ...content, buildings }, map: grassMap(16, 16) });
  }

  /** A setup-placed building stands finished; this turns it back into a site. */
  function reopenAsSite(sim: Simulation, hut: Entity): void {
    sim.world.add(hut, UnderConstruction, { labor: fx.fromInt(0) });
  }

  it('on demolition, on top of what the building held', () => {
    const sim = costedHutSim();
    const hut = stockedHut(sim, ANCHOR, [[WOOD, 1]]);

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(WOOD_SALVAGE + 1);
    expect(unitsOf(spilled, PLANK)).toBe(PLANK_SALVAGE);
  });

  it('when razed in combat', () => {
    const sim = costedHutSim();
    const hut = stockedHut(sim, ANCHOR, []);
    sim.world.add(hut, Health, { hitpoints: 0, max: 10 });

    sim.step();
    settleRuins(sim);

    expect(sim.world.isAlive(hut)).toBe(false);
    expect(unitsOf(heaps(sim), WOOD)).toBe(WOOD_SALVAGE);
    expect(unitsOf(heaps(sim), PLANK)).toBe(PLANK_SALVAGE);
  });

  it('but an unfinished site leaves only the materials delivered to it', () => {
    const sim = costedHutSim();
    const site = stockedHut(sim, ANCHOR, [[WOOD, 2]]);
    reopenAsSite(sim, site);

    demolish(sim, site);

    expect(unitsOf(heaps(sim), WOOD)).toBe(2);
    expect(unitsOf(heaps(sim), PLANK)).toBe(0);
  });

  it('and an upgrading house salvages the tier still standing under its site', () => {
    const sim = costedHutSim();
    const hut = stockedHut(sim, ANCHOR, [[PLANK, 1]]); // the upgrade's delivered hold
    reopenAsSite(sim, hut);
    sim.world.add(hut, Upgrading, {
      target: sim.world.get(hut, Building).buildingType,
      savedStock: new Map(),
      seeded: new Map(),
    });

    demolish(sim, hut);

    expect(unitsOf(heaps(sim), WOOD)).toBe(WOOD_SALVAGE);
    expect(unitsOf(heaps(sim), PLANK)).toBe(PLANK_SALVAGE + 1);
  });
});

describe('a razed building of a machine seat', () => {
  const SEAT = 2;
  const FOOD_SIMPLE = 3; // the fixture's `food_simple`
  const HELD_WOOD = 30;

  type Kind = 'storage' | 'training' | 'workplace';
  type Controller = 'scripted' | 'computer';

  /** The placement fixture with the HUT re-kinded, standing for `SEAT` under `controller`. */
  function seatHut(kind: Kind, controller: Controller): { sim: Simulation; hut: Entity } {
    const content = placementContent();
    const buildings = content.buildings.map((type) => (type.typeId === HUT ? { ...type, kind } : type));
    const sim = new Simulation({ seed: 1, content: { ...content, buildings }, map: grassMap(16, 16) });
    // A scripted seat runs no computer player; its map AI is off too so no town pass restocks the hut.
    sim.enqueueSetup(
      controller === 'scripted'
        ? { kind: 'setAiControl', player: SEAT, enabled: true, computerEnabled: false, mapAiEnabled: false }
        : { kind: 'setAiControl', player: SEAT, enabled: true },
    );
    const hut = stockedHut(sim, ANCHOR, [
      [WOOD, HELD_WOOD],
      [PLANK, 3],
    ]);
    sim.world.add(hut, Owner, { player: SEAT });
    return { sim, hut };
  }

  it("of a map-scripted seat keeps a warehouse's contents and leaves the plain-food ration", () => {
    const { sim, hut } = seatHut('storage', 'scripted');

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(0);
    expect(unitsOf(spilled, PLANK)).toBe(0);
    expect(unitsOf(spilled, FOOD_SIMPLE)).toBe(SCRIPTED_WAREHOUSE_RATION.amount);
  });

  it("of a map-scripted seat keeps a training house's contents", () => {
    const { sim, hut } = seatHut('training', 'scripted');

    demolish(sim, hut);

    expect(heaps(sim)).toEqual([]);
  });

  it('of a map-scripted seat spills at most the cap of each good from any other building', () => {
    const { sim, hut } = seatHut('workplace', 'scripted');

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(HELD_WOOD).toBeGreaterThan(SCRIPTED_SLOT_SPILL_CAP);
    expect(unitsOf(spilled, WOOD)).toBe(SCRIPTED_SLOT_SPILL_CAP);
    expect(unitsOf(spilled, PLANK)).toBe(3);
  });

  it("of a computer player spills everything, like a human's", () => {
    const { sim, hut } = seatHut('storage', 'computer');

    demolish(sim, hut);

    const spilled = heaps(sim);
    expect(unitsOf(spilled, WOOD)).toBe(HELD_WOOD);
    expect(unitsOf(spilled, PLANK)).toBe(3);
    expect(unitsOf(spilled, FOOD_SIMPLE)).toBe(0);
  });
});
