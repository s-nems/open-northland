import { type ContentSet, hexDistanceBetween, parseContentSet } from '@open-northland/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AttackOrder,
  addPerson,
  Building,
  Carrying,
  DefenceMode,
  Health,
  IdleStand,
  Owner,
  PlayerOrder,
  Position,
  Projectile,
  Resting,
  Sheltering,
  Stance,
  Stockpile,
  stampOwner,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  fx,
  halfCellMapFromCells,
  nodeOfPosition,
  ONE,
  playerCommand,
  positionOfNode,
  Simulation,
  type TerrainMap,
} from '../../../src/index.js';
import { SHELTER_SHOT_PERIOD_TICKS, shelterFireRadius } from '../../../src/systems/conflict/shelter-fire.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { placing, standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { needsOf, setNeeds } from '../../fixtures/settler.js';

// DEFENCE MODE - the alarm a player raises on a garrison building: its civilians run inside, the building
// shoots the house bow at a rate their number sets, and they stay there until it drops. Source basis: the
// mode is extracted (`houses.ini` `logicCanEnableDefenceMode` on the HQ, barracks and both towers); the
// fire and the garrison size are the original's, who runs for cover is a named approximation.

const VIKING = 1;
const P1 = 1; // the sheltering player
const P2 = 2; // the attacker

const FARMER = 2; // a civilian trade - runs for cover
const SOLDIER = 31; // `soldier_unarmed` - the slug isFighterJob keys on; never shelters
const SCOUT = 14; // `scout` - never shelters either
const CHILD = 4; // `child_male` - the age class hides but never fights (`lifecycle/ageclass.ts`)
const TOWER = 40;
const HUT = 41; // no shelterCapacity: a building that cannot raise the alarm at all
const HALL = 39; // a long garrison building, whose walls stand far off its centre
const KEEP = 42; // a hollow garrison building: a ring of walls around an open court, its anchor in the court
/** How far the hall's walls reach east and west of its anchor, in half-cell nodes. */
const HALL_HALF_LENGTH_NODES = 12;
/** The keep's walls: every node at exactly this map-point distance from its anchor, on an even anchor row. */
const KEEP_WALL_RING = 3;

const TOWER_CAPACITY = 2;
const HOUSE_BOW_DAMAGE = 30;
const HOUSE_BOW_RANGE = 6;
const RAIDER_HP = 500;
/** A mark deep enough to outlive a long window, so the targets under test never change mid-run. */
const TOUGH_HP = 100_000;
/** A food good, so a settler under cover can answer hunger from what it carries. */
const RATION = 1;

/** One tribe fought across two players, a tower and a long hall that shelter {@link TOWER_CAPACITY}
 *  civilians each, a hut that shelters nobody, the house bow the sheltering buildings fire (bound by id,
 *  no jobType), and a short-range raider mace. */
function defenceContent(houseBowRange = HOUSE_BOW_RANGE): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: RATION, id: 'food_simple', weight: 1 },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: CHILD, id: 'child_male' },
        { typeId: FARMER, id: 'farmer' },
        { typeId: SOLDIER, id: 'soldier_unarmed' },
        { typeId: SCOUT, id: 'scout' },
      ],
      buildings: [
        {
          typeId: TOWER,
          id: 'tower_00',
          kind: 'tower',
          hitpoints: 100_000,
          shelterCapacity: TOWER_CAPACITY,
          workers: [{ jobType: SOLDIER, count: 1 }],
        },
        { typeId: HUT, id: 'hut', kind: 'home', hitpoints: 1000 },
        {
          typeId: HALL,
          id: 'barracks',
          kind: 'training',
          hitpoints: 100_000,
          shelterCapacity: TOWER_CAPACITY,
          footprint: {
            blocked: Array.from({ length: 2 * HALL_HALF_LENGTH_NODES + 1 }, (_, i) => ({
              dx: i - HALL_HALF_LENGTH_NODES,
              dy: 0,
            })),
            door: { dx: 0, dy: 2 },
          },
        },
        {
          typeId: KEEP,
          id: 'tower_01',
          kind: 'tower',
          hitpoints: 100_000,
          shelterCapacity: TOWER_CAPACITY,
          workers: [{ jobType: SOLDIER, count: 1 }],
          footprint: { blocked: keepWalls() },
        },
      ],
      landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
      weapons: [
        {
          typeId: 20,
          id: 'house_bow',
          tribeType: VIKING,
          munitionType: 1, // an arrow, like the extracted row - so a garrison shot really is a projectile
          speed: 7,
          minRange: 1,
          maxRange: houseBowRange,
          damage: { '0': HOUSE_BOW_DAMAGE },
        },
        {
          typeId: 7,
          id: 'viking_mace',
          tribeType: VIKING,
          jobType: SOLDIER,
          minRange: 1,
          maxRange: 2,
          damage: { '0': 40, '7': 25 },
        },
      ],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          // One `jobEnables` edge makes it a tribe with an economy behind it, which is what gives its
          // settlers needs at all; the edge itself gates nothing these cases exercise.
          jobEnables: [{ jobType: FARMER, kind: 'job', targetId: SOLDIER }],
          atomicBindings: [
            { jobType: SOLDIER, atomicId: 81, animation: 'viking_attack' },
            { jobType: FARMER, atomicId: 10, animation: 'viking_eat' },
          ],
        },
      ],
      atomicAnimations: [
        { id: 'viking_attack', name: 'viking_attack', length: 4 },
        // The eat clip's single `event <at> 2 +4000`: what one ration is worth to the eater's hunger.
        { id: 'viking_eat', name: 'viking_eat', length: 5, events: [{ at: 3, type: 2, value: 4000 }] },
      ],
    }),
  );
}

/** The keep's wall cells as footprint offsets: the hex ring of {@link KEEP_WALL_RING} around an even-row
 *  anchor, where a footprint offset is the plain node offset. */
function keepWalls(): { dx: number; dy: number }[] {
  const walls: { dx: number; dy: number }[] = [];
  for (let dy = -KEEP_WALL_RING; dy <= KEEP_WALL_RING; dy++) {
    for (let dx = -KEEP_WALL_RING; dx <= KEEP_WALL_RING; dx++) {
      if (hexDistanceBetween(0, 0, dx, dy) === KEEP_WALL_RING) walls.push({ dx, dy });
    }
  }
  return walls;
}

/** An all-grass w×h-cell terrain map, upsampled to the half-cell lattice. */
function grass(width: number, height: number): TerrainMap {
  return halfCellMapFromCells({ width, height, typeIds: new Array(width * height).fill(0) });
}

function settlerAt(sim: Simulation, x: number, y: number, owner: number, jobType: number): Entity {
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
  sim.world.add(e, Health, { hitpoints: RAIDER_HP, max: RAIDER_HP });
  sim.world.add(e, Owner, { player: owner });
  sim.world.add(e, Stance, {
    mode: jobType === SOLDIER ? MILITARY_MODE.ATTACK : MILITARY_MODE.FLEE,
    anchorCell: null,
  });
  return e;
}

function buildingAt(sim: Simulation, x: number, y: number, buildingType: number, owner: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(2 * x, 2 * y));
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Health, { hitpoints: 100_000, max: 100_000 });
  sim.world.add(e, Owner, { player: owner });
  return e;
}

/** Step until `done` holds, or `ticks` elapse - the shelter run is a walk, so the assertions wait for
 *  arrival rather than pinning an exact tick count. */
function stepUntil(sim: Simulation, ticks: number, done: () => boolean): void {
  for (let i = 0; i < ticks && !done(); i++) sim.step();
}

interface Shot {
  readonly source: Entity;
  readonly target: Entity | null;
  readonly cover: Entity | null;
}

/** Every shot loosed over the next `ticks` ticks, read at launch. */
function collectShots(sim: Simulation, ticks: number): Shot[] {
  const seen = new Set<Entity>();
  const shots: Shot[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    for (const p of sim.world.query(Projectile)) {
      if (seen.has(p)) continue;
      seen.add(p);
      const { source, target, cover } = sim.world.get(p, Projectile);
      shots.push({ source, target, cover });
    }
  }
  return shots;
}

/** An enemy that holds its ground and soaks the fire without dying. */
function standingMark(sim: Simulation, x: number, y: number): Entity {
  const e = settlerAt(sim, x, y, P2, SOLDIER);
  sim.world.mut(e, Stance).mode = MILITARY_MODE.IGNORE;
  sim.world.mut(e, Health).max = TOUGH_HP;
  sim.world.mut(e, Health).hitpoints = TOUGH_HP;
  return e;
}

const shelterOf = (sim: Simulation, e: Entity): Entity | undefined =>
  sim.world.tryGet(e, Sheltering)?.shelter;
const insideOf = (sim: Simulation, e: Entity): Entity | undefined => sim.world.tryGet(e, Resting)?.at;

afterEach(() => vi.restoreAllMocks());

describe('defence mode', () => {
  it('raises the alarm on a garrison building and rings the civil-defence bells once', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(10, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    sim.step();
    const first = sim.events.current().filter((ev) => ev.kind === 'defenceAlarmRaised');

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true }); // re-raise: already up
    sim.step();
    const second = sim.events.current().filter((ev) => ev.kind === 'defenceAlarmRaised');

    expect(sim.world.has(tower, DefenceMode)).toBe(true);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ entity: tower, player: P1 });
    expect(second).toHaveLength(0); // no second bell for an alarm that was already up
  });

  it('runs civilians into the tower and leaves fighters and scouts at work', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(10, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 1, 1, P1, FARMER);
    const soldier = settlerAt(sim, 2, 1, P1, SOLDIER);
    const scout = settlerAt(sim, 3, 1, P1, SCOUT);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);

    expect(insideOf(sim, farmer)).toBe(tower); // hidden inside, so the render stops drawing it
    expect(shelterOf(sim, soldier)).toBeUndefined();
    expect(shelterOf(sim, scout)).toBeUndefined();
  });

  it('shelters only up to the type capacity and leaves the overflow outside', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(10, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const civilians = [1, 2, 3].map((x) => settlerAt(sim, x, 1, P1, FARMER));

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => civilians.filter((e) => insideOf(sim, e) === tower).length >= TOWER_CAPACITY);
    sim.step();

    expect(civilians.filter((e) => shelterOf(sim, e) === tower)).toHaveLength(TOWER_CAPACITY);
  });

  it('releases everyone and stops the hiding when the last alarm drops', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(10, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 1, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    sim.step();
    expect(sim.world.has(farmer, IdleStand)).toBe(true); // under cover, it stands through its idle beats

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: false });
    sim.step();

    expect(sim.world.has(farmer, Sheltering)).toBe(false);
    expect(sim.world.has(farmer, Resting)).toBe(false); // stepped back out, drawn again
  });

  it('shoots the house bow at a raider in reach and cannot be shot back at', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(12, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    // The raider walks up only after the farmer is under cover, so the shelter run is never a flight.
    const raider = settlerAt(sim, 7, 1, P2, SOLDIER);

    stepUntil(sim, 600, () => sim.world.get(raider, Health).hitpoints < RAIDER_HP);

    expect(sim.world.get(raider, Health).hitpoints).toBeLessThan(RAIDER_HP); // arrows landed
    expect(sim.world.get(farmer, Health).hitpoints).toBe(RAIDER_HP); // never targeted behind the walls
    expect(insideOf(sim, farmer)).toBe(tower); // and never stepped out to chase
  });

  it('shoots a soldier before a nearer civilian', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(12, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    const civilian = settlerAt(sim, 6, 1, P2, FARMER);
    sim.world.mut(civilian, Stance).mode = MILITARY_MODE.IGNORE;
    const soldier = standingMark(sim, 7, 1);

    const shots = collectShots(sim, 4 * SHELTER_SHOT_PERIOD_TICKS);
    expect(shots.length).toBeGreaterThan(0);
    for (const shot of shots) expect(shot.target).toBe(soldier);
  });

  it('turns on an enemy house in reach when no enemy stands in reach', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(12, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);
    const enemyHouse = buildingAt(sim, 5 + HOUSE_BOW_RANGE / 2, 1, HUT, P2);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);

    const shots = collectShots(sim, 2 * SHELTER_SHOT_PERIOD_TICKS);
    expect(shots.length).toBeGreaterThan(0);
    for (const shot of shots) expect(shot.target).toBe(enemyHouse);
  });

  it("measures its reach from the nearest wall, so no bow outranges a long building's fire", () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(24, 6) });
    const hall = buildingAt(sim, 10, 2, HALL, P1);
    const farmer = settlerAt(sim, 8, 3, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: hall, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === hall);
    // Two nodes past the east wall, and far past the bow's reach of the hall's centre: an archer standing
    // here measures its own reach to that wall, and so does the hall.
    const raider = settlerAt(sim, 10 + HALL_HALF_LENGTH_NODES / 2 + 1, 2, P2, SOLDIER);

    const shots = collectShots(sim, SHELTER_SHOT_PERIOD_TICKS);
    expect(shots.map((shot) => shot.target)).toEqual([raider]);
  });

  it('walks a civilian out for a move order, then straight back in', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(14, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    // A load is set down before the walk starts, out where it lands.
    sim.world.add(farmer, Carrying, { goodType: RATION, amount: 1 });
    sim.enqueue(playerCommand(P1, { kind: 'moveUnit', entity: farmer, x: 20, y: 2 }));
    sim.step();
    expect(sim.world.has(farmer, PlayerOrder)).toBe(true);

    let unseen = insideOf(sim, farmer) === undefined ? 0 : 1;
    stepUntil(sim, 400, () => {
      if (insideOf(sim, farmer) !== undefined) unseen++;
      return !sim.world.has(farmer, PlayerOrder);
    });
    expect(unseen).toBe(0);
    const at = sim.world.get(farmer, Position);
    expect(nodeOfPosition(at.x, at.y)).toEqual({ hx: 20, hy: 2 });

    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    expect(insideOf(sim, farmer)).toBe(tower);
  });

  it('drops an attack order its garrison cannot walk to instead of staring past the wall', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(14, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);
    const raider = settlerAt(sim, 12, 1, P2, SOLDIER); // past the house bow's band, and never chased

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    sim.enqueue(playerCommand(P1, { kind: 'attackUnit', entity: farmer, target: raider }));
    sim.step();

    // An order is read straight off the entity by `resolveTarget`, ahead of the shelter's own band. Left
    // standing, it would aim the shooter at a target it can neither reach nor step out to.
    expect(sim.world.has(farmer, AttackOrder)).toBe(false);
    expect(insideOf(sim, farmer)).toBe(tower);
  });

  it('turns out a civilian a script hands to another player', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(12, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    stampOwner(sim.world, farmer, P2);
    sim.step();

    expect(sim.world.has(farmer, Sheltering)).toBe(false);
    expect(sim.world.has(farmer, Resting)).toBe(false);
  });

  it('puts a garrison back on the map when its tower is razed under it, without dropping the tick', () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(12, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    const farmer = settlerAt(sim, 4, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    sim.world.destroy(tower);
    sim.step();

    expect(sim.world.has(farmer, Sheltering)).toBe(false);
    expect(sim.world.has(farmer, Resting)).toBe(false);
  });

  it('leaves a civilian outside its work area at work - the alarm does not suspend the signpost rule', () => {
    // Wide enough that the far tower sits past the settler's own reach and past any signpost group it
    // could get to (there are none), so the run for cover is illegal exactly as an errand there would be.
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(100, 4) });
    const near = buildingAt(sim, 3, 1, TOWER, P1);
    const far = buildingAt(sim, 95, 1, TOWER, P1);
    const homebody = settlerAt(sim, 1, 1, P1, FARMER);
    const outlier = settlerAt(sim, 40, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.enqueueSetup({ kind: 'setDefenceMode', building: near, enabled: true });
    sim.enqueueSetup({ kind: 'setDefenceMode', building: far, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, homebody) === near);

    expect(insideOf(sim, homebody)).toBe(near); // in reach of its own tower - takes cover
    expect(shelterOf(sim, outlier)).toBeUndefined(); // out of reach of both - keeps working
  });
});

describe('shelter larder', () => {
  it("feeds a sheltering settler from the shelter's own stock", () => {
    const sim = new Simulation({ seed: 1, content: defenceContent(), map: grass(10, 4) });
    const tower = buildingAt(sim, 5, 1, TOWER, P1);
    sim.world.add(tower, Stockpile, { amounts: new Map([[RATION, 2]]) });
    const farmer = settlerAt(sim, 1, 1, P1, FARMER);

    sim.enqueueSetup({ kind: 'setDefenceMode', building: tower, enabled: true });
    stepUntil(sim, 400, () => insideOf(sim, farmer) === tower);
    setNeeds(sim, farmer, { hunger: ONE });

    const shelf = (): number => sim.world.get(tower, Stockpile).amounts.get(RATION) ?? 0;
    stepUntil(sim, 200, () => needsOf(sim, farmer).hunger < ONE);

    expect(shelf()).toBe(1);
    expect(insideOf(sim, farmer)).toBe(tower);
  });
});

describe('shelterFireRadius', () => {
  /** An anchor node well inside any map, on an even row. */
  const HX = 20;
  const HY = 4;

  it('reaches past the bow around a long building only as far as its walls hold on every side', () => {
    const content = defenceContent();
    const radius = shelterFireRadius(content, placing(content, HALL, VIKING), HX, HY) ?? 0;
    // A one-row hall reaches no further north or south than its bow; along its length it reaches more.
    expect(radius).toBe(HOUSE_BOW_RANGE);
    const nodeInReachOfAWall = (x: number, y: number): boolean =>
      Array.from({ length: 2 * HALL_HALF_LENGTH_NODES + 1 }, (_, i) => HX + i - HALL_HALF_LENGTH_NODES).some(
        (wx) => hexDistanceBetween(wx, HY, x, y) <= HOUSE_BOW_RANGE,
      );
    expect(nodeInReachOfAWall(HX, HY - radius)).toBe(true);
    expect(nodeInReachOfAWall(HX, HY - radius - 1)).toBe(false);
  });
});
