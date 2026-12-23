import { type ContentSet, HOUSE_BEHAVIOUR, hexDistanceBetween, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AttackOrder,
  addPerson,
  Building,
  CurrentAtomic,
  Engagement,
  Health,
  MoveGoal,
  Owner,
  Palisade,
  PathFollow,
  PathRequest,
  Position,
  Stance,
  Stockpile,
  setHouseBehaviour,
  UnderConstruction,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  fx,
  halfCellMapFromCells,
  nodeOfPosition,
  ONE,
  playerCombat,
  playerCommand,
  positionOfNode,
  restoreSimulation,
  type ScriptLandscapeType,
  type SimEvent,
  Simulation,
  type TerrainMap,
} from '../../../src/index.js';
import { MeleeSlots } from '../../../src/systems/conflict/melee-slots.js';
import { buildingBodyNodes } from '../../../src/systems/conflict/target-node.js';
import { combatSystem } from '../../../src/systems/index.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';

// Warriors sieging enemy BUILDINGS - the target/order/damage/priority slice: a building joins the combat
// target index (never as a seeker), takes the weapon's vs-building (HOUSE) column, and is razed at 0 HP
// through the demolish path. Auto-focus prefers units + HQ + towers on par, dropping to a plain building
// only when none of those remains in sight (user rule).

const VIKING = 1;
// The soldier trades (`jobtypes.ini` 31 / 40): body collision and the ATTACK default apply only to a job the
// content classifies as a fighter (`readviews/jobs.ts` isFighterJob, keyed on the `soldier_*` slug), so the
// test warriors must carry that slug - a civilian one would make them collisionless ghosts that stack on one
// melee slot.
const SOLDIER = 31;
const ARCHER = 40;
const P1 = 1; // the attacking player
const P2 = 2; // the defending player (owns the buildings)

const GRASS = 0;
const WATER = 1; // the barrier the islet fixture needs - an unwalkable landscape, so a separate walk component

const STONE = 1; // the HOME's build material - a bill keeps a placed site a site instead of finishing free

const HEADQUARTERS = 1;
const TOWER = 2;
const HOME = 3;
const FORT = 4; // the walled type - a 2×2 half-cell body, so contact slots exist on every face
const BARRACKS = 5; // a staffed training house, which ranks with the towers

const MELEE_VS_UNARMORED = 40;
const MELEE_VS_BUILDING = 25; // the weapon's HOUSE (material 7) column - distinct from vs-unarmored
const BOW_VS_BUILDING = 15;

/** One tribe fought across two players (the OWNER axis decides hostility), with a soldier mace carrying a
 *  distinct vs-building column and a bow, and four building types: an HQ (by `id`), a defensive tower (by
 *  `kind`), a plain home, and a walled FORT (a real `blocked` footprint) for the encircle tests.
 *  `meleeRange` narrows the mace band (the encircle tests use a strict 1 so a face saturates quickly). */
function siegeContent(opts: { meleeRange?: { min: number; max: number } } = {}): ContentSet {
  const melee = opts.meleeRange ?? { min: 1, max: 2 };
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: SOLDIER, id: 'soldier_unarmed' },
        { typeId: ARCHER, id: 'soldier_bow_short', baseJob: SOLDIER },
      ],
      buildings: [
        { typeId: HEADQUARTERS, id: 'headquarters', kind: 'storage', hitpoints: 1000 },
        {
          typeId: TOWER,
          id: 'watchtower',
          kind: 'tower',
          hitpoints: 1000,
          workers: [{ jobType: ARCHER, count: 1 }],
        },
        {
          typeId: HOME,
          id: 'home',
          kind: 'home',
          hitpoints: 1000,
          construction: [{ goodType: STONE, amount: 2 }],
        },
        {
          typeId: BARRACKS,
          id: 'barracks',
          kind: 'training',
          hitpoints: 1000,
          workers: [{ jobType: SOLDIER, count: 1 }],
        },
        {
          typeId: FORT,
          id: 'fort',
          kind: 'tower',
          hitpoints: 1000,
          workers: [{ jobType: ARCHER, count: 1 }],
          footprint: {
            blocked: [
              { dx: 0, dy: 0 },
              { dx: 1, dy: 0 },
              { dx: 0, dy: 1 },
              { dx: 1, dy: 1 },
            ],
          },
        },
      ],
      landscape: [
        { typeId: GRASS, id: 'grass', walkable: true, buildable: true },
        { typeId: WATER, id: 'water', walkable: false, buildable: false },
      ],
      weapons: [
        {
          typeId: 7,
          id: 'viking_mace',
          tribeType: VIKING,
          jobType: SOLDIER,
          minRange: melee.min,
          maxRange: melee.max,
          damage: { '0': MELEE_VS_UNARMORED, '7': MELEE_VS_BUILDING },
        },
        {
          typeId: 8,
          id: 'viking_bow',
          tribeType: VIKING,
          jobType: ARCHER,
          minRange: 3,
          maxRange: 12,
          munitionType: 1,
          speed: 3,
          damage: { '0': 20, '7': BOW_VS_BUILDING },
        },
      ],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          atomicBindings: [
            { jobType: SOLDIER, atomicId: 81, animation: 'viking_attack' },
            { jobType: ARCHER, atomicId: 81, animation: 'viking_attack' },
          ],
          jobEnables: [{ jobType: SOLDIER, kind: 'house', targetId: HOME }],
        },
      ],
      atomicAnimations: [
        { id: 'viking_attack', name: 'viking_attack', length: 4, events: [{ at: 4, type: 25 }] },
      ],
    }),
  );
}

/** An all-grass w×h-cell terrain map, upsampled to the half-cell lattice. */
function grass(width: number, height: number): TerrainMap {
  return halfCellMapFromCells({ width, height, typeIds: new Array(width * height).fill(GRASS) });
}

/** A single-post wall the siege tests stand up as a row. */
const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: STONE, amount: 1 }] },
};
/** The half-row the wall row runs along, cutting the map's south off from its north. */
const WALL_ROW = 5;

/** A grass map that admits {@link WALL} rows. */
function walledOffSouth(width: number, height: number): TerrainMap {
  return { ...grass(width, height), landscapes: { types: [WALL], placements: [] } };
}

/** A grass bank at cells `x < bankWidth`, open water beyond it, and one grass islet cell: a building on the
 *  islet has no walkable contact cell anywhere, and none in the besieger's walk component. */
function bankAndIslet(
  width: number,
  height: number,
  bankWidth: number,
  islet: { x: number; y: number },
): TerrainMap {
  const typeIds: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      typeIds.push(x < bankWidth || (x === islet.x && y === islet.y) ? GRASS : WATER);
    }
  }
  return halfCellMapFromCells({ width, height, typeIds });
}

/** An owned warrior at visual cell (x,y): its Owner + ATTACK stance make it an auto-engaging aggressor. */
function warriorAt(sim: Simulation, x: number, y: number, owner: number, jobType = SOLDIER): Entity {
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
  sim.world.add(e, Health, { hitpoints: 1_000_000, max: 1_000_000 });
  sim.world.add(e, Owner, { player: owner });
  sim.world.add(e, Stance, { mode: MILITARY_MODE.ATTACK, anchorCell: null });
  return e;
}

/** An enemy building placed directly (the test-setup exception) at visual cell (x,y) with a full HP pool
 *  (`hp` overridable - the encircle tests need a fort that outlives the whole warband's battering). */
function buildingAt(
  sim: Simulation,
  x: number,
  y: number,
  buildingType: number,
  owner: number,
  hp = 1000,
): Entity {
  const node = { hx: 2 * x, hy: 2 * y }; // cell (x,y) → its half-cell anchor node
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(node.hx, node.hy));
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level: 0 }); // placed-built
  sim.world.add(e, Health, { hitpoints: hp, max: hp });
  sim.world.add(e, Owner, { player: owner });
  return e;
}

/** The hitpoints a fresh site stands at, in the type's own full pool - what `placeBuilding` stamps. */
const FOUNDATION_HP = 1;

/** An enemy construction site at visual cell (x,y): a foundation with nothing hammered or delivered, at
 *  1 hitpoint of the type's pool. Its own {@link Stockpile} is the (empty) build hold the
 *  ConstructionSystem reads, so the build ramp actually visits it. */
function siteAt(sim: Simulation, x: number, y: number, buildingType: number, owner: number): Entity {
  const e = buildingAt(sim, x, y, buildingType, owner);
  sim.world.mut(e, Health).hitpoints = FOUNDATION_HP;
  sim.world.mut(e, Building).built = fx.fromInt(0);
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  sim.world.add(e, Stockpile, { amounts: new Map<number, number>() });
  return e;
}

describe('warriors attack enemy buildings', () => {
  it('razes an adjacent enemy building with no enemy unit present (the dormancy gate wakes)', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(6, 1) });
    warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);

    const razed: Entity[] = [];
    const died: Entity[] = [];
    for (let i = 0; i < 200 && sim.world.isAlive(home); i++) {
      sim.step();
      // The held building layer must survive every tick of the siege down to the reap.
      expect(sim.world.verifyCaches()).toEqual([]);
      for (const ev of sim.events.current()) {
        if (ev.kind === 'buildingDestroyed') razed.push(ev.entity);
        if (ev.kind === 'settlerDied') died.push(ev.entity);
      }
    }

    expect(sim.world.isAlive(home)).toBe(false); // battered down to 0 HP and reaped
    expect(razed).toContain(home); // announced as a razed BUILDING…
    expect(died).not.toContain(home); // …never as a fallen settler
    expect(playerCombat(sim.world, P2).buildingsLost).toEqual(new Map([[HOME, 1]]));
    expect(playerCombat(sim.world, P1).enemyBuildingsRazed).toEqual(new Map([[HOME, 1]])); // credited to the razer
  });

  it('razes a fresh enemy construction site - a 1-HP foundation falls to a single blow', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(6, 1) });
    warriorAt(sim, 0, 0, P1);
    const site = siteAt(sim, 1, 0, HOME, P2);

    let razed: Extract<SimEvent, { kind: 'buildingDestroyed' }> | undefined;
    for (let i = 0; i < 40 && sim.world.isAlive(site); i++) {
      sim.step();
      for (const ev of sim.events.current()) {
        if (ev.kind === 'buildingDestroyed' && ev.entity === site) razed = ev;
      }
    }

    // The build ramp runs later in the same tick than the swing that landed, so it must add what the build
    // gained and never re-set the pool - a ramp that owns the pool outright outlives any warband.
    expect(sim.world.isAlive(site)).toBe(false);
    expect(razed?.built).toBe(0); // razed at built 0 - the cue render collapses as scaffolding
    expect(playerCombat(sim.world, P2).buildingsLost.size).toBe(0); // a site that never stood is no loss
  });

  it('prefers an enemy unit over a plain building in sight (units are the high-priority tier)', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 1) });
    warriorAt(sim, 0, 0, P1);
    const enemyUnit = warriorAt(sim, 2, 0, P2); // an enemy soldier in sight
    const home = buildingAt(sim, 1, 0, HOME, P2); // a plain building even CLOSER

    // While the enemy unit lives, the plain building is never struck (unit tier wins over 'other').
    for (let i = 0; i < 40; i++) {
      sim.step();
      if (!sim.world.isAlive(enemyUnit)) break;
    }
    expect(sim.world.get(home, Health).hitpoints).toBe(sim.world.get(home, Health).max);
  });

  it('prefers HQ / tower over a nearer plain building', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 1) });
    warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2); // plain building, adjacent
    const tower = buildingAt(sim, 2, 0, TOWER, P2); // defensive tower, one cell farther

    for (let i = 0; i < 60; i++) sim.step();

    expect(sim.world.get(tower, Health).hitpoints).toBeLessThan(sim.world.get(tower, Health).max); // struck
    expect(sim.world.get(home, Health).hitpoints).toBe(sim.world.get(home, Health).max); // spared
  });

  it('passes over a house a map script made indestructible for one it can raze, yet swings at it on an order', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 1) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const tower = buildingAt(sim, 1, 0, TOWER, P2); // the tier the soldier would take first
    const home = buildingAt(sim, 3, 0, HOME, P2);
    setHouseBehaviour(sim.world, tower, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);
    combatSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(soldier, Engagement).target).toBe(home);

    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: tower });
    sim.step();
    expect(sim.world.get(soldier, AttackOrder).target).toBe(tower);
  });

  it.each([
    { house: 'tower', type: TOWER, houseNearer: true },
    { house: 'tower', type: TOWER, houseNearer: false },
    { house: 'barracks', type: BARRACKS, houseNearer: true },
    { house: 'barracks', type: BARRACKS, houseNearer: false },
  ])('picks the nearer fighter or $house ($house nearer: $houseNearer)', ({ type, houseNearer }) => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 1) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const house = buildingAt(sim, houseNearer ? 2 : 4, 0, type, P2);
    const fighter = warriorAt(sim, houseNearer ? 4 : 2, 0, P2);
    combatSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(soldier, Engagement).target).toBe(houseNearer ? house : fighter);
  });

  it.each([
    { house: 'tower', type: TOWER },
    { house: 'barracks', type: BARRACKS },
  ])('takes a $house before a nearer civilian', ({ type }) => {
    const IDLE = 0;
    const second = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 1) });
    const b = warriorAt(second, 0, 0, P1);
    warriorAt(second, 1, 0, P2, IDLE);
    const house = buildingAt(second, 3, 0, type, P2);
    combatSystem(second.world, ctxOf(second));
    expect(second.world.get(b, Engagement).target).toBe(house);
  });

  it('an attack-move pursuit turns from a retreating fighter to a nearby tower', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(24, 4) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const fighter = warriorAt(sim, 3, 0, P2);
    const tower = buildingAt(sim, 6, 1, TOWER, P2, 1_000_000);
    sim.enqueue(playerCommand(P1, { kind: 'attackMoveUnit', entity: soldier, x: 40, y: 0 }));
    sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(fighter);

    sim.enqueue(playerCommand(P2, { kind: 'moveUnit', entity: fighter, x: 44, y: 0 }));
    let turned = false;
    for (let i = 0; i < 300; i++) {
      sim.step();
      if (sim.world.tryGet(soldier, Engagement)?.target === tower) turned = true;
    }
    expect(sim.world.isAlive(fighter)).toBe(true);
    expect(turned).toBe(true);
    expect(sim.world.get(tower, Health).hitpoints).toBeLessThan(1_000_000);
    expect(sim.world.get(soldier, Engagement).target).toBe(tower);
  });

  it.each([false, true])(
    'keeps battering a tower when a fighter is nearby (explicit order: %s)',
    (ordered) => {
      const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(8, 3) });
      const soldier = warriorAt(sim, 0, 0, P1);
      const tower = buildingAt(sim, 1, 0, TOWER, P2, 1_000_000);
      const fighter = warriorAt(sim, 1, 1, P2);
      sim.world.mut(fighter, Stance).mode = MILITARY_MODE.IGNORE;
      sim.world.add(soldier, Engagement, { target: tower, repathAt: 0 });
      if (ordered) sim.enqueue(playerCommand(P1, { kind: 'attackUnit', entity: soldier, target: tower }));
      for (let i = 0; i < 100; i++) sim.step();
      expect(sim.world.get(soldier, Engagement).target).toBe(tower);
      expect(sim.world.get(tower, Health).hitpoints).toBeLessThan(1_000_000);
      if (ordered) expect(sim.world.get(soldier, AttackOrder).target).toBe(tower);
    },
  );

  it('honours an explicit attack order on a building beyond sight radius', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(24, 1) });
    const soldier = warriorAt(sim, 0, 0, P1);
    // Node distance 40 - far beyond SIGHT_RADIUS_NODES (16), so ATTACK-stance auto-engagement can never
    // acquire it: only the order itself can drive this siege (the regression: attackUnit once rejected any
    // non-Settler target, silently dropping the order, while an in-sight fixture let auto-engage mask it).
    const home = buildingAt(sim, 20, 0, HOME, P2);

    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home });
    sim.step();
    expect(sim.world.has(soldier, AttackOrder)).toBe(true); // the order is stamped, not dropped

    // Enough ticks to walk across the map AND land the ~40 swings (× 4-tick swing) that raze a 1000-HP home.
    for (let i = 0; i < 900 && sim.world.isAlive(home); i++) sim.step();
    expect(sim.world.isAlive(home)).toBe(false);
  });

  it('lets a ranged warrior batter a building from afar', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(12, 1) });
    warriorAt(sim, 0, 0, P1, ARCHER);
    const home = buildingAt(sim, 6, 0, HOME, P2); // beyond melee, within bow reach

    const before = sim.world.get(home, Health).hitpoints;
    for (let i = 0; i < 120 && sim.world.get(home, Health).hitpoints === before; i++) sim.step();

    expect(sim.world.get(home, Health).hitpoints).toBeLessThan(before);
  });

  it('never lets wildlife (an unowned attacker) target a building', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(6, 1) });
    // An unowned viking "soldier" - no Owner, so not a player's warrior. It carries a weapon but no side.
    const feral = sim.world.create();
    sim.world.add(feral, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
    addPerson(sim.world, feral, {
      tribe: VIKING,
      jobType: SOLDIER,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    sim.world.add(feral, Health, { hitpoints: 1000, max: 1000 });
    const home = buildingAt(sim, 1, 0, HOME, P2);

    for (let i = 0; i < 60; i++) sim.step();

    expect(sim.world.get(home, Health).hitpoints).toBe(sim.world.get(home, Health).max);
  });

  // The FORT placed at visual cell (3,3): anchor node (6,6), body nodes (6,6),(7,6),(6,7),(7,7) - a 2×2
  // half-cell block with ten contact cells a map point off (the melee-1 slots) on every side.
  const FORT_WALLS: readonly (readonly [number, number])[] = [
    [6, 6],
    [7, 6],
    [6, 7],
    [7, 7],
  ];

  /** The half-cell node a settler stands on. */
  function nodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
    const p = sim.world.get(e, Position);
    return nodeOfPosition(p.x, p.y);
  }

  /** Map-point distance from a settler's node to the fort's nearest wall cell. */
  function distToFort(sim: Simulation, e: Entity): number {
    const n = nodeOf(sim, e);
    let min = Number.POSITIVE_INFINITY;
    for (const [wx, wy] of FORT_WALLS) min = Math.min(min, hexDistanceBetween(n.hx, n.hy, wx, wy));
    return min;
  }

  it('encircles a walled building: the warband mans contact slots on every face, not just the near one', () => {
    const sim = new Simulation({
      seed: 1,
      content: siegeContent({ meleeRange: { min: 1, max: 1 } }),
      map: grass(7, 7),
    });
    buildingAt(sim, 3, 3, FORT, P2, 1_000_000); // outlives the whole warband's battering
    const soldiers: Entity[] = [];
    for (const [x, y] of [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
    ] as const) {
      soldiers.push(warriorAt(sim, x, y, P1));
    }

    for (let i = 0; i < 400; i++) sim.step();

    // Each of the 8 soldiers mans its own contact cell around the 2×2 body - the whole warband wrapped
    // around the fort. A single-face slot deal could only ever fill the west band and left the rest holding
    // behind it.
    const manned = soldiers.filter((s) => distToFort(sim, s) === 1);
    expect(manned.length).toBe(8);
    const slots = manned.map((s) => {
      const p = sim.world.get(s, Position);
      const n = nodeOfPosition(p.x, p.y);
      return `${n.hx},${n.hy}`;
    });
    expect(new Set(slots).size).toBe(8);
  });

  it('holds surplus chasers idle (no nav state) once every face slot is manned', () => {
    const sim = new Simulation({
      seed: 1,
      content: siegeContent({ meleeRange: { min: 1, max: 1 } }),
      map: grass(7, 7),
    });
    buildingAt(sim, 3, 3, FORT, P2, 1_000_000);
    const soldiers: Entity[] = [];
    for (const [x, y] of [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [0, 5],
      [0, 6],
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
      [1, 6],
    ] as const) {
      soldiers.push(warriorAt(sim, x, y, P1));
    }

    for (let i = 0; i < 400; i++) sim.step();

    // 12 chasers, 10 slots: the surplus stands fast with NO nav components - the render sprite-state rule
    // (PathFollow/PathRequest/MoveGoal ⇒ walking) then reads it as idle, not frozen mid-stride.
    const front = soldiers.filter((s) => distToFort(sim, s) === 1);
    expect(front.length).toBe(10);
    const held = soldiers.filter((s) => distToFort(sim, s) > 1);
    expect(held.length).toBe(2);
    for (const s of held) {
      expect(sim.world.has(s, MoveGoal)).toBe(false);
      expect(sim.world.has(s, PathFollow)).toBe(false);
      expect(sim.world.has(s, PathRequest)).toBe(false);
    }
  });

  it.each([false, true])(
    'a nearer besieger takes an unoccupied front reservation (created first: %s)',
    (nearFirst) => {
      const content = siegeContent({ meleeRange: { min: 1, max: 1 } });
      const sim = new Simulation({ seed: 1, content, map: grass(24, 14) });
      const terrain = sim.terrain;
      if (terrain === undefined) throw new Error('expected terrain');
      const fort = buildingAt(sim, 3, 3, FORT, P2, 1_000_000);
      const makeNear = () => warriorAt(sim, 5, 3, P1);
      let near = nearFirst ? makeNear() : undefined;
      const slots = new MeleeSlots(sim.world, ctxOf(sim), terrain);
      const body = buildingBodyNodes(sim.world, ctxOf(sim), terrain, fort);
      const cells = slots
        .encircleCells(fort, body, { minRange: 1, maxRange: 1 })
        .filter((c) => slots.isOpen(c));
      const reservers = new Map(
        cells.map((cell, i) => {
          const far = warriorAt(sim, 16 + (i % 5), 2 + Math.floor(i / 5), P1);
          sim.world.add(far, AttackOrder, { target: fort });
          sim.world.add(far, Engagement, { target: fort, repathAt: 1000 });
          sim.world.add(far, MoveGoal, { cell });
          return [cell, far] as const;
        }),
      );
      near ??= makeNear();
      sim.world.add(near, AttackOrder, { target: fort });
      const restored = restoreSimulation(exportSaveGame(sim), { content, map: grass(24, 14) });
      combatSystem(sim.world, ctxOf(sim));
      combatSystem(restored.world, ctxOf(restored));
      const chosen = sim.world.get(near, MoveGoal).cell;
      const previous = reservers.get(chosen);
      expect(previous).toBeDefined();
      if (previous === undefined) throw new Error('expected a reserved front cell');
      expect(sim.world.tryGet(previous, MoveGoal)?.cell).not.toBe(chosen);
      expect(hexDistanceBetween(10, 6, terrain.xOf(chosen), terrain.yOf(chosen))).toBeLessThanOrEqual(2);
      expect(sim.world.get(previous, Engagement).target).toBe(fort);
      for (let i = 0; i < 120; i++) {
        sim.step();
        restored.step();
      }
      expect(restored.hashState()).toBe(sim.hashState());
      expect(sim.world.verifyCaches()).toEqual([]);
    },
  );

  it('walks up its own bank to a firing cell rather than giving up on a target across water', () => {
    // The release refuses only the cells a unit cannot stand on, never the target itself. A bow band reaches
    // past the water, so contact cells on the archer's OWN bank are in it: it must advance to one and shoot.
    // Deciding the release from the target's bank instead would send an archer with a live shot home.
    const sim = new Simulation({
      seed: 1,
      content: siegeContent(),
      map: bankAndIslet(10, 5, 4, { x: 8, y: 2 }),
    });
    warriorAt(sim, 0, 2, P1, ARCHER); // 16 nodes out - inside sight, outside the bow's 12-node band
    const home = buildingAt(sim, 8, 2, HOME, P2);

    for (let i = 0; i < 200 && sim.world.get(home, Health).hitpoints === 1000; i++) sim.step();

    expect(sim.world.get(home, Health).hitpoints).toBeLessThan(1000);
  });

  it('deals no slot under a neighbouring body: an ordered siege routes around, never cancels', () => {
    const sim = new Simulation({
      seed: 1,
      content: siegeContent({ meleeRange: { min: 1, max: 1 } }),
      map: grass(8, 3),
    });
    const fort = buildingAt(sim, 4, 1, FORT, P2, 1_000_000);
    buildingAt(sim, 3, 1, FORT, P1); // the attacker's own fort hugging the target's west face
    const soldier = warriorAt(sim, 1, 1, P1);

    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: fort });
    // The target's whole west contact band lies under the friendly fort's body - statically walkable
    // grass, blocked only by the dynamic nav overlay, and routing denies a stand-in for such a goal.
    // Dealing one of those cells would fail the route and silently cancel the attack order; the slot
    // deal must skip them, so the soldier walks around to an open face and lands its swings.
    const before = sim.world.get(fort, Health).hitpoints;
    for (let i = 0; i < 300 && sim.world.get(fort, Health).hitpoints === before; i++) sim.step();
    expect(sim.world.get(fort, Health).hitpoints).toBeLessThan(before);
  });

  it('swings on the tick it arrives, goal not yet retired - it does not pace between two slots', () => {
    const sim = new Simulation({
      seed: 1,
      content: siegeContent({ meleeRange: { min: 1, max: 1 } }),
      map: grass(7, 7),
    });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('fixture has no map');
    buildingAt(sim, 3, 3, FORT, P2, 1_000_000);
    const soldier = warriorAt(sim, 2, 3, P1); // node (5,6): one west of the fort's (6,6) wall - a contact cell

    // The state the schedule leaves a chaser in on the tick its last leg lands: movement has taken its route
    // away, but the goal that walked it there is retired only by NEXT tick's planner, which runs before
    // combat. Combat is driven directly here, because a `step()` would retire the goal before combat saw it.
    sim.world.add(soldier, Engagement, { repathAt: 0 }); // the cadence expires this tick too
    sim.world.add(soldier, MoveGoal, { cell: terrain.nodeAt(5, 6) });

    combatSystem(sim.world, ctxOf(sim));

    // Read as still travelling it could not swing, and the chase re-dealt it a slot - never its own, which
    // its standing body marks as taken - walking it off the cell it was already fighting from, for the next
    // cadence to walk it back.
    expect(sim.world.has(soldier, CurrentAtomic)).toBe(true); // swinging…
    expect(sim.world.has(soldier, MoveGoal)).toBe(false); // …instead of aimed at the next contact cell
  });
});

describe('a besieger turns to an enemy fighter', () => {
  /** Long enough for a few blows, and for a walker's look, which comes every 8 ticks. */
  const TURN_TICKS = 40;
  const IDLE = 0;
  /** The second row, where an enemy stands beside the besieger without blocking the home. */
  const SIDE_ROW = 1;
  /** A siege window: longer than giving an enemy up takes, shorter than a given-up enemy is remembered. */
  const SIEGE_TICKS = 120;
  /** How often an archer behind a wall looses an arrow at the besieger. */
  const ARROW_TICKS = 20;
  /** How often an enemy fighter beside the besieger strikes it. */
  const BLOW_TICKS = 10;
  /** A home no siege window brings down. */
  const STURDY_HP = 1_000_000;
  /** Where an enemy walks off to, well past the leash a fighter turned aside keeps around its ordered
   *  building: DEFEND_LEASH_NODES and the weapon's reach, 42 map points, 21 cells along a row. */
  const FAR_X = 40;
  const ASIDE_LEASH_CELLS = 1 + 21;
  /** Well into the chase, so the leash is what stops it. */
  const SIDE_CHASE_CELLS = 12;
  /** Within the leash again, yet out of the soldier's reach. */
  const RETURN_X = 6;
  /** Ample ticks a walker takes for one cell. */
  const WALK_TICKS_PER_CELL = 20;

  /** A warrior battering a home beside it, and an enemy fighter that never walks up by itself at cell
   *  (x, y). */
  function siege(x: number, y: number): { sim: Simulation; soldier: Entity; home: Entity; enemy: Entity } {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(10, 2) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
    const enemy = warriorAt(sim, x, y, P2);
    sim.world.mut(enemy, Stance).mode = MILITARY_MODE.IGNORE;
    return { sim, soldier, home, enemy };
  }

  it('leaves the building it strikes for an enemy fighter that steps up to it', () => {
    const { sim, soldier, enemy } = siege(0, SIDE_ROW);
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
  });

  it('keeps striking while the enemy fighter only stands in sight', () => {
    const { sim, soldier, home } = siege(6, 0);
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
  });

  it('on its way to a building, turns to an enemy fighter in sight', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(10, 2) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 8, 0, HOME, P2);
    sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
    const enemy = warriorAt(sim, 4, SIDE_ROW, P2);
    sim.world.mut(enemy, Stance).mode = MILITARY_MODE.IGNORE;
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
  });

  it('holds a plain attack order on the building through an enemy fighter beside it and its blows', () => {
    const { sim, soldier, home, enemy } = siege(0, SIDE_ROW);
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home });
    for (let i = 0; i < TURN_TICKS; i++) {
      sim.step();
      if (i % BLOW_TICKS === 0)
        resolveCombatHit(sim.world, ctxOf(sim), enemy, soldier, { damage: 1 }, [], 'melee');
    }
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);
    expect(sim.world.get(enemy, Health).hitpoints).toBe(sim.world.get(enemy, Health).max);
  });

  it('fights the fighter first under an assault on the building, then takes the building up again', () => {
    const { sim, soldier, home, enemy } = siege(0, SIDE_ROW);
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);

    sim.world.mut(enemy, Owner).player = P1; // no longer an enemy
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
  });

  it('turns on an archer that shoots it from afar under an assault on the building, keeping the order', () => {
    const { sim, soldier, home, enemy } = siege(8, SIDE_ROW);
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    sim.step();
    resolveCombatHit(sim.world, ctxOf(sim), enemy, soldier, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);
  });

  it('lets an archer behind a wall go and takes the building up again, the order kept', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: walledOffSouth(10, 6) });
    for (let hx = 0; hx < 20; hx++) {
      sim.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL.typeId,
        x: hx,
        y: WALL_ROW,
        tribe: VIKING,
        owner: P2,
      });
    }
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);
    const archer = warriorAt(sim, 4, 4, P2, ARCHER);
    sim.world.mut(archer, Stance).mode = MILITARY_MODE.IGNORE;
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    const wallsBeforeArrows = [...sim.world.query(Palisade)];
    sim.world.add(home, Health, { hitpoints: STURDY_HP, max: STURDY_HP });
    resolveCombatHit(sim.world, ctxOf(sim), archer, soldier, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(soldier, Engagement).target).toBe(archer);
    const underArrows = (i: number): void => {
      sim.step();
      if (i % ARROW_TICKS === 0)
        resolveCombatHit(sim.world, ctxOf(sim), archer, soldier, { damage: 1 }, [], 'projectile');
    };
    for (let i = 0; i < SIEGE_TICKS; i++) underArrows(i); // the walled-off archer is given up
    let onHome = 0;
    for (let i = 0; i < SIEGE_TICKS; i++) {
      underArrows(i); // and its arrows turn the soldier no more
      if (sim.world.tryGet(soldier, Engagement)?.target === home) onHome++;
    }
    expect(onHome).toBe(SIEGE_TICKS);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);
    expect([...sim.world.query(Palisade)]).toEqual(wallsBeforeArrows); // no wall broken for the archer
  });

  it('lets a fighter it turned aside to go past a leash around the assaulted building, and takes the building up again', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(FAR_X + 2, 2) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);
    sim.world.add(home, Health, { hitpoints: STURDY_HP, max: STURDY_HP });
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    const enemy = warriorAt(sim, 0, SIDE_ROW, P2);
    sim.world.mut(enemy, Stance).mode = MILITARY_MODE.IGNORE;
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);

    // The enemy walks off, never to be caught, and the soldier follows only so far.
    const far = nodeOfPosition(fx.fromInt(FAR_X), fx.fromInt(SIDE_ROW));
    sim.enqueue(playerCommand(P2, { kind: 'moveUnit', entity: enemy, x: far.hx, y: far.hy }));
    let farthest = 0;
    for (let i = 0; i < FAR_X * WALK_TICKS_PER_CELL; i++) {
      sim.step();
      farthest = Math.max(farthest, fx.toInt(sim.world.get(soldier, Position).x));
    }
    expect(farthest).toBeGreaterThan(SIDE_CHASE_CELLS);
    expect(farthest).toBeLessThanOrEqual(ASIDE_LEASH_CELLS);
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);

    // Back within the leash, the enemy that strikes it is answered again.
    sim.world.add(enemy, Position, { x: fx.fromInt(RETURN_X), y: fx.fromInt(SIDE_ROW) });
    resolveCombatHit(sim.world, ctxOf(sim), enemy, soldier, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
  });

  it('keeps its assault when the enemy it turned aside to falls while its route there is still asked', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: walledOffSouth(10, 6) });
    for (let hx = 0; hx < 20; hx++) {
      sim.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL.typeId,
        x: hx,
        y: WALL_ROW,
        tribe: VIKING,
        owner: P2,
      });
    }
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);
    sim.world.add(home, Health, { hitpoints: STURDY_HP, max: STURDY_HP });
    const archer = warriorAt(sim, 4, 4, P2, ARCHER);
    sim.world.mut(archer, Stance).mode = MILITARY_MODE.IGNORE;
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    resolveCombatHit(sim.world, ctxOf(sim), archer, soldier, { damage: 1 }, [], 'projectile');
    // The chase re-aims at the walled-off archer; the archer falls before the refused route is read.
    const chasing = (): boolean => sim.world.has(soldier, MoveGoal);
    for (let i = 0; i < TURN_TICKS && !chasing(); i++) sim.step();
    expect(chasing()).toBe(true);
    expect(sim.world.get(soldier, Engagement).target).toBe(archer);
    sim.world.mut(archer, Owner).player = P1;
    for (let i = 0; i < TURN_TICKS; i++) sim.step();
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
  });

  it('answers a blow on a comrade near it under an assault on the building, the order kept', () => {
    const { sim, soldier, home, enemy } = siege(4, SIDE_ROW);
    sim.enqueueSetup({ kind: 'attackUnit', entity: soldier, target: home, assault: true });
    const comrade = warriorAt(sim, 3, SIDE_ROW, P1);
    sim.world.mut(comrade, Stance).mode = MILITARY_MODE.IGNORE;
    sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(home);
    resolveCombatHit(sim.world, ctxOf(sim), enemy, comrade, { damage: 1 }, [], 'melee');
    sim.step();
    expect(sim.world.get(soldier, Engagement).target).toBe(enemy);
    expect(sim.world.get(soldier, AttackOrder).target).toBe(home);
  });

  it('turns on a fighter that strikes it, though the building it holds stands nearer', () => {
    const sim = new Simulation({ seed: 1, content: siegeContent(), map: grass(10, 1) });
    const soldier = warriorAt(sim, 0, 0, P1);
    const home = buildingAt(sim, 1, 0, HOME, P2);
    const attacker = warriorAt(sim, 3, 0, P2);
    const civilian = warriorAt(sim, 4, 0, P2, IDLE);
    sim.world.add(soldier, Engagement, { repathAt: sim.tick, target: home });
    resolveCombatHit(sim.world, ctxOf(sim), civilian, soldier, { damage: 1 }, [], 'melee');
    expect(sim.world.get(soldier, Engagement).target).toBe(home); // a civilian's blow does not take it off
    resolveCombatHit(sim.world, ctxOf(sim), attacker, soldier, { damage: 1 }, [], 'melee');
    expect(sim.world.get(soldier, Engagement).target).toBe(attacker);
  });
});
