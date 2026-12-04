import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  Building,
  computerModuleEnables,
  Health,
  Owner,
  Position,
  Stockpile,
  TempleFire,
  UnderConstruction,
} from '../../../../src/components/index.js';
import { setDiplomacyStance, setNeedsEnabled } from '../../../../src/components/rules.js';
import { ULP } from '../../../../src/core/fixed.js';
import { TICKS_PER_SECOND } from '../../../../src/core/loop.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type Fixed, fx, ONE, Simulation } from '../../../../src/index.js';
import { positionOfNode } from '../../../../src/nav/halfcell.js';
import type { SystemContext } from '../../../../src/systems/index.js';
import { applyNeedUnits, NEED_SATED_THRESHOLD } from '../../../../src/systems/lifecycle/needs/index.js';
import {
  blessedHitpointCeiling,
  setTempleFire,
  TEMPLE_AURA_HITPOINTS,
  TEMPLE_AURA_PIETY_UNITS,
  TEMPLE_AURA_RANGE,
  TEMPLE_FUEL_BURN_SECONDS,
  templeAuraSystem,
} from '../../../../src/systems/lifecycle/temple/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { needsOf, settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

const VIKING = 1;
const TEMPLE_TYPE = 3;
const SAWMILL_TYPE = 2;
/** The fixture headquarters: a prayer site, but not a temple, so it blesses nobody. */
const HEADQUARTERS_TYPE = 1;
const TEMPLE_HITPOINTS = 1000;
const OWNER = 0;
const RIVAL = 1;
const ALLY = 2;
/** A woodcutter: a trade that never prays, which the blessing still reaches. */
const WOODCUTTER = 1;
const POOL = 300;
/** A bar a little more worn than the sated level, so one blessing still applies. */
const WORN: Fixed = fx.add(NEED_SATED_THRESHOLD, ULP);
/** The row the temple and every settler stand on, so the hex distance is the column gap alone. */
const ROW = 0;

/** The good the fuelled temple burns, and its store's size. */
const FUEL = 2;
const FUEL_CAPACITY = 5;

function fresh(content: ContentSet = testContent()): Simulation {
  return new Simulation({ seed: 1, content, map: grassNodeMap(128, 4) });
}

/** {@link testContent} with a temple that stores, and so burns, {@link FUEL}. */
function fuelledContent(): ContentSet {
  const base = testContent();
  return {
    ...base,
    buildings: base.buildings.map((b) =>
      b.typeId === TEMPLE_TYPE
        ? { ...b, stock: [{ goodType: FUEL, capacity: FUEL_CAPACITY, input: false }] }
        : b,
    ),
  };
}

/** A fuelled temple at `hx` holding `units` of fuel. */
function fuelledTempleAt(sim: Simulation, hx: number, units: number): Entity {
  const e = templeAt(sim, hx);
  sim.world.add(e, Stockpile, { amounts: new Map([[FUEL, units]]) });
  return e;
}

function templeAt(sim: Simulation, hx: number, opts: { owner?: number; type?: number } = {}): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, opts.type ?? TEMPLE_TYPE, VIKING),
    built: ONE,
    level: 0,
  });
  sim.world.add(e, Owner, { player: opts.owner ?? OWNER });
  sim.world.add(e, Health, { hitpoints: TEMPLE_HITPOINTS, max: TEMPLE_HITPOINTS });
  return e;
}

function personAt(
  sim: Simulation,
  hx: number,
  opts: { owner?: number | null; hitpoints?: number; piety?: Fixed } = {},
): Entity {
  const e = settlerAt(sim, {
    jobType: WOODCUTTER,
    needs: { piety: opts.piety ?? WORN },
    position: positionOfNode(hx, ROW),
  });
  if (opts.owner !== null) sim.world.add(e, Owner, { player: opts.owner ?? OWNER });
  sim.world.add(e, Health, { hitpoints: opts.hitpoints ?? POOL, max: POOL });
  return e;
}

/** One pass of the system on the given tick. */
function blessAt(sim: Simulation, tick: number): void {
  const ctx: SystemContext = { ...ctxOf(sim), tick };
  templeAuraSystem(sim.world, ctx);
}

const hp = (sim: Simulation, e: Entity): number => sim.world.get(e, Health).hitpoints;
const piety = (sim: Simulation, e: Entity): Fixed => needsOf(sim, e).piety;

describe("templeAuraSystem - the temple blesses its owner's and allies' people once a game second", () => {
  it('adds hitpoints above the max and religion to a worn bar, on the second boundary only', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const settler = personAt(sim, 12);

    blessAt(sim, TICKS_PER_SECOND + 1);
    expect(hp(sim, settler)).toBe(POOL);

    blessAt(sim, TICKS_PER_SECOND);
    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(piety(sim, settler)).toBe(applyNeedUnits(WORN, TEMPLE_AURA_PIETY_UNITS));
  });

  it('reaches exactly its range in map points', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const edge = personAt(sim, 10 + TEMPLE_AURA_RANGE);
    const beyond = personAt(sim, 10 + TEMPLE_AURA_RANGE + 1);

    blessAt(sim, 0);

    expect(hp(sim, edge)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(hp(sim, beyond)).toBe(POOL);
  });

  it('blesses once a second however many temples reach the person', () => {
    const sim = fresh();
    templeAt(sim, 10);
    templeAt(sim, 14);
    const settler = personAt(sim, 12, { piety: ONE });

    blessAt(sim, 0);

    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(piety(sim, settler)).toBe(applyNeedUnits(ONE, TEMPLE_AURA_PIETY_UNITS));
  });

  it("blesses the people of the temple owner's allies, but not a rival's or nobody's", () => {
    const sim = fresh();
    setDiplomacyStance(sim.world, OWNER, ALLY, 'friend');
    setDiplomacyStance(sim.world, ALLY, OWNER, 'friend');
    templeAt(sim, 10);
    const ally = personAt(sim, 11, { owner: ALLY });
    const rival = personAt(sim, 12, { owner: RIVAL });
    const unowned = personAt(sim, 13, { owner: null });

    blessAt(sim, 0);

    expect(hp(sim, ally)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(piety(sim, ally)).toBe(applyNeedUnits(WORN, TEMPLE_AURA_PIETY_UNITS));
    expect(hp(sim, rival)).toBe(POOL);
    expect(hp(sim, unowned)).toBe(POOL);
    expect(piety(sim, rival)).toBe(WORN);
  });

  it('needs both sides to hold friend: a one-sided friendship blesses neither way', () => {
    const sim = fresh();
    setDiplomacyStance(sim.world, OWNER, RIVAL, 'friend');
    const rivalTemple = 10 + 2 * TEMPLE_AURA_RANGE;
    templeAt(sim, 10);
    templeAt(sim, rivalTemple, { owner: RIVAL });
    // Each person stands in the other side's aura alone.
    const rival = personAt(sim, 11, { owner: RIVAL });
    const own = personAt(sim, rivalTemple + 1);

    blessAt(sim, 0);

    expect(hp(sim, rival)).toBe(POOL);
    expect(hp(sim, own)).toBe(POOL);
  });

  it('gives nothing from a temple still being built, the headquarters or another building', () => {
    const sim = fresh();
    const site = templeAt(sim, 10);
    sim.world.mut(site, Building).built = fx.fromInt(0);
    sim.world.add(site, UnderConstruction, { labor: fx.fromInt(0) });
    templeAt(sim, 20, { type: SAWMILL_TYPE });
    templeAt(sim, 18, { type: HEADQUARTERS_TYPE });
    const settler = personAt(sim, 15);

    blessAt(sim, 0);
    expect(hp(sim, settler)).toBe(POOL);

    sim.world.remove(site, UnderConstruction);
    sim.world.mut(site, Building).built = ONE;
    blessAt(sim, TICKS_PER_SECOND);
    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
  });

  it('stops blessing once the temple takes a wound, and resumes when it is whole again', () => {
    const sim = fresh();
    const temple = templeAt(sim, 10);
    const settler = personAt(sim, 12);
    sim.world.mut(temple, Health).hitpoints = TEMPLE_HITPOINTS - 1;

    blessAt(sim, 0);
    expect(hp(sim, settler)).toBe(POOL);

    sim.world.mut(temple, Health).hitpoints = TEMPLE_HITPOINTS;
    blessAt(sim, TICKS_PER_SECOND);
    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
  });

  it('raises religion only while the bar is at or below the sated level', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const sated = personAt(sim, 11, { piety: fx.sub(NEED_SATED_THRESHOLD, ULP) });
    const atLevel = personAt(sim, 12, { piety: NEED_SATED_THRESHOLD });

    blessAt(sim, 0);

    expect(piety(sim, sated)).toBe(fx.sub(NEED_SATED_THRESHOLD, ULP));
    expect(piety(sim, atLevel)).toBe(applyNeedUnits(NEED_SATED_THRESHOLD, TEMPLE_AURA_PIETY_UNITS));
  });

  it('raises hitpoints to the max plus half again and no further', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const settler = personAt(sim, 12);
    const ceiling = blessedHitpointCeiling(POOL);

    for (let second = 0; second < 10; second++) blessAt(sim, second * TICKS_PER_SECOND);

    expect(ceiling).toBe(POOL + POOL / 2);
    expect(hp(sim, settler)).toBe(ceiling);
  });

  it('does not raise the dead', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const body = personAt(sim, 12, { hitpoints: 0 });

    blessAt(sim, 0);

    expect(hp(sim, body)).toBe(0);
  });

  it('still heals with the needs mechanic off, but leaves the bars alone', () => {
    const sim = fresh();
    setNeedsEnabled(sim.world, false);
    templeAt(sim, 10);
    const settler = personAt(sim, 12);

    blessAt(sim, 0);

    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(piety(sim, settler)).toBe(WORN);
  });

  it('keeps the surplus through the full schedule while the settler stays in range', () => {
    const sim = fresh();
    templeAt(sim, 10);
    const settler = personAt(sim, 12);

    for (let i = 0; i < 12 * TICKS_PER_SECOND; i++) sim.step();

    // Natural regeneration works only below the max, so nothing pulls the surplus back down.
    expect(hp(sim, settler)).toBe(blessedHitpointCeiling(POOL));
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('keeps its temple list coherent as temples are finished and razed', () => {
    const sim = fresh();
    const site = templeAt(sim, 10);
    sim.world.add(site, UnderConstruction, { labor: fx.fromInt(0) });
    const other = templeAt(sim, 40);
    personAt(sim, 12);
    blessAt(sim, 0);

    sim.world.remove(site, UnderConstruction);
    sim.world.destroy(other);
    blessAt(sim, TICKS_PER_SECOND);

    expect(sim.world.verifyCaches()).toEqual([]);
  });
});

describe('templeAuraSystem - a temple that stores fuel blesses only while it burns some', () => {
  const fuel = (sim: Simulation, e: Entity): number => sim.world.get(e, Stockpile).amounts.get(FUEL) ?? 0;
  const blessing = (sim: Simulation, e: Entity): boolean => sim.world.get(e, TempleFire).blessing;

  it('blesses for the burn time of each unit, which then leaves the store', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 1);
    const settler = personAt(sim, 12);

    let blessed = 0;
    for (let second = 0; second < TEMPLE_FUEL_BURN_SECONDS + 2; second++) {
      blessAt(sim, second * TICKS_PER_SECOND);
      if (blessing(sim, temple)) blessed++;
    }

    expect(blessed).toBe(TEMPLE_FUEL_BURN_SECONDS);
    expect(fuel(sim, temple)).toBe(0);
    sim.world.mut(settler, Health).hitpoints = POOL;
    blessAt(sim, (TEMPLE_FUEL_BURN_SECONDS + 2) * TICKS_PER_SECOND);
    expect(hp(sim, settler)).toBe(POOL);
  });

  it('pauses the burn while the temple is wounded', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 1);
    blessAt(sim, 0);
    sim.world.mut(temple, Health).hitpoints = TEMPLE_HITPOINTS - 1;

    for (let second = 1; second <= TEMPLE_FUEL_BURN_SECONDS; second++)
      blessAt(sim, second * TICKS_PER_SECOND);

    expect(sim.world.get(temple, TempleFire)).toMatchObject({ burnedSeconds: 1, blessing: false });
    expect(fuel(sim, temple)).toBe(1);
  });

  it("blesses a map-scripted seat's people with an empty store, burning nothing", () => {
    const sim = fresh(fuelledContent());
    sim.world.add(sim.world.create(), AiControl, {
      player: OWNER,
      computerEnabled: false,
      modules: computerModuleEnables(),
      mapAiEnabled: true,
      difficulty: 'hard',
    });
    const temple = fuelledTempleAt(sim, 10, 0);
    const settler = personAt(sim, 12);

    blessAt(sim, 0);

    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
    expect(sim.world.get(temple, TempleFire)).toMatchObject({
      burnedSeconds: 0,
      blessing: true,
      fuelGood: null,
    });
  });

  it('burns nothing and blesses no one while its owner keeps the fire out', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 1);
    const settler = personAt(sim, 12);
    const ctx = ctxOf(sim);

    setTempleFire(sim.world, ctx, { kind: 'setTempleFire', building: temple, lit: false });
    for (let second = 0; second <= TEMPLE_FUEL_BURN_SECONDS; second++)
      blessAt(sim, second * TICKS_PER_SECOND);
    expect(fuel(sim, temple)).toBe(1);
    expect(hp(sim, settler)).toBe(POOL);
    expect(blessing(sim, temple)).toBe(false);

    setTempleFire(sim.world, ctx, { kind: 'setTempleFire', building: temple, lit: true });
    blessAt(sim, (TEMPLE_FUEL_BURN_SECONDS + 1) * TICKS_PER_SECOND);
    expect(hp(sim, settler)).toBe(POOL + TEMPLE_AURA_HITPOINTS);
  });

  it('records a dark fire the tick an unfuelled temple is finished, before the first second', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 0);
    blessAt(sim, 1);
    expect(sim.world.get(temple, TempleFire)).toEqual({
      burnedSeconds: 0,
      blessing: false,
      doused: false,
      fuelGood: FUEL,
    });
  });

  it('records a burning fire the tick a temple holding fuel is finished, and burns nothing that tick', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 1);
    blessAt(sim, 1);
    expect(sim.world.get(temple, TempleFire)).toMatchObject({ burnedSeconds: 0, blessing: true });
  });

  it('neither blesses nor burns in a temple nobody owns', () => {
    const sim = fresh(fuelledContent());
    const temple = fuelledTempleAt(sim, 10, 1);
    sim.world.remove(temple, Owner);
    blessAt(sim, 0);
    expect(sim.world.get(temple, TempleFire)).toMatchObject({ burnedSeconds: 0, blessing: false });
  });

  it('refuses the fire order for a house that burns no fuel, a site and a temple nobody owns', () => {
    const douse = (sim: Simulation, building: Entity): void =>
      setTempleFire(sim.world, ctxOf(sim), { kind: 'setTempleFire', building, lit: false });
    const unfed = fresh();
    const plain = templeAt(unfed, 10);
    douse(unfed, plain);
    expect(unfed.world.has(plain, TempleFire)).toBe(false);

    const sim = fresh(fuelledContent());
    const site = fuelledTempleAt(sim, 10, 0);
    sim.world.mut(site, Building).built = fx.fromInt(0);
    sim.world.add(site, UnderConstruction, { labor: fx.fromInt(0) });
    const unowned = fuelledTempleAt(sim, 30, 1);
    sim.world.remove(unowned, Owner);
    douse(sim, site);
    douse(sim, unowned);
    expect(sim.world.has(site, TempleFire)).toBe(false);
    expect(sim.world.has(unowned, TempleFire)).toBe(false);
  });
});
