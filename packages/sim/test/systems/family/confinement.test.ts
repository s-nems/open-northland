import { type ContentSet, MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  addPerson,
  Building,
  ChildOrder,
  COMPUTER_MODULE_IDS,
  type ComputerModuleId,
  CurrentAtomic,
  FamilyDuty,
  Female,
  LostWay,
  Marriage,
  MissionBehaviour,
  MoveGoal,
  Owner,
  Position,
  Residence,
  Stockpile,
  Wedding,
} from '../../../src/components/index.js';
import { type Fixed, fx, ONE } from '../../../src/core/fixed.js';
import { TICKS_PER_SECOND } from '../../../src/core/loop.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { positionOfNode } from '../../../src/nav/halfcell.js';
import { stampResourceFootprintData } from '../../../src/systems/footprint/index.js';
import { CUT_OFF_CHECK_TICKS } from '../../../src/systems/settlers/drives/cut-off.js';
import { LOST_GUIDE_DELAY_TICKS } from '../../../src/systems/settlers/drives/lost-guide.js';
import { UNREACHABLE_GOAL_MEMO_TICKS } from '../../../src/systems/settlers/unreachable-goals.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { stepToIdleReplan } from '../../fixtures/idle-replan.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

/**
 * Signpost confinement over the FAMILY searches - the family twins of confinement-drives.test.ts:
 * with `setSignpostNavigation` on, the housewife's hoard source, the marry partner pick, and the
 * `assignHouse` target are all gated to the settler's allowed area (its walk range + a caught
 * guidepost network), while an in-area twin is still taken. Same geometry as the drives suite:
 * the walk range is 50 hex nodes = 25 tiles; IN-AREA fixtures at tile 6, OUT-OF-AREA at tile 40 on a
 * 192-tile strip with no signposts to extend the range.
 */

const VIKING = 1;
const PLAYER = 0;
const FOOD = 16; // slug `food_simple` - the `food_` prefix is what makes it edible (isFood)
const WOMAN = 5;
const CIVILIST = 6;
const HOME = 2;
const GRASS = 0;
const IN_AREA = 6;
const OUT_OF_AREA = 40;
/** A second settlement of the same player on the strip, far past the goods search from tile 2. */
const FAR_SETTLEMENT = 150;

function familyContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: FOOD, id: 'food_simple' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: WOMAN, id: 'woman' },
        { typeId: CIVILIST, id: 'civilian' },
      ],
      landscape: [{ typeId: GRASS, id: 'grass', walkable: true, buildable: true }],
      buildings: [
        {
          typeId: HOME,
          id: 'home_level_00',
          kind: 'home',
          homeSize: 3,
          stock: [{ goodType: FOOD, capacity: 5 }],
        },
      ],
    }),
  );
}

function confinedSim(map = grassMap(192, 8)): Simulation {
  const sim = new Simulation({ seed: 5, content: familyContent(), map });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.step();
  return sim;
}

function adultAt(sim: Simulation, x: number, y: number, jobType: number, female: boolean): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0) as Fixed,
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: PLAYER });
  if (female) sim.world.add(e, Female, { female: true });
  return e;
}

function homeAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, HOME, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  return e;
}

/** A loose food pile (Stockpile + Position, no Building) - a hoard/haul source. */
function foodPileAt(sim: Simulation, x: number, y: number, amount: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Stockpile, { amounts: new Map([[FOOD, amount]]) });
  return e;
}

/** Whether the settler committed to anything this tick - a walk or an atomic. */
function acted(sim: Simulation, e: Entity): boolean {
  return sim.world.has(e, MoveGoal) || sim.world.has(e, CurrentAtomic);
}

describe('confinement gates the housewife hoard source', () => {
  it('a housed woman ignores an out-of-area food pile but fetches an in-area one', () => {
    const sim = confinedSim();
    const home = homeAt(sim, 4, 2);
    const woman = adultAt(sim, 2, 2, WOMAN, true);
    sim.world.add(woman, Residence, { home, since: 0 });
    foodPileAt(sim, OUT_OF_AREA, 2, 3);
    sim.step();
    expect(acted(sim, woman)).toBe(false); // the far pile is beyond her area - nothing to hoard

    foodPileAt(sim, IN_AREA, 2, 3);
    stepToIdleReplan(sim, woman);
    expect(acted(sim, woman)).toBe(true); // the near pile is inside her walk range
  });
});

describe('confinement gates the marry partner pick', () => {
  it('a marry order ignores an out-of-area match but takes an in-area one', () => {
    const sim = confinedSim();
    const woman = adultAt(sim, 2, 2, WOMAN, true);
    adultAt(sim, OUT_OF_AREA, 2, CIVILIST, false);
    sim.enqueueSetup({ kind: 'marry', entity: woman });
    sim.step();
    expect(sim.world.has(woman, Wedding)).toBe(false); // the only match is out of reach - auto-cancel
    expect(sim.events.current().filter((ev) => ev.kind === 'marriageUnmatched')).toEqual([
      { kind: 'marriageUnmatched', entity: woman },
    ]);

    adultAt(sim, IN_AREA, 2, CIVILIST, false);
    sim.enqueueSetup({ kind: 'marry', entity: woman });
    sim.step();
    expect(sim.world.has(woman, Wedding)).toBe(true); // the near match is inside her area
  });
});

describe("the marry partner pick keeps to the seeker's settlement", () => {
  it('passes over a man beside her whose home is in a far settlement of her player for one of her own', () => {
    const sim = confinedSim();
    const woman = adultAt(sim, 2, 2, WOMAN, true);
    const visitor = adultAt(sim, IN_AREA, 2, CIVILIST, false);
    sim.world.add(visitor, Residence, { home: homeAt(sim, FAR_SETTLEMENT, 2), since: 0 });
    const neighbour = adultAt(sim, IN_AREA + 2, 2, CIVILIST, false);

    sim.enqueueSetup({ kind: 'marry', entity: woman });
    sim.step();

    expect(sim.world.get(woman, Wedding).partner).toBe(neighbour);
  });
});

describe('a home beyond signpost reach', () => {
  it('binds the family and tells the player once, without marking a settler that works meanwhile', () => {
    const sim = confinedSim();
    const settler = adultAt(sim, 2, 2, CIVILIST, false);
    const farHome = homeAt(sim, OUT_OF_AREA, 2);
    sim.enqueueSetup({ kind: 'assignHouse', entity: settler, house: farHome });
    sim.step();
    expect(sim.world.tryGet(settler, Residence)?.home).toBe(farHome);
    expect(sim.events.current()).toContainEqual({ kind: 'settlerLost', entity: settler });
    expect(sim.world.has(settler, LostWay)).toBe(false);
    for (let t = 0; t < CUT_OFF_CHECK_TICKS; t++) {
      sim.step();
      expect(sim.events.current()).not.toContainEqual({ kind: 'settlerLost', entity: settler });
    }
  });
  const NO_MODULES = Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, false])) as Record<
    ComputerModuleId,
    boolean
  >;

  function computerSeat(sim: Simulation): void {
    sim.world.add(sim.world.create(), AiControl, {
      player: PLAYER,
      modules: NO_MODULES,
      computerEnabled: true,
      mapAiEnabled: false,
      difficulty: 'hard',
    });
  }

  /** A wife out of reach of the home at tile 2, its larder empty and no food anywhere. */
  function strayedWife(sim: Simulation): Entity {
    const home = homeAt(sim, 2, 2);
    sim.world.add(home, Owner, { player: PLAYER });
    const wife = adultAt(sim, OUT_OF_AREA, 2, WOMAN, true);
    const husband = adultAt(sim, 3, 2, CIVILIST, false);
    for (const [e, spouse] of [
      [wife, husband],
      [husband, wife],
    ] as const) {
      sim.world.add(e, Residence, { home, since: 0 });
      sim.world.add(e, Marriage, { spouse, child: null });
    }
    return wife;
  }

  const tileX = (sim: Simulation, e: Entity): number => fx.toInt(sim.world.get(e, Position).x);
  const LEAD_TICKS = LOST_GUIDE_DELAY_TICKS + 4 * CUT_OFF_CHECK_TICKS;
  const WALK_TICKS = 120 * TICKS_PER_SECOND;

  it.each([
    { orders: 'no order', child: false },
    { orders: 'a child order that found no food', child: true },
  ])("leads a computer seat's strayed wife with $orders back home", ({ child }) => {
    const sim = confinedSim();
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    computerSeat(sim);
    const wife = strayedWife(sim);
    if (child) sim.world.add(wife, ChildOrder, { child: 'male' });
    for (let t = 0; t < LEAD_TICKS + WALK_TICKS; t++) sim.step();
    expect(tileX(sim, wife)).toBeLessThanOrEqual(IN_AREA);
    expect(sim.world.has(wife, LostWay)).toBe(false);
    // Home again, the order waits on her as before.
    expect(sim.world.has(wife, ChildOrder)).toBe(child);
    expect(sim.world.has(wife, FamilyDuty)).toBe(child);
  });

  it('tells a human seat once that its strayed wife is lost, and leaves her for the player to lead', () => {
    const sim = confinedSim();
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const wife = strayedWife(sim);
    sim.world.add(wife, ChildOrder, { child: 'male' });
    let told = 0;
    for (let t = 0; t < 2 * LEAD_TICKS; t++) {
      sim.step();
      for (const event of sim.events.current())
        if (event.kind === 'settlerLost' && event.entity === wife) told++;
    }
    expect(told).toBe(1);
    expect(tileX(sim, wife)).toBe(OUT_OF_AREA);
    expect(sim.world.get(wife, ChildOrder).foodSearchMissed).toBe(true);
  });

  it('tells a human seat once of a strayed wife whose way home is closed, however often her order tries', () => {
    // Both sides of the wall are too large to prove the way closed, so only a failed walk shows it.
    const rows = 48;
    const sim = confinedSim(grassMap(80, rows));
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const wife = strayedWife(sim);
    sim.world.mut(sim.world.get(wife, Residence).home, Stockpile).amounts.set(FOOD, 5);
    const wall = sim.world.create();
    sim.world.add(wall, Position, positionOfNode(0, 0));
    const walk = Array.from({ length: 2 * rows }, (_, dy) => [40, 41].map((dx) => ({ dx, dy }))).flat();
    stampResourceFootprintData(sim.world, wall, { walk, build: [], work: [] });
    sim.world.add(wife, ChildOrder, { child: 'male' });
    let told = 0;
    let tries = 0;
    let onDuty = false;
    for (let t = 0; t < 4 * UNREACHABLE_GOAL_MEMO_TICKS; t++) {
      sim.step();
      for (const event of sim.events.current())
        if (event.kind === 'settlerLost' && event.entity === wife) told++;
      const duty = sim.world.has(wife, FamilyDuty);
      if (duty && !onDuty) tries++;
      onDuty = duty;
    }
    expect(tries).toBeGreaterThan(1);
    expect(told).toBe(1);
  });

  it('leaves a wife whom a script bars from work standing where the map put her', () => {
    const sim = confinedSim();
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    computerSeat(sim);
    const wife = strayedWife(sim);
    sim.world.add(wife, MissionBehaviour, { flags: MISSION_BEHAVIOUR.DOES_NOT_WORK });
    for (let t = 0; t < LEAD_TICKS; t++) sim.step();
    expect(sim.world.has(wife, LostWay)).toBe(false);
    expect(tileX(sim, wife)).toBe(OUT_OF_AREA);
  });

  it('notices a woman already standing idle who comes to live beyond her reach', () => {
    const sim = confinedSim();
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const woman = adultAt(sim, OUT_OF_AREA, 2, WOMAN, true);
    const home = homeAt(sim, 2, 2);
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    sim.world.add(woman, Residence, { home, since: 0 });
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(sim.world.tryGet(woman, LostWay)?.cutOff).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});
