import { type ContentSet, parseContentSet, WeaponType } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AttackOrder,
  addCurrentAtomic,
  addPerson,
  Building,
  CurrentAtomic,
  DeferredOrder,
  Engagement,
  Equipment,
  EquipOrder,
  Garrison,
  Health,
  IdleStand,
  JobAssignment,
  MoveGoal,
  Owner,
  Position,
  Projectile,
  Resting,
  Settler,
  Stance,
  Stockpile,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, nodeOfPosition, ONE, Simulation } from '../../../src/index.js';
import type { NodeId } from '../../../src/nav/terrain/index.js';
import { garrisonReach, TOWER_RANGE_BONUS_NODES } from '../../../src/systems/conflict/tower-post.js';
import { plannerSystem } from '../../../src/systems/index.js';
import { razeBuilding } from '../../../src/systems/lifecycle/cleanup.js';
import { MILITARY_MODE, WEAPON_MAIN_TYPE } from '../../../src/systems/readviews/index.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf, grassMap } from '../../fixtures/needs.js';
import { needsOf, setNeeds } from '../../fixtures/settler.js';

/**
 * The tower garrison: a bow soldier posted to a watchtower walks in, holds it, and shoots from cover at
 * the tower's extended reach without ever stepping out. `houses.ini` gives the towers exactly these posts
 * (`logicworker 40 3`/`41 3` on `tower 00`, 4/4 on `tower 01`). The reach bonus and its origin at the
 * tower's nearest wall are owner rules; the shelter from enemy fire is the approximation the feature names
 * (see `systems/conflict/tower-post.ts`).
 *
 * The fixture mirrors that shape at fixture scale: a `tower` kind employing the base soldier class plus a
 * hauler, and a bow for that class whose plain reach is short enough that the tower's bonus is what decides.
 */

const VIKING = 1;
const HUMAN = 0;
const ENEMY = 1;
const CIVILIST_JOB = 6;
const CARRIER_JOB = 24;
const SOLDIER_JOB = 31;
const TOWER_TYPE = 92;
const HEADQUARTERS_TYPE = 1;
const FOOD_GOOD = 3;
/** The fixture's boots (`shoes`), wearable by every man. */
const SHOES_GOOD = 8;
const MEAD_GOOD = 13;
/** The fixture's small food potion, a draught of its own that takes no garrison down. */
const POTION_GOOD = 14;
/** Enough for a fetch across the map and the walk back up the tower. */
const GEAR_ERRAND_TICKS = 800;
/** The garrison bow: `maxRange 4` plain, so a target at 8 nodes is reachable only from the tower
 *  (4 + {@link TOWER_RANGE_BONUS_NODES} = 8) - the bonus, not the bow, is what lands the shot. */
const GARRISON_BOW_RANGE = 4;
const ARROW_MUNITION = 1;
/** Well over the drive threshold - a garrison this hungry leaves the tower for the larder. */
const STARVING = fx.div(fx.fromInt(9), fx.fromInt(10));
/** Over the drive threshold, with hunger left at zero so the sleep rung is the one that fires. */
const EXHAUSTED = fx.div(fx.fromInt(9), fx.fromInt(10));
const SLEEP_ATOMIC = 8;
/** Long enough for the walk to the door plus the step inside. */
const WALK_TICKS = 120;

/** The fixture tower's body: its anchor alone by default, so a route can still leave it. */
type TowerBody = readonly { readonly dx: number; readonly dy: number }[];
const ANCHOR_ONLY: TowerBody = [{ dx: 0, dy: 0 }];
/** A body walling the anchor in on every side, as the real towers' footprints do. */
const SOLID_BODY: TowerBody = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ dx, dy })));

function towerContent(body: TowerBody = ANCHOR_ONLY): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: TOWER_TYPE,
          id: 'tower',
          kind: 'tower',
          // The real shape: the fighting-class posts plus the haulers that keep the tower stocked.
          workers: [
            { jobType: SOLDIER_JOB, count: 1 },
            { jobType: CARRIER_JOB, count: 1 },
          ],
          stock: [{ goodType: FOOD_GOOD, capacity: 25, input: false }],
          // A door two nodes off the anchor: without it the interaction cell IS the tower tile and every
          // "he stands on the post, not the doorstep" assertion below would hold vacuously.
          footprint: { blocked: [...body], door: { dx: 2, dy: 0 } },
        },
      ],
      weapons: [
        ...base.weapons,
        {
          typeId: 20,
          id: 'test_garrison_bow',
          tribeType: VIKING,
          jobType: SOLDIER_JOB,
          munitionType: ARROW_MUNITION,
          speed: 8,
          minRange: 2,
          maxRange: GARRISON_BOW_RANGE,
          // Column 7 is the vs-building one, so an attacker that cannot reach the garrison can still
          // batter the tower it hides in.
          damage: { '0': 400, '7': 400 },
        },
      ],
    }),
  );
}

function simWithTower(body?: TowerBody): Simulation {
  return new Simulation({ seed: 1, content: towerContent(body), map: grassMap(24, 8) });
}

/** The tower's life pool - deep enough to outlast the exchanges below, so no test's tower is razed
 *  out from under its garrison mid-run. */
const TOWER_HITPOINTS = 1_000_000;

function towerAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, TOWER_TYPE, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

/** A built headquarters stocked with food - the larder a hungry garrison walks out to. */
function larderAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, HEADQUARTERS_TYPE, VIKING),
    built: ONE,
    level: 0,
  });
  sim.world.add(e, Owner, { player: HUMAN });
  sim.world.add(e, Stockpile, { amounts: new Map([[FOOD_GOOD, 5]]) });
  return e;
}

function settlerAt(
  sim: Simulation,
  jobType: number,
  x: number,
  y: number,
  owner = HUMAN,
  hitpoints = 2000,
): Entity {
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
  sim.world.add(e, Health, { hitpoints, max: hitpoints });
  sim.world.add(e, Owner, { player: owner });
  sim.world.add(e, Stance, { mode: MILITARY_MODE.ATTACK, anchorCell: null });
  return e;
}

/** Deep enough that a two-hundred-tick exchange wounds but never kills - a reaped corpse would take its
 *  Health component with it and the assertions could not read the wound. */
const TOUGH = 1_000_000;

function run(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step();
}

/** The lowest `hitpoints` of `e` over `ticks` ticks. A fed settler heals between volleys, so the wound is
 *  read as it lands rather than off the end state. */
function lowestHitpoints(sim: Simulation, ticks: number, e: Entity): number {
  let lowest = sim.world.get(e, Health).hitpoints;
  for (let i = 0; i < ticks; i++) {
    sim.step();
    lowest = Math.min(lowest, sim.world.get(e, Health).hitpoints);
  }
  return lowest;
}

/** Post `soldier` to `tower` and run until he is up there (or the walk budget runs out). */
function manTheTower(sim: Simulation, soldier: Entity, tower: Entity): void {
  sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });
  run(sim, WALK_TICKS);
}

/** The terrain node id under tile `(x, y)` - the id space an order's `returnTo` is compared in. */
function terrainNodeAt(sim: Simulation, x: number, y: number): NodeId {
  const n = nodeOfPosition(fx.fromInt(x), fx.fromInt(y));
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('mapped sim expected');
  return terrain.nodeAtClamped(n.hx, n.hy);
}

function tileOf(sim: Simulation, e: Entity): { x: number; y: number } {
  const p = sim.world.get(e, Position);
  return { x: fx.toInt(p.x), y: fx.toInt(p.y) };
}

describe('the tower garrison - taking the post', () => {
  it('posts a soldier of the tower’s own fighting class and walks him inside', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);

    manTheTower(sim, soldier, tower);

    expect(sim.world.tryGet(soldier, JobAssignment)).toEqual({ workplace: tower });
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
    expect(sim.world.tryGet(soldier, Resting)?.at).toBe(tower); // inside, so the render hides him
    // Manning moves him onto the tower's own tile, which is what the shot is measured and loosed from.
    expect(tileOf(sim, soldier)).toEqual(tileOf(sim, tower));
    expect(sim.world.get(soldier, Settler).jobType).toBe(SOLDIER_JOB); // still his own class
  });

  it('refuses a civilian the post and puts him on the hauler slot instead', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const civilian = settlerAt(sim, CIVILIST_JOB, 2, 3);

    // The right-click priority a tower offers a non-fighter: its own class is never on the list, so the
    // command only ever reaches the hauler slot.
    sim.enqueueSetup({
      kind: 'assignWorker',
      entity: civilian,
      building: tower,
      jobPriority: [SOLDIER_JOB, CARRIER_JOB],
    });
    run(sim, 2);

    expect(sim.world.get(civilian, Settler).jobType).toBe(CARRIER_JOB);
    expect(sim.world.has(civilian, Garrison)).toBe(false);
  });

  it('stands the garrison down when its tower is razed', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    const rubble = tileOf(sim, soldier);

    razeBuilding(sim.world, ctxOf(sim), tower);
    run(sim, 2);

    expect(sim.world.has(soldier, Garrison)).toBe(false);
    expect(sim.world.has(soldier, Resting)).toBe(false);
    // He keeps the tile he was standing on - the footprint went down with the tower, and there is no
    // doorstep left to put him back on.
    expect(tileOf(sim, soldier)).toEqual(rubble);
  });
});

describe('the tower garrison - calling the posting off', () => {
  it('a walk order releases the garrison, and he stays off the wall', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    expect(sim.world.has(soldier, IdleStand)).toBe(true); // standing the watch through his idle beats

    sim.enqueueSetup({ kind: 'moveUnit', entity: soldier, x: 2, y: 6 });
    sim.step();
    expect(sim.world.has(soldier, Garrison)).toBe(false); // the order does not wait for his beat
    run(sim, 40);

    expect(sim.world.has(soldier, JobAssignment)).toBe(false); // the posting is cancelled outright
    expect(sim.world.has(soldier, Garrison)).toBe(false); // off the wall, so no reach bonus, no cover
    expect(sim.world.has(soldier, Resting)).toBe(false); // and drawn again
    expect(tileOf(sim, soldier)).not.toEqual(tileOf(sim, tower));

    // Without the release the post would pull him straight back the tick the order retires.
    run(sim, 400);
    expect(sim.world.has(soldier, JobAssignment)).toBe(false);
    expect(sim.world.has(soldier, Garrison)).toBe(false);
    expect(tileOf(sim, soldier)).not.toEqual(tileOf(sim, tower));
  });

  it('an explicit unassignWorker releases him exactly as the walk order does', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);

    sim.enqueueSetup({ kind: 'unassignWorker', entity: soldier });
    sim.step();

    expect(sim.world.has(soldier, JobAssignment)).toBe(false);
    expect(sim.world.has(soldier, Garrison)).toBe(false);
    expect(sim.world.has(soldier, Resting)).toBe(false);
    expect(tileOf(sim, soldier)).not.toEqual(tileOf(sim, tower)); // back on the doorstep, not the post
    expect(sim.world.get(soldier, Settler).jobType).toBe(SOLDIER_JOB); // still a soldier

    run(sim, 400);
    expect(sim.world.has(soldier, JobAssignment)).toBe(false); // and the post never reclaims him
  });

  it('releases a garrison still on his way to the tower', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });
    run(sim, 4); // walking to the door, not up there yet

    sim.enqueueSetup({ kind: 'moveUnit', entity: soldier, x: 2, y: 6 });
    run(sim, 400);

    expect(sim.world.has(soldier, JobAssignment)).toBe(false);
    expect(sim.world.has(soldier, Garrison)).toBe(false);
  });

  it('leaves an ordinary worker of the same tower his job', () => {
    // The release is post-scoped: sending a hauler somewhere is the old "go there, then back to work",
    // and only the man whose work IS the watch loses his workplace.
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const hauler = settlerAt(sim, CARRIER_JOB, 2, 3);
    sim.enqueueSetup({ kind: 'assignWorker', entity: hauler, building: tower, jobPriority: [CARRIER_JOB] });
    run(sim, 4);

    sim.enqueueSetup({ kind: 'moveUnit', entity: hauler, x: 2, y: 6 });
    run(sim, 40);

    expect(sim.world.tryGet(hauler, JobAssignment)).toEqual({ workplace: tower });
  });

  it('an order parked behind a meal takes him off the tile the tick it finally fires', () => {
    // A deferred order re-dispatches AFTER the planner has run, so a release that left the tile to the
    // re-plan would leave a man standing on a post he no longer holds - and that same tick's combat pass
    // would still read him as sheltered, untargetable out in the open.
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    sim.world.add(tower, Stockpile, { amounts: new Map([[FOOD_GOOD, 5]]) });
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    setNeeds(sim, soldier, { hunger: STARVING });
    for (let i = 0; i < WALK_TICKS && !sim.world.has(soldier, CurrentAtomic); i++) sim.step();
    expect(sim.world.has(soldier, CurrentAtomic)).toBe(true); // eating at his post

    sim.enqueueSetup({ kind: 'moveUnit', entity: soldier, x: 2, y: 6 });
    sim.step();
    expect(sim.world.has(soldier, DeferredOrder)).toBe(true); // parked behind the meal, not discarded
    for (let i = 0; i < WALK_TICKS && sim.world.has(soldier, DeferredOrder); i++) sim.step();

    expect(sim.world.has(soldier, DeferredOrder)).toBe(false); // it fired this tick
    expect(sim.world.has(soldier, JobAssignment)).toBe(false);
    expect(sim.world.has(soldier, Garrison)).toBe(false);
    expect(tileOf(sim, soldier)).not.toEqual(tileOf(sim, tower));
  });
});

describe('the tower garrison - where the watch sits in the drive ladder', () => {
  it('climbs the tower even under a DEFEND stance - the post is the more specific standing order', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });
    run(sim, 2); // after the posting: it re-idles him, which re-stamps his stance to the class default
    sim.enqueueSetup({ kind: 'setStance', entity: soldier, mode: MILITARY_MODE.DEFEND });

    run(sim, WALK_TICKS);

    // Below the watch, the DEFEND rung would return and freeze him on the tile the stance was set on.
    expect(sim.world.get(soldier, Stance).mode).toBe(MILITARY_MODE.DEFEND);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
    expect(tileOf(sim, soldier)).toEqual(tileOf(sim, tower));
  });

  it('runs a player equip errand first - the watch waits for the man to come back with his gear', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });
    run(sim, 2);
    // The errand outranks the watch, so it holds him off the tower for as long as it lasts. Stamped
    // rather than ordered: what is under test is the rung order, not where the gear comes from.
    sim.world.add(soldier, EquipOrder, {
      group: 'weapon',
      slot: 0,
      goodType: null,
      returnTo: terrainNodeAt(sim, 2, 3),
      stage: 'acquire',
      issuer: 'player',
      queued: [],
    });

    run(sim, WALK_TICKS);

    expect(sim.world.has(soldier, Garrison)).toBe(false);
    expect(sim.world.tryGet(soldier, JobAssignment)).toEqual({ workplace: tower }); // still posted
  });
});

describe('the tower garrison - fetching gear', () => {
  /** A pile of two units on the far side of the map from the tower. */
  function pileAt(sim: Simulation, goodType: number, x: number, y: number): Entity {
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
    sim.world.add(e, Stockpile, { amounts: new Map([[goodType, 2]]) });
    sim.world.add(e, Owner, { player: HUMAN });
    return e;
  }

  it('steps down from the tower for a player equip order and comes back wearing the gear', () => {
    const sim = simWithTower(SOLID_BODY);
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
    pileAt(sim, SHOES_GOOD, 18, 3);

    sim.enqueueSetup({ kind: 'equipGood', entity: soldier, group: 'boots', slot: 0, goodType: SHOES_GOOD });
    run(sim, GEAR_ERRAND_TICKS);

    expect(sim.world.tryGet(soldier, Equipment)?.boots?.goodType).toBe(SHOES_GOOD);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower); // back on the wall
  });

  it('is left on the wall by the assistant, which dresses the men below', () => {
    const sim = simWithTower(SOLID_BODY);
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    const below = settlerAt(sim, SOLDIER_JOB, 2, 5);
    pileAt(sim, SHOES_GOOD, 18, 3);

    sim.enqueueSetup({ kind: 'setAssistantGrant', player: HUMAN, goodType: SHOES_GOOD, enabled: true });
    run(sim, GEAR_ERRAND_TICKS);

    expect(sim.world.tryGet(below, Equipment)?.boots?.goodType).toBe(SHOES_GOOD);
    expect(sim.world.tryGet(soldier, Equipment)?.boots ?? null).toBeNull();
    expect(tileOf(sim, soldier)).toEqual(tileOf(sim, tower));
  });

  it('is left alone by the assistant on his way up to the wall too', () => {
    const sim = simWithTower(SOLID_BODY);
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 20, 3);
    pileAt(sim, SHOES_GOOD, 21, 3); // beside him as he sets out, far from the wall
    sim.enqueueSetup({ kind: 'setAssistantGrant', player: HUMAN, goodType: SHOES_GOOD, enabled: true });
    sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });

    run(sim, GEAR_ERRAND_TICKS);

    expect(sim.world.tryGet(soldier, Equipment)?.boots ?? null).toBeNull();
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
  });

  it('comes down for the mead the assistant hands out and climbs back with that alone', () => {
    const sim = simWithTower(SOLID_BODY);
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
    for (const goodType of [MEAD_GOOD, POTION_GOOD]) {
      pileAt(sim, goodType, 18, 3);
      sim.enqueueSetup({ kind: 'setAssistantGrant', player: HUMAN, goodType, enabled: true });
    }

    run(sim, GEAR_ERRAND_TICKS);

    const carried = sim.world.get(soldier, Equipment).misc.flatMap((held) => held?.goodType ?? []);
    expect(carried).toEqual([MEAD_GOOD]);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
  });
});

describe('garrisonReach', () => {
  const band = (weapon: WeaponType) => ({ minRange: weapon.minRange, maxRange: weapon.maxRange, weapon });
  const bow = WeaponType.parse({
    typeId: 1,
    id: 'bow',
    munitionType: ARROW_MUNITION,
    minRange: 3,
    maxRange: 15,
  });
  const sword = WeaponType.parse({ typeId: 2, id: 'sword', minRange: 1, maxRange: 2 });

  const bows = (...ranges: readonly [string, number][]): ContentSet =>
    parseContentSet({
      ...testContent(),
      weapons: ranges.map(([id, maxRange], typeId) => ({
        typeId,
        id,
        tribeType: VIKING,
        mainType: WEAPON_MAIN_TYPE.BOW,
        munitionType: ARROW_MUNITION,
        maxRange,
      })),
    });

  it('lengthens a bow by the tower bonus and drops every dead zone', () => {
    const content = bows(['bow', 15]);
    expect(garrisonReach(content, band(bow))).toMatchObject({
      minRange: 0,
      maxRange: 15 + TOWER_RANGE_BONUS_NODES,
    });
    expect(garrisonReach(content, band(sword))).toMatchObject({ minRange: 0, maxRange: 2 });
  });

  it('reaches at least as far as the farthest bow a person carries, the house bow aside', () => {
    const content = bows(['bow', 15], ['long_bow', 26], ['house_bow', 29]);
    expect(garrisonReach(content, band(bow)).maxRange).toBe(26);
  });
});

describe('the tower garrison - shooting from cover', () => {
  /** The tower's cell, and an enemy cell one full plain-reach beyond it - `GARRISON_BOW_RANGE` CELLS out
   *  is twice that many nodes, so the plain bow falls short and only the tower's bonus covers it. */
  const TOWER_X = 6;
  const ROW = 3;
  const ENEMY_X = TOWER_X + GARRISON_BOW_RANGE;
  const WALLED_TOWER_X = 12;

  /** A standing enemy that soaks the shots without dying or shooting back. */
  function standingTarget(sim: Simulation, x: number): Entity {
    const e = settlerAt(sim, SOLDIER_JOB, x, ROW, ENEMY, TOUGH);
    sim.world.mut(e, Stance).mode = MILITARY_MODE.IGNORE;
    return e;
  }

  it('shoots a target its plain bow could not reach, without leaving the tower', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, garrison, tower);
    const post = tileOf(sim, garrison);
    const shotAt = standingTarget(sim, ENEMY_X);

    // The target sits GARRISON_BOW_RANGE cells - twice that many nodes - from the tower, so the plain
    // band cannot cover it. Standing still throughout is what proves the reach did, not a step forward.
    expect(lowestHitpoints(sim, 200, shotAt)).toBeLessThan(TOUGH);
    expect(tileOf(sim, garrison)).toEqual(post);
  });

  it("counts its reach from the tower's nearest wall, not from where it stands", () => {
    // Four nodes of wall west of the post: a target 12 nodes west of the post stands 8 off that wall, one
    // 12 nodes east stands 12 off the nearest wall, the post itself.
    const sim = simWithTower([0, -1, -2, -3, -4].map((dx) => ({ dx, dy: 0 })));
    const tower = towerAt(sim, WALLED_TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, WALLED_TOWER_X + 4, ROW);
    manTheTower(sim, garrison, tower);
    const west = standingTarget(sim, WALLED_TOWER_X - 6);
    const east = standingTarget(sim, WALLED_TOWER_X + 6);

    expect(lowestHitpoints(sim, 200, west)).toBeLessThan(TOUGH);
    expect(sim.world.get(east, Health).hitpoints).toBe(TOUGH);
  });

  it('wakes on its post to shoot a raider who comes into range', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, garrison, tower);
    // A night's sleep far longer than the run, so only the raider can have ended it.
    addCurrentAtomic(sim.world, garrison, {
      atomicId: SLEEP_ATOMIC,
      duration: 10_000,
      effect: { kind: 'sleep' },
      targetEntity: garrison,
      targetTile: null,
    });
    const shotAt = standingTarget(sim, ENEMY_X);

    expect(lowestHitpoints(sim, 60, shotAt)).toBeLessThan(TOUGH);
    expect(sim.world.tryGet(garrison, Garrison)?.post).toBe(tower);
  });

  it('never leaves the tower to chase - it holds the post whatever it can see', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, soldier, tower);
    const post = tileOf(sim, soldier);
    // Past the boosted band (8 nodes) but inside a soldier's 16-node sight: on open ground this is
    // exactly the target an ATTACK-stance soldier marches at.
    const outOfBand = GARRISON_BOW_RANGE + TOWER_RANGE_BONUS_NODES + 4; // nodes, a whole number of cells
    standingTarget(sim, TOWER_X + outOfBand / 2); // one cell is two nodes

    run(sim, 200);

    expect(tileOf(sim, soldier)).toEqual(post);
    expect(sim.world.has(soldier, Garrison)).toBe(true);
  });

  it('stays on the tower when a fight ends far from the anchor it had before the posting', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, soldier, tower);
    const post = tileOf(sim, soldier);
    const farCell = 23; // 34 map points east of the tower, past an ATTACK fighter's return slack
    sim.world.mut(soldier, Stance).anchorCell = terrainNodeAt(sim, farCell, ROW);
    sim.world.add(soldier, Engagement, { repathAt: sim.tick }); // a fight with nothing left to shoot

    run(sim, 20);

    expect(tileOf(sim, soldier)).toEqual(post);
    expect(sim.world.has(soldier, Garrison)).toBe(true);
  });

  it('shoots under a passive stance too - the post overrides IGNORE and FLEE', () => {
    // Manning a tower IS the order to hold and shoot, so the two stances that would otherwise stand the
    // soldier down (IGNORE) or run him off (FLEE) do not apply while he is up there.
    for (const mode of [MILITARY_MODE.IGNORE, MILITARY_MODE.FLEE]) {
      const sim = simWithTower();
      const tower = towerAt(sim, TOWER_X, ROW);
      const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
      manTheTower(sim, garrison, tower);
      sim.world.mut(garrison, Stance).mode = mode;
      const post = tileOf(sim, garrison);
      const shotAt = standingTarget(sim, ENEMY_X);

      expect(lowestHitpoints(sim, 200, shotAt)).toBeLessThan(TOUGH);
      expect(tileOf(sim, garrison)).toEqual(post); // and a FLEE garrison did not bolt
    }
  });

  it('cannot be targeted while it holds the tower - the attackers must raze it', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, soldier, tower);
    // An enemy archer parked beside the tower, with reach to spare and hitpoints to survive the exchange.
    settlerAt(sim, SOLDIER_JOB, TOWER_X + 1, ROW, ENEMY, TOUGH);

    const before = sim.world.get(soldier, Health).hitpoints;
    run(sim, 200);

    expect(sim.world.get(soldier, Health).hitpoints).toBe(before);
    // Its shots went into the tower instead - the structure is the only thing it can hit here.
    for (const p of sim.world.query(Projectile)) {
      expect(sim.world.get(p, Projectile).target).not.toBe(soldier);
    }
    expect(sim.world.get(tower, Health).hitpoints).toBeLessThan(TOWER_HITPOINTS);
  });
});

describe('the tower garrison - its needs', () => {
  it('sleeps at its post instead of walking home', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    const post = tileOf(sim, soldier);
    setNeeds(sim, soldier, { fatigue: EXHAUSTED });

    run(sim, 10);

    expect(sim.world.has(soldier, Garrison)).toBe(true);
    expect(tileOf(sim, soldier)).toEqual(post);
  });

  it('eats its post’s own rations without coming down', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    sim.world.add(tower, Stockpile, { amounts: new Map([[FOOD_GOOD, 5]]) }); // `logicstock 16 25`
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    const post = tileOf(sim, soldier);
    setNeeds(sim, soldier, { hunger: STARVING });

    run(sim, 60);

    expect(needsOf(sim, soldier).hunger).toBeLessThan(STARVING); // fed
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower); // and never left the wall
    expect(tileOf(sim, soldier)).toEqual(post);
    expect(sim.world.get(tower, Stockpile).amounts.get(FOOD_GOOD)).toBeLessThan(5); // off its own shelf
  });

  it('eats its post’s rations while ENGAGED, the one meal a fighting unit can still reach', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    sim.world.add(tower, Stockpile, { amounts: new Map([[FOOD_GOOD, 5]]) });
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    setNeeds(sim, soldier, { hunger: STARVING });
    sim.world.add(soldier, Engagement, { repathAt: sim.tick });

    plannerSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(soldier, CurrentAtomic);
    expect(atomic.effect).toEqual({ kind: 'eat', goodType: FOOD_GOOD, from: tower });
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower); // still on the wall
  });

  it('feeds one of two garrisons from a post holding one ration', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldiers = [settlerAt(sim, SOLDIER_JOB, 2, 3), settlerAt(sim, SOLDIER_JOB, 2, 3)];
    for (const soldier of soldiers) manTheTower(sim, soldier, tower);
    sim.world.add(tower, Stockpile, { amounts: new Map([[FOOD_GOOD, 1]]) });
    for (const soldier of soldiers) {
      setNeeds(sim, soldier, { hunger: STARVING });
      sim.world.add(soldier, Engagement, { repathAt: sim.tick });
    }

    plannerSystem(sim.world, ctxOf(sim));

    expect(soldiers.filter((soldier) => sim.world.has(soldier, CurrentAtomic))).toHaveLength(1);
    expect(sim.world.get(tower, Stockpile).amounts.get(FOOD_GOOD) ?? 0).toBe(0);
  });

  it('stays awake on its post while ENGAGED - a garrison under fire does not bed down', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    setNeeds(sim, soldier, { fatigue: EXHAUSTED });
    sim.world.add(soldier, Engagement, { repathAt: sim.tick });

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(soldier, CurrentAtomic)).toBe(false);
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
  });

  it('holds an EMPTY tower while ENGAGED rather than climbing down to eat', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3); // no Stockpile: nothing to eat up there
    larderAt(sim, 18, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    setNeeds(sim, soldier, { hunger: STARVING });
    sim.world.add(soldier, Engagement, { repathAt: sim.tick });

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(soldier, MoveGoal)).toBe(false); // the wall outranks the larder under fire
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower);
  });

  it('leaves an EMPTY tower for food, and comes back to the post once fed', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, 6, 3);
    larderAt(sim, 18, 3);
    const soldier = settlerAt(sim, SOLDIER_JOB, 2, 3);
    manTheTower(sim, soldier, tower);
    setNeeds(sim, soldier, { hunger: STARVING });

    run(sim, 30);
    expect(sim.world.has(soldier, Garrison)).toBe(false); // off the wall, walking to the larder

    run(sim, 600);
    expect(needsOf(sim, soldier).hunger).toBeLessThan(STARVING); // it ate
    expect(sim.world.tryGet(soldier, Garrison)?.post).toBe(tower); // and went back up
  });
});

describe('the tower garrison - a besieger it shoots', () => {
  const TOWER_X = 6;
  const ROW = 3;
  /** A house two cells past the tower, and its besieger a cell further, inside the garrison's reach. */
  const HOUSE_X = TOWER_X + 2;
  const BESIEGER_X = HOUSE_X + 1;
  /** An enemy fighter of the tower's side, farther from the besieger than the tower. */
  const FAR_FIGHTER_X = BESIEGER_X + 8;
  /** Past the garrison's boosted band: 10 nodes, 5 cells along a row. */
  const STEP_PAST_REACH_X = TOWER_X + (GARRISON_BOW_RANGE + TOWER_RANGE_BONUS_NODES + 2) / 2;
  /** A besieger inside the garrison's reach but a walk from the tower, with an unmanned headquarters of the
   *  tower's side a cell behind it: the original rescan of a walk finds the headquarters nearer. */
  const WALKER_X = TOWER_X + 4;
  const BEHIND_HQ_X = WALKER_X + 1;
  const SIEGE_TICKS = 200;

  function siegeUnderTower(): {
    sim: Simulation;
    tower: Entity;
    house: Entity;
    besieger: Entity;
    garrison: Entity;
  } {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, garrison, tower);
    const house = larderAt(sim, HOUSE_X, ROW);
    sim.world.add(house, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
    const besieger = settlerAt(sim, SOLDIER_JOB, BESIEGER_X, ROW, ENEMY, TOUGH);
    return { sim, tower, house, besieger, garrison };
  }

  it('turns from the house it holds on the tower whose garrison shoots it', () => {
    const { sim, tower, house, besieger, garrison } = siegeUnderTower();
    sim.world.add(besieger, Engagement, { repathAt: sim.tick, target: house });
    resolveCombatHit(sim.world, ctxOf(sim), garrison, besieger, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(besieger, Engagement).target).toBe(tower);
  });

  it('turns from a farther fighter to the nearer tower that shoots it', () => {
    const { sim, tower, besieger, garrison } = siegeUnderTower();
    const fighter = settlerAt(sim, SOLDIER_JOB, FAR_FIGHTER_X, ROW, HUMAN, TOUGH);
    sim.world.add(besieger, Engagement, { repathAt: sim.tick, target: fighter });
    resolveCombatHit(sim.world, ctxOf(sim), garrison, besieger, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(besieger, Engagement).target).toBe(tower);
  });

  it('keeps a nearer fighter when a farther tower shoots it', () => {
    const { sim, besieger, garrison } = siegeUnderTower();
    const fighter = settlerAt(sim, SOLDIER_JOB, BESIEGER_X + 1, ROW, HUMAN, TOUGH);
    sim.world.add(besieger, Engagement, { repathAt: sim.tick, target: fighter });
    resolveCombatHit(sim.world, ctxOf(sim), garrison, besieger, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(besieger, Engagement).target).toBe(fighter);
  });

  it('keeps a nearer tower when a farther fighter shoots it', () => {
    const { sim, tower, besieger } = siegeUnderTower();
    const fighter = settlerAt(sim, SOLDIER_JOB, FAR_FIGHTER_X, ROW, HUMAN, TOUGH);
    sim.world.add(besieger, Engagement, { repathAt: sim.tick, target: tower });
    resolveCombatHit(sim.world, ctxOf(sim), fighter, besieger, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(besieger, Engagement).target).toBe(tower);
  });

  it.each(['tower', 'fighter'] as const)('keeps an assault on a %s when the nearer rival shoots', (kind) => {
    const { sim, tower, besieger, garrison } = siegeUnderTower();
    const fighter = settlerAt(
      sim,
      SOLDIER_JOB,
      kind === 'tower' ? BESIEGER_X + 1 : FAR_FIGHTER_X,
      ROW,
      HUMAN,
      TOUGH,
    );
    const target = kind === 'tower' ? tower : fighter;
    const striker = kind === 'tower' ? fighter : garrison;
    sim.enqueueSetup({ kind: 'attackUnit', entity: besieger, target, assault: true });
    sim.step();
    expect(sim.world.get(besieger, Engagement).target).toBe(target);
    resolveCombatHit(sim.world, ctxOf(sim), striker, besieger, { damage: 1 }, [], 'projectile');
    expect(sim.world.get(besieger, Engagement).target).toBe(target);
    expect(sim.world.get(besieger, AttackOrder).target).toBe(target);
  });

  it('keeps going for the shooting tower over a nearer headquarters that does not shoot', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, garrison, tower);
    const headquarters = larderAt(sim, BEHIND_HQ_X, ROW);
    sim.world.add(headquarters, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
    const besieger = settlerAt(sim, SOLDIER_JOB, WALKER_X, ROW, ENEMY, TOUGH);
    let turnedToTower = false;
    let backToHeadquarters = 0;
    for (let i = 0; i < SIEGE_TICKS; i++) {
      sim.step();
      const held = sim.world.tryGet(besieger, Engagement)?.target;
      if (held === tower) turnedToTower = true;
      else if (turnedToTower && held === headquarters) backToHeadquarters++;
    }
    expect(turnedToTower).toBe(true);
    expect(backToHeadquarters).toBe(0);
  });

  it('keeps its own attack order and its fire on a house while an enemy fighter stands a step past its reach', () => {
    const sim = simWithTower();
    const tower = towerAt(sim, TOWER_X, ROW);
    const garrison = settlerAt(sim, SOLDIER_JOB, 2, ROW);
    manTheTower(sim, garrison, tower);
    const house = larderAt(sim, HOUSE_X, ROW);
    sim.world.mut(house, Owner).player = ENEMY;
    sim.world.add(house, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
    const fighter = settlerAt(sim, SOLDIER_JOB, STEP_PAST_REACH_X, ROW, ENEMY, TOUGH);
    sim.world.mut(fighter, Stance).mode = MILITARY_MODE.IGNORE;
    sim.enqueueSetup({ kind: 'attackUnit', entity: garrison, target: house });
    run(sim, SIEGE_TICKS);
    expect(sim.world.get(garrison, AttackOrder).target).toBe(house);
    expect(sim.world.get(house, Health).hitpoints).toBeLessThan(TOWER_HITPOINTS);
    expect(sim.world.get(fighter, Health).hitpoints).toBe(TOUGH);
  });

  it.each([
    ['a plain attack order', false, 'spends its blows on the house alone'],
    ['an assault', true, 'batters the shooting tower'],
  ] as const)('under %s on the house, %s and keeps the order', (_, assault, _outcome) => {
    const { sim, tower, house, besieger } = siegeUnderTower();
    sim.enqueueSetup({ kind: 'attackUnit', entity: besieger, target: house, assault });
    run(sim, SIEGE_TICKS);
    const struck = (e: Entity): boolean => sim.world.get(e, Health).hitpoints < TOWER_HITPOINTS;
    expect(struck(tower)).toBe(assault);
    if (!assault) expect(struck(house)).toBe(true);
    expect(sim.world.get(besieger, AttackOrder).target).toBe(house);
  });
});
