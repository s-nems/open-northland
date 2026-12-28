import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  AssistantChildOrder,
  AttackOrder,
  addCurrentAtomic,
  Building,
  Carrying,
  CHILD_FOOD_UNITS,
  ChildOrder,
  CurrentAtomic,
  EquipOrder,
  FamilyDuty,
  Female,
  Fleeing,
  MakingLove,
  Marriage,
  MoveGoal,
  PathFollow,
  PickupClaim,
  PlayerOrder,
  Position,
  playerLedger,
  Residence,
  Resting,
  Rider,
  Settler,
  Sheltering,
  Stockpile,
  setCustomRules,
  setSettlerJob,
  TrainingOrder,
  UnderConstruction,
  Upgrading,
  Wedding,
  workClockTicks,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, ONE, playerCommand, type SimEvent, Simulation } from '../../../src/index.js';
import { nodeOfPosition, nodesAdjacent, positionOfNode } from '../../../src/nav/halfcell.js';
import { runFromBlow } from '../../../src/systems/conflict/flee.js';
import {
  FOOD_SEARCH_RETRY_TICKS,
  WALK_WAIT_CHECK_TICKS,
} from '../../../src/systems/family/children/order.js';
import { stampResourceFootprintData } from '../../../src/systems/footprint/index.js';
import {
  ADULT_AGE_TICKS,
  ageTicksAt,
  familiesOf,
  familyCountOf,
  familyOf,
  findPartnerFor,
  KISS_ATOMIC_ID,
  KISSED_ATOMIC_ID,
  mayMarry,
  NEED_DRAIN_UNITS_PER_TICK,
  navigationLimitFor,
  needBar,
  playedJobOf,
  turnPersonIntoAnimal,
} from '../../../src/systems/index.js';
import { PRAY_ATOMIC_ID } from '../../../src/systems/settlers/atomics/start.js';
import { isInside } from '../../../src/systems/settlers/indoors.js';
import { IDLE_REPLAN_PERIOD_TICKS } from '../../../src/systems/settlers/planner/idle-replan.js';
import { interactionCell } from '../../../src/systems/settlers/targets/index.js';
import {
  noteUnreachableGoal,
  UNREACHABLE_GOAL_MEMO_TICKS,
} from '../../../src/systems/settlers/unreachable-goals.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { stepToIdleReplan } from '../../fixtures/idle-replan.js';
import { needsOf, personFields, type SpawnedPerson, setNeeds, WOMAN_FIELDS } from '../../fixtures/settler.js';
import { grassNodeMap as grassMap, waterColumnMap } from '../../fixtures/terrain.js';

/**
 * GAME-LEVEL (e2e) - the marriage → household → child loop under the real `Simulation.step()`
 * schedule: a `marry` order pairs the woman with the nearest eligible man (walk together, kiss,
 * marry for life); `assignHouse` moves the family into a built home; `makeChild` has the wife stock
 * the home with {@link CHILD_FOOD_UNITS} food, wait inside for her husband, spend it as they
 * make love (hearts on the home), and bear a child of the ordered sex that joins the household.
 *
 * Built with `parseContentSet` so the sex-tagged job slugs and the home's food stock slots are
 * explicit (the shared fixtures carry neither).
 */

const VIKING = 1;
const WOLF = 9;
/** A drop clip and one step off the door. */
const DROP_AND_STEP_OFF_TICKS = 18;
const PLAYER = 0;
const FOOD = 16; // slug `food_simple` - the `food_` prefix is what makes it edible (isFood)
const FOOD_EXTRA = 17;
const LARDER_SLOT = 5;
/** The jobs the civilian's stage and sex fold into, as the pack numbers them. */
const BABY_FEMALE = 1;
const WOMAN = 5;
const CIVILIST = 6;
const WOODCUTTER = 7;
const SMITH = 13;
const SOLDIER = 31;
const FISTS = 1;
const HOME = 2;
const WAREHOUSE = 7;
const GRASS = 0;
const WATER = 1;
/** Two islands, in half-cell nodes: the water column on cell 14 parts the map between nodes 27 and 30. A
 *  home on the west island, and the east island's people on nodes 34 to 60. */
const ISLANDS_MAP_CELLS = { width: 32, height: 4, strait: 14 } as const;
const WEST_HOME_X = 4;
const EAST_X = 34;
const WEST_SHORE_X = 24;
const EAST_BESIDE_X = 36;
const EAST_FAR_X = 60;
/** The eat slot (`setatomic <job> 10`), and the one `event 3 2 +4000` meal its clip pays out. */
const EAT_ATOMIC = 10;
/** Any craft clip id: the test stamps the display itself, so no binding is read. */
const CRAFT_ATOMIC = 46;
const CRAFT_CLIP_TICKS = 1000;
const MEAL = needBar(4000);

function familyContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: FOOD, id: 'food_simple' },
        { typeId: FOOD_EXTRA, id: 'food_extra' },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        {
          typeId: BABY_FEMALE,
          id: 'baby_female',
          plays: { profession: CIVILIST, stage: 'baby', female: true },
        },
        { typeId: 2, id: 'baby_male', plays: { profession: CIVILIST, stage: 'baby' } },
        { typeId: 3, id: 'child_female', plays: { profession: CIVILIST, stage: 'child', female: true } },
        { typeId: 4, id: 'child_male', plays: { profession: CIVILIST, stage: 'child' } },
        { typeId: WOMAN, id: 'woman', plays: { profession: CIVILIST, female: true } },
        { typeId: CIVILIST, id: 'civilian', plays: { profession: CIVILIST } },
        { typeId: WOODCUTTER, id: 'woodcutter' },
        // A smith's trade prays and needs religion, so its piety bar presses with no temple to serve it.
        { typeId: SMITH, id: 'smith', allowedAtomics: [PRAY_ATOMIC_ID], needsReligion: true },
        // Every real soldier trade carries `ignoresHomeHouseFlag 1`.
        { typeId: SOLDIER, id: 'soldier_unarmed', ignoresHomeHouse: true },
      ],
      landscape: [
        { typeId: GRASS, id: 'grass', walkable: true, buildable: true },
        { typeId: WATER, id: 'water', walkable: false, buildable: false },
      ],
      buildings: [
        {
          typeId: HOME,
          id: 'home_level_00',
          kind: 'home',
          homeSize: 3,
          // Every real larder slots both foods.
          stock: [
            { goodType: FOOD, capacity: LARDER_SLOT },
            { goodType: FOOD_EXTRA, capacity: LARDER_SLOT },
          ],
        },
        // A non-home food store (the settlement HQ): its stock feeds anyone, unlike a home larder, and it
        // shelters one on alarm.
        {
          typeId: WAREHOUSE,
          id: 'warehouse',
          kind: 'storage',
          stock: [{ goodType: FOOD, capacity: 99 }],
          shelterCapacity: 1,
        },
      ],
      animals: [{ id: 'wolf', tribeType: WOLF, hitpointsAdult: 500, maximumGroupSize: 3 }],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          // One `jobEnables` edge makes it a tribe with an economy behind it, which is what gives its
          // settlers needs at all; the edge itself gates nothing these cases exercise.
          jobEnables: [{ jobType: CIVILIST, kind: 'job', targetId: SOLDIER }],
          atomicBindings: [
            { jobType: WOMAN, atomicId: EAT_ATOMIC, animation: 'viking_eat' },
            { jobType: CIVILIST, atomicId: EAT_ATOMIC, animation: 'viking_eat' },
          ],
        },
        { typeId: WOLF, id: 'wolves', kind: 'animal' },
      ],
      // Bare fists, which let a woman take an attack order.
      weapons: [
        {
          typeId: FISTS,
          id: 'fists',
          tribeType: VIKING,
          jobType: WOMAN,
          minRange: 1,
          maxRange: 1,
          damage: { '0': 1 },
        },
      ],
      // The eat clip's single `event <at> 2 +4000`: what one meal is worth to the eater's hunger.
      atomicAnimations: [
        { id: 'viking_eat', name: 'viking_eat', length: 5, events: [{ at: 3, type: 2, value: 4000 }] },
      ],
    }),
  );
}

/** Build the world: a woman and a man near a built home, with loose food piles to stock it from. */
function familySim(
  seed: number,
  content = familyContent(),
  map = grassMap(28, 4),
): {
  sim: Simulation;
  woman: () => Entity;
  man: () => Entity;
  home: () => Entity;
} {
  const sim = new Simulation({ seed, content, map });
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: CIVILIST,
    female: true,
    x: 2,
    y: 0,
    tribe: VIKING,
    owner: PLAYER,
  });
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 16, y: 0, tribe: VIKING, owner: PLAYER });
  // Loose food on the ground - the external source the wife hauls the child cost from.
  sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 4, y: 2, amount: 3 });
  sim.step(); // apply the setup commands
  const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
  const woman = settlers.find((e) => sim.world.has(e, Female));
  const man = settlers.find(
    (e) => !sim.world.has(e, Female) && sim.world.get(e, Settler).jobType === CIVILIST,
  );
  if (woman === undefined || man === undefined) throw new Error('setup: settlers missing');
  const homeEntity = homeOf(sim);
  return { sim, woman: () => woman, man: () => man, home: () => homeEntity };
}

/** {@link familySim}'s content on two islands parted by water, with one home on the west island. */
function islandsSim(): { sim: Simulation; home: Entity; spawn: (who: SpawnedPerson, x: number) => Entity } {
  const { width, height, strait } = ISLANDS_MAP_CELLS;
  const sim = new Simulation({
    seed: 3,
    content: familyContent(),
    map: waterColumnMap(width, height, strait),
  });
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: WEST_HOME_X, y: 0 });
  sim.step();
  const spawn = (who: SpawnedPerson, x: number): Entity => {
    const before = new Set(sim.world.query(Settler));
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...personFields(who),
      x,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.step();
    const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
    if (spawned === undefined) throw new Error('setup: settler missing');
    return spawned;
  };
  return { sim, home: homeOf(sim), spawn };
}

/** The one home building entity. */
function homeOf(sim: Simulation): Entity {
  for (const e of sim.world.query(Building)) {
    if (sim.world.get(e, Building).buildingType === HOME) return e;
  }
  throw new Error('setup: home missing');
}

/** Marry the pair as a finished wedding leaves them. */
function wed(sim: Simulation, woman: Entity, man: Entity): void {
  sim.world.add(woman, Marriage, { spouse: man, child: null });
  sim.world.add(man, Marriage, { spouse: woman, child: null });
}

/** {@link wed} the pair and order them into `home` and a daughter, from the next step on. */
function orderChildOf(sim: Simulation, woman: Entity, man: Entity, home: Entity): void {
  wed(sim, woman, man);
  sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: home });
  sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
}

/** Marry and house the pair, issue a child order, leave one food unit short of its cost in the larder
 *  and none outside, and make the wife hungry. */
function hungryWifeWithOrder(sim: Simulation, woman: Entity, man: Entity, home: Entity): void {
  for (const e of sim.world.query(Stockpile)) {
    if (e !== home) sim.world.mut(e, Stockpile).amounts.clear();
  }
  wed(sim, woman, man);
  sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: home });
  sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
  sim.step();
  sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS - 1);
  sim.enqueueSetup({ kind: 'debugSetNeeds', target: woman, hunger: 100 });
}

/** Run to the wife's home meal and check every tick of it is spent indoors. The family pass runs before
 *  the planner, so a pop-out shows on the meal's second tick. */
function expectHomeMealIndoors(sim: Simulation, woman: Entity, home: Entity): void {
  const homeMeal = (): boolean => {
    const atomic = sim.world.tryGet(woman, CurrentAtomic);
    return atomic?.effect.kind === 'eat' && atomic.effect.from === home;
  };
  runUntil(sim, homeMeal, 600, 'wife sits down to a home meal');
  let mealTicks = 0;
  while (homeMeal()) {
    expect(sim.world.tryGet(woman, Resting)?.at).toBe(home);
    sim.step();
    mealTicks += 1;
  }
  expect(mealTicks).toBeGreaterThan(1);
  expect(needsOf(sim, woman).hunger).toBeLessThan(ONE);
}

/** {@link familySim}'s couple wed and housed, with `others` more of the player's people beside them. */
function housedCoupleAmong(others: number): ReturnType<typeof familySim> {
  const family = familySim(3);
  const { sim, woman, man, home } = family;
  for (let i = 0; i < others; i++) {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      x: 20 + (i % 4),
      y: 2,
      tribe: VIKING,
      owner: PLAYER,
    });
  }
  wed(sim, woman(), man());
  sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
  sim.step();
  return family;
}

/** {@link housedCoupleAmong}'s couple, ordered a daughter. */
function orderedCoupleAmong(others: number): ReturnType<typeof familySim> {
  const family = housedCoupleAmong(others);
  family.sim.enqueueSetup({ kind: 'makeChild', entity: family.woman(), child: 'female' });
  family.sim.step();
  return family;
}

/** A small population limit a host may pick. */
const SMALL_POPULATION_LIMIT = 5;
/** The people beside the couple of {@link orderedCoupleAmong} that fill {@link SMALL_POPULATION_LIMIT}. */
const OTHERS_AT_LIMIT = SMALL_POPULATION_LIMIT - 2;
/** The people beside the couple that take the seat past {@link SMALL_POPULATION_LIMIT}. */
const OTHERS_PAST_LIMIT = SMALL_POPULATION_LIMIT + 1;
/** Long enough for an unhindered order of {@link familySim}'s couple to end in a birth. */
const BIRTH_WINDOW_TICKS = 4000;

/** A child cost the lobby offers above the standard, and long enough for a stocked couple's hearts. */
const DEAR_CHILD_FOOD = 4;
const SHORT_LARDER_TICKS = 600;

/** A matched pair a few ticks into its approach on an open strip: the lower-id woman walks, the man waits. */
function approachingPair(): { sim: Simulation; woman: Entity; man: Entity } {
  const sim = new Simulation({ seed: 3, content: familyContent(), map: grassMap(60, 4) });
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: CIVILIST,
    female: true,
    x: 20,
    y: 0,
    tribe: VIKING,
    owner: PLAYER,
  });
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 40, y: 0, tribe: VIKING, owner: PLAYER });
  sim.step();
  const [woman, man] = [...sim.world.query(Settler)].sort((a, b) => a - b);
  if (woman === undefined || man === undefined) throw new Error('setup: settlers missing');
  sim.enqueueSetup({ kind: 'marry', entity: woman });
  for (let i = 0; i < 4; i++) sim.step();
  expect(sim.world.get(man, Wedding).partner).toBe(woman);
  return { sim, woman, man };
}

function hxOfSettler(sim: Simulation, e: Entity): number {
  const p = sim.world.get(e, Position);
  return nodeOfPosition(p.x, p.y).hx;
}

/** Step until `done()` or `max` ticks, collecting events; throws past `max` (a hung stage fails loudly). */
function runUntil(sim: Simulation, done: () => boolean, max: number, label: string): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < max; i++) {
    sim.step();
    events.push(...sim.events.current());
    if (done()) return events;
  }
  throw new Error(`stage never completed within ${max} ticks: ${label}`);
}

describe('e2e: marriage → household → child (full step schedule)', () => {
  it('runs the whole loop: marry (kiss), assign the house, stock food, hearts, a daughter is born', () => {
    const { sim, woman, man, home } = familySim(3);

    // ── Marry: the woman seeks; the pair walks together, kisses, and carries mirrored Marriages.
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    // The ceremony fires only from neighbouring lattice nodes (nodesAdjacent): catch it
    // mid-kiss on this straight-row approach and pin the range - a pair one full cell apart along a
    // row (2 nodes) must take the extra hop before kissing, never kiss across the gap.
    const kissRunning = (e: Entity): boolean => {
      const atomicId = sim.world.tryGet(e, CurrentAtomic)?.atomicId;
      return atomicId === KISS_ATOMIC_ID || atomicId === KISSED_ATOMIC_ID;
    };
    const kissEvents = runUntil(sim, () => kissRunning(woman()) && kissRunning(man()), 400, 'kiss start');
    const pw = sim.world.get(woman(), Position);
    const pm = sim.world.get(man(), Position);
    expect(nodesAdjacent(nodeOfPosition(pw.x, pw.y), nodeOfPosition(pm.x, pm.y))).toBe(true);
    const weddingEvents = [
      ...kissEvents,
      ...runUntil(
        sim,
        () => sim.world.has(woman(), Marriage) && sim.world.has(man(), Marriage),
        400,
        'wedding',
      ),
    ];
    expect(weddingEvents.some((ev) => ev.kind === 'settlersMarried')).toBe(true);
    const kisses = weddingEvents.filter(
      (ev) =>
        ev.kind === 'atomicCompleted' && (ev.atomicId === KISS_ATOMIC_ID || ev.atomicId === KISSED_ATOMIC_ID),
    );
    expect(kisses.length).toBe(2); // one kiss, one kissed - the paired ceremony
    expect(sim.world.get(woman(), Marriage).spouse).toBe(man());
    expect(sim.world.get(man(), Marriage).spouse).toBe(woman());
    expect(sim.world.has(woman(), Wedding)).toBe(false);

    // ── Assign the house: one command on the wife moves the whole family in.
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(sim.world.get(man(), Residence).home).toBe(home());

    // ── Make a daughter: she stocks the home with the child cost, waits inside, he joins, hearts, birth.
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    sim.step();
    expect(sim.world.get(woman(), ChildOrder).child).toBe('female');

    let sawHearts = false;
    const birthEvents = runUntil(
      sim,
      () => {
        if (sim.world.has(home(), MakingLove)) sawHearts = true;
        return sim.world.get(woman(), Marriage).child !== null;
      },
      4000,
      'child-making',
    );
    expect(sawHearts).toBe(true); // hearts showed over the home
    expect(birthEvents.some((ev) => ev.kind === 'settlerBorn')).toBe(true);
    expect(playerLedger(sim.world, PLAYER).settlersBorn).toBe(1);

    const child = sim.world.get(woman(), Marriage).child;
    expect(child).not.toBeNull();
    const baby = child as Entity;
    expect(sim.world.get(man(), Marriage).child).toBe(baby);
    expect(playedJobOf(sim.world, sim.content, baby)).toBe(BABY_FEMALE); // the ordered sex, a baby
    expect(sim.world.has(baby, Female)).toBe(true);
    expect(ageTicksAt(sim.world.get(baby, Age), sim.tick)).toBe(1); // stamped 0 at birth, aged one tick since
    expect(sim.world.get(baby, Residence).home).toBe(home()); // part of the household
    // The order completed and cleaned up: no standing order, no hearts, the cost consumed.
    expect(sim.world.has(woman(), ChildOrder)).toBe(false);
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0).toBe(0);

    // ── One child at a time: a fresh order while the child is a minor is skipped.
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    sim.step();
    expect(sim.world.has(woman(), ChildOrder)).toBe(false);
  });

  it('a couple inside its home when the home is demolished steps out, unhoused, order standing', () => {
    const { sim, woman, man, home } = familySim(3);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 800, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    runUntil(sim, () => sim.world.has(home(), MakingLove), 4000, 'hearts');
    expect(sim.world.get(woman(), Resting).at).toBe(home());

    sim.enqueueSetup({ kind: 'demolish', building: home() });
    sim.run(2);

    for (const e of [woman(), man()]) {
      expect(sim.world.has(e, Residence)).toBe(false);
      expect(sim.world.has(e, Resting)).toBe(false);
      expect(sim.world.has(e, FamilyDuty)).toBe(false);
    }
    expect(sim.world.has(woman(), ChildOrder)).toBe(true); // resumes once the family is housed again
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('noHome'); // and says why it waits
  });

  it.each([
    ['player', 'ongoing'],
    ['player', 'cancelled'],
    ['assistant', 'completed'],
  ] as const)('finishes an in-flight %s birth while the home upgrade is %s', (source, outcome) => {
    const base = familyContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        buildings: [
          ...base.buildings.map((b) => (b.typeId === HOME ? { ...b, upgradeTarget: 98 } : b)),
          {
            typeId: 98,
            id: 'home_level_01',
            kind: 'home',
            homeSize: 4,
            construction: [{ goodType: FOOD_EXTRA, amount: 1 }],
          },
        ],
      }),
    );
    const { sim, woman, man, home } = familySim(3, content);
    wed(sim, woman(), man());
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    if (source === 'assistant') {
      sim.enqueueSetup({
        kind: 'setAssistantCounter',
        player: PLAYER,
        counter: 'extraWomen',
        value: 1,
        infinite: false,
      });
    } else {
      sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    }
    runUntil(sim, () => sim.world.has(home(), MakingLove), 4000, 'hearts');
    sim.run(30);
    const { duration } = sim.world.get(home(), MakingLove);
    const sessionTicks = (): number => workClockTicks(sim.world.get(home(), MakingLove), sim.tick);
    const elapsed = sessionTicks();
    // Leave no food to restart the session: the original cost has already been paid.
    for (const e of sim.world.query(Stockpile)) sim.world.mut(e, Stockpile).amounts.clear();
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home() });
    sim.step();
    expect(sim.world.has(home(), Upgrading)).toBe(true);
    expect(sessionTicks()).toBe(elapsed + 1);
    expect(sim.world.get(woman(), ChildOrder).blocked).toBeUndefined();
    for (const e of [woman(), man()]) expect(sim.world.get(e, Resting).at).toBe(home());
    if (source === 'assistant') expect(sim.world.has(woman(), AssistantChildOrder)).toBe(true);
    if (outcome === 'completed') sim.enqueueSetup({ kind: 'debugCompleteConstruction', target: home() });
    if (outcome === 'cancelled') sim.enqueueSetup({ kind: 'cancelUpgrade', building: home() });
    sim.run(duration - elapsed - 2);
    expect(sim.world.get(woman(), Marriage).child).toBeNull();
    sim.step();
    const child = sim.world.get(woman(), Marriage).child;
    expect(child).not.toBeNull();
    if (child === null) throw new Error('missing newborn');
    expect(sim.world.get(man(), Marriage).child).toBe(child);
    expect(sim.world.get(child, Residence).home).toBe(home());
    expect(sim.world.has(child, Female)).toBe(true);
    expect(sim.events.current().filter((e) => e.kind === 'settlerBorn')).toEqual([
      { kind: 'settlerBorn', entity: child },
    ]);
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(sim.world.has(woman(), ChildOrder)).toBe(false);
    expect(sim.world.has(home(), Upgrading)).toBe(outcome === 'ongoing');
    if (source === 'assistant') {
      expect(sim.assistantCounters(PLAYER).extraWomen.value).toBe(0);
      expect(sim.world.has(woman(), AssistantChildOrder)).toBe(false);
    }
  });

  it('forgets a missed food search once the larder holds the child cost, whoever stocked it', () => {
    const { sim, woman, man, home } = familySim(3);
    orderChildOf(sim, woman(), man(), home());
    sim.step();
    sim.world.mut(woman(), ChildOrder).foodSearchMissed = true;
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    sim.step();
    expect(sim.world.get(woman(), ChildOrder).foodSearchMissed).toBeUndefined();
  });

  it('residents eat home food while a child order waits; the session takes its cost as it starts', () => {
    const { sim, woman, man, home } = familySim(3);
    // No loose food to haul: the larder holds only what each phase sets.
    for (const e of sim.world.query(Stockpile)) {
      if (e !== home()) sim.world.mut(e, Stockpile).amounts.clear();
    }
    orderChildOf(sim, woman(), man(), home());
    sim.step();

    // Short of the cost, nothing is held back: the hungry husband eats the last unit.
    const larder = (): number => sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0;
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS - 1);
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: man(), hunger: 100 });
    runUntil(sim, () => needsOf(sim, man()).hunger < ONE, 600, 'husband eats the larder');
    expect(larder()).toBe(0);
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(sim.world.has(woman(), ChildOrder)).toBe(true);

    // At the cost, the session starts and takes exactly the cost on its first tick.
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    let foodBeforeSession = -1;
    runUntil(
      sim,
      () => {
        if (sim.world.has(home(), MakingLove)) return true;
        foodBeforeSession = larder();
        return false;
      },
      600,
      'hearts',
    );
    expect(foodBeforeSession).toBe(CHILD_FOOD_UNITS);
    expect(larder()).toBe(0);
  });

  it('waits for the child food the match sets and takes exactly that as the hearts start', () => {
    const { sim, woman, man, home } = familySim(3);
    for (const e of sim.world.query(Stockpile)) {
      if (e !== home()) sim.world.mut(e, Stockpile).amounts.clear();
    }
    setCustomRules(sim.world, { childFoodUnits: DEAR_CHILD_FOOD });
    orderChildOf(sim, woman(), man(), home());
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    const larder = (): number => sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0;

    // More than the standard cost but short of the match's: no session starts.
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, DEAR_CHILD_FOOD - 1);
    for (let i = 0; i < SHORT_LARDER_TICKS; i++) sim.step();
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(larder()).toBe(DEAR_CHILD_FOOD - 1);

    sim.world.mut(home(), Stockpile).amounts.set(FOOD, DEAR_CHILD_FOOD);
    runUntil(sim, () => sim.world.has(home(), MakingLove), SHORT_LARDER_TICKS, 'hearts');
    expect(larder()).toBe(0);
  });

  it('calls the husband home off a craft clip, which stops instead of playing along the walk', () => {
    const { sim, woman, man, home } = familySim(3);
    orderChildOf(sim, woman(), man(), home());
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(sim, () => sim.world.tryGet(woman(), Resting)?.at === home(), 600, 'wife waits inside');
    // A workshop's craft display holds nothing, so the family pass may take him off it.
    addCurrentAtomic(sim.world, man(), {
      atomicId: CRAFT_ATOMIC,
      duration: CRAFT_CLIP_TICKS,
      effect: { kind: 'produce', recipeOutput: FOOD },
      targetEntity: null,
      targetTile: null,
    });
    let walked = false;
    runUntil(
      sim,
      () => {
        const walking = sim.world.has(man(), PathFollow);
        walked ||= walking;
        expect(walking && sim.world.has(man(), CurrentAtomic)).toBe(false);
        return sim.world.tryGet(man(), Resting)?.at === home();
      },
      600,
      'husband walks home',
    );
    expect(walked).toBe(true);
  });

  it("fills a lonely husband's company as the child order brings him in", () => {
    const { sim, woman, man, home } = familySim(3);
    orderChildOf(sim, woman(), man(), home());
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    setNeeds(sim, man(), { enjoyment: ONE });

    runUntil(sim, () => sim.world.tryGet(man(), Resting)?.at === home(), 600, 'husband walks home');

    expect(needsOf(sim, man()).enjoyment).toBe(0);
  });

  it('waits for a husband aboard a vehicle, then calls him home once he steps off', () => {
    const { sim, woman, man, home } = familySim(3);
    orderChildOf(sim, woman(), man(), home());
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(sim, () => sim.world.tryGet(woman(), Resting)?.at === home(), 600, 'wife waits inside');
    // Aboard: seated off the map, as boarding leaves a rider. The family pass runs before the vehicle
    // systems, which set down a rider of this stand-in seat.
    const shore = sim.world.get(man(), Position);
    sim.world.remove(man(), Position);
    sim.world.add(man(), Rider, { vehicle: home(), boarding: false, leaving: null });
    sim.step();
    expect(sim.world.has(woman(), ChildOrder)).toBe(true);

    sim.world.remove(man(), Rider);
    if (!sim.world.has(man(), Position)) sim.world.add(man(), Position, shore);
    runUntil(sim, () => sim.world.tryGet(man(), Resting)?.at === home(), 600, 'husband walks home');
  });

  /** {@link housedCoupleAmong}'s couple with the wife waiting inside for her husband. */
  function wifeWaitingAtHome(): ReturnType<typeof familySim> {
    const family = housedCoupleAmong(0);
    const { sim, woman, home } = family;
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(sim, () => sim.world.tryGet(woman(), Resting)?.at === home(), 600, 'wife waits inside');
    return family;
  }

  it.each(['moveUnit', 'attackMoveUnit'] as const)(
    'lets a wife waiting at home out for a %s order, and starts the hearts once she is back',
    (kind) => {
      const { sim, woman, man, home } = wifeWaitingAtHome();
      sim.enqueue(playerCommand(PLAYER, { kind, entity: woman(), x: 40, y: 0 }));
      sim.step();
      expect(sim.world.has(woman(), PlayerOrder)).toBe(true);
      expect(sim.world.has(woman(), Resting)).toBe(false);

      runUntil(sim, () => sim.world.has(home(), MakingLove), 1200, 'hearts');
      expect(hxOfSettler(sim, woman())).toBe(hxOfSettler(sim, man()));
    },
  );

  /** A second home of the couple's owner, far from the first. */
  function secondHome(sim: Simulation, home: Entity): Entity {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME, VIKING),
      x: 30,
      y: 0,
      force: true,
    });
    sim.step();
    const next = [...sim.world.query(Building)].find((e) => e !== home);
    if (next === undefined) throw new Error('setup: second home missing');
    return next;
  }

  /** A settler of another player for the wife to be sent at. */
  function rivalFarOff(sim: Simulation): Entity {
    const before = new Set(sim.world.query(Settler));
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      x: 40,
      y: 0,
      tribe: VIKING,
      owner: PLAYER + 1,
    });
    sim.step();
    const rival = [...sim.world.query(Settler)].find((e) => !before.has(e));
    if (rival === undefined) throw new Error('setup: rival missing');
    return rival;
  }

  it('lets a wife waiting at home out for an attack order', () => {
    const { sim, woman } = wifeWaitingAtHome();
    const rival = rivalFarOff(sim);
    sim.enqueue(playerCommand(PLAYER, { kind: 'attackUnit', entity: woman(), target: rival }));
    sim.step();
    expect(sim.world.has(woman(), AttackOrder)).toBe(true);
    expect(sim.world.has(woman(), Resting)).toBe(false);
  });

  it.each([
    ['unassignHouse', 'moveUnit'],
    ['assignHouse', 'moveUnit'],
    ['assignHouse', 'attackUnit'],
  ] as const)(
    'lets a wife out of the home she lost to %s in the same tick as its %s order',
    (rehouse, order) => {
      const { sim, woman, home } = wifeWaitingAtHome();
      const next = secondHome(sim, home());
      sim.world.mut(next, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS); // so nothing there calls her out
      const rival = rivalFarOff(sim);
      expect(sim.world.tryGet(woman(), Resting)?.at).toBe(home());

      const entity = woman();
      sim.enqueue(
        playerCommand(
          PLAYER,
          rehouse === 'assignHouse' ? { kind: rehouse, entity, house: next } : { kind: rehouse, entity },
        ),
      );
      sim.enqueue(
        playerCommand(
          PLAYER,
          order === 'moveUnit'
            ? { kind: order, entity, x: 40, y: 0 }
            : { kind: order, entity, target: rival },
        ),
      );
      sim.step();

      expect(sim.world.has(entity, PlayerOrder) || sim.world.has(entity, AttackOrder)).toBe(true);
      expect(sim.world.has(entity, Resting)).toBe(false);
    },
  );

  it('runs a wife waiting at home to a shelter on alarm in the open', () => {
    const { sim, woman, home } = wifeWaitingAtHome();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, WAREHOUSE, VIKING),
      x: 30,
      y: 0,
      owner: PLAYER,
      force: true,
    });
    sim.step();
    const shelter = [...sim.world.query(Building)].find((e) => e !== home());
    if (shelter === undefined) throw new Error('setup: shelter missing');
    sim.enqueueSetup({ kind: 'setDefenceMode', building: shelter, enabled: true });
    sim.step();
    expect(sim.world.get(woman(), Sheltering).shelter).toBe(shelter);

    let unseen = 0;
    runUntil(
      sim,
      () => {
        if (sim.world.has(woman(), PathFollow) && sim.world.has(woman(), Resting)) unseen++;
        return sim.world.tryGet(woman(), Resting)?.at === shelter;
      },
      600,
      'wife under cover',
    );
    expect(unseen).toBe(0);
  });

  it('lets a wife waiting at home out of it as she hauls food for the home she moves to', () => {
    const { sim, woman, home } = wifeWaitingAtHome();
    const next = secondHome(sim, home());

    sim.enqueue(playerCommand(PLAYER, { kind: 'assignHouse', entity: woman(), house: next }));
    runUntil(sim, () => sim.world.has(woman(), PickupClaim), 60, 'fetch for the empty larder');

    expect(sim.world.has(woman(), Resting)).toBe(false);
  });

  it('leaves at his trade a husband whose pressing need nothing serves, and calls him home once it passes', () => {
    const { sim, woman, man, home } = familySim(3);
    wed(sim, woman(), man());
    setSettlerJob(sim.world, man(), SMITH);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(sim, () => sim.world.tryGet(woman(), Resting)?.at === home(), 600, 'wife waits inside');
    // No temple, and his home serves no prayer: the bar presses with nothing to answer it.
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: man(), piety: 100 });
    for (let i = 0; i < 600; i++) {
      sim.step();
      expect(sim.world.has(man(), FamilyDuty)).toBe(false);
    }
    expect(sim.world.get(woman(), Marriage).child).toBeNull();

    sim.enqueueSetup({ kind: 'debugSetNeeds', target: man(), piety: 0 });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'child once the need passed');
  });

  it('a hungry wife short of the child cost eats her home meal indoors, not popped out to haul', () => {
    const { sim, woman, man, home } = familySim(3);
    hungryWifeWithOrder(sim, woman(), man(), home());
    expectHomeMealIndoors(sim, woman(), home());
  });

  it('a hungry wife whose order is blocked eats her home meal indoors, not popped out', () => {
    const { sim, woman, man, home } = familySim(3);
    hungryWifeWithOrder(sim, woman(), man(), home());
    setSettlerJob(sim.world, man(), SOLDIER);
    sim.step();
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('husbandAway');
    expectHomeMealIndoors(sim, woman(), home());
  });

  it('holds the order while the wife stands on other land than the home, never walking her into the water', () => {
    const { sim, home, spawn } = islandsSim();
    const woman = spawn(WOMAN_FIELDS, EAST_X);
    const man = spawn(CIVILIST, WEST_HOME_X + 2);
    wed(sim, woman, man);
    sim.world.add(woman, Residence, { home, since: 0 });
    sim.world.add(man, Residence, { home, since: 0 });
    sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });

    for (let t = 0; t < IDLE_REPLAN_PERIOD_TICKS; t++) sim.step();

    expect(sim.world.get(woman, ChildOrder).blocked).toBe('homeAcrossWater');
    expect(sim.world.has(woman, MoveGoal)).toBe(false);
    expect(sim.world.has(man, FamilyDuty)).toBe(false);
  });

  it('fetches the child cost from a pile on her own island, past a nearer one across the water', () => {
    const { sim, home, spawn } = islandsSim();
    const woman = spawn(WOMAN_FIELDS, WEST_SHORE_X);
    const man = spawn(CIVILIST, WEST_HOME_X + 2);
    wed(sim, woman, man);
    sim.world.add(woman, Residence, { home, since: 0 });
    sim.world.add(man, Residence, { home, since: 0 });
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: EAST_X, y: 0, amount: CHILD_FOOD_UNITS });
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 0, y: 0, amount: CHILD_FOOD_UNITS });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
    sim.step();

    const goal = sim.world.get(woman, MoveGoal).cell;
    expect(sim.terrain?.xOf(goal)).toBeLessThan(WEST_SHORE_X);
  });

  it('lets a husband walled off from the home go with its reason, and calls him once the way opens', () => {
    const { sim, woman, man, home } = familySim(3);
    sim.world.add(woman(), Marriage, { spouse: man(), child: null });
    sim.world.add(man(), Marriage, { spouse: woman(), child: null });
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    const wall = sim.world.create();
    sim.world.add(wall, Position, positionOfNode(0, 0));
    const walk = [13, 14].flatMap((dx) => [0, 1, 2, 3].map((dy) => ({ dx, dy })));
    stampResourceFootprintData(sim.world, wall, { walk, build: [], work: [] });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });

    for (let t = 0; t < 600; t++) {
      sim.step();
      if (t < WALK_WAIT_CHECK_TICKS) continue;
      expect(sim.world.get(woman(), ChildOrder).blocked).toBe('homeUnreachable');
      expect(sim.world.has(man(), FamilyDuty)).toBe(false);
      expect(sim.world.tryGet(woman(), Resting)?.at).not.toBe(home());
    }

    sim.world.destroy(wall);
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'child once the way opened');
  });

  it('tells the player once of a home behind a wall too long to prove closed, however often he tries', () => {
    // Both sides of the wall outgrow ROUTE_REGION_POCKET_CAP, so only a failed walk shows it is closed.
    const { sim, woman, man, home } = familySim(3, familyContent(), grassMap(80, 48));
    sim.world.add(woman(), Marriage, { spouse: man(), child: null });
    sim.world.add(man(), Marriage, { spouse: woman(), child: null });
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    const wall = sim.world.create();
    sim.world.add(wall, Position, positionOfNode(0, 0));
    const walk = Array.from({ length: 48 }, (_, dy) => [13, 14].map((dx) => ({ dx, dy }))).flat();
    stampResourceFootprintData(sim.world, wall, { walk, build: [], work: [] });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    const blocked = (): string | undefined => sim.world.get(woman(), ChildOrder).blocked;
    runUntil(sim, () => blocked() !== undefined, 600, 'the first walk fails');

    let calls = 0;
    let onDuty = false;
    for (let t = 0; t < 3 * UNREACHABLE_GOAL_MEMO_TICKS; t++) {
      sim.step();
      expect(blocked()).toBe('homeUnreachable');
      expect(sim.events.current().some((e) => e.kind === 'settlerLost')).toBe(false);
      const duty = sim.world.has(man(), FamilyDuty);
      if (duty && !onDuty) calls++;
      onDuty = duty;
    }
    expect(calls).toBeGreaterThan(1);

    sim.world.destroy(wall);
    runUntil(sim, () => blocked() === undefined, 1200, 'the way home is found');
    expect(isInside(sim.world, man(), home())).toBe(false);
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'child once the way opened');
  });

  it('names the missing food, not the closed way, once the way opens on an empty larder', () => {
    const { sim, woman, man, home } = familySim(3);
    sim.world.add(woman(), Marriage, { spouse: man(), child: null });
    sim.world.add(man(), Marriage, { spouse: woman(), child: null });
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    const wall = sim.world.create();
    sim.world.add(wall, Position, positionOfNode(0, 0));
    const walk = [13, 14].flatMap((dx) => [0, 1, 2, 3].map((dy) => ({ dx, dy })));
    stampResourceFootprintData(sim.world, wall, { walk, build: [], work: [] });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    const order = () => sim.world.get(woman(), ChildOrder);
    for (let t = 0; t < 600; t++) sim.step();
    expect(order().blocked).toBe('homeUnreachable');

    // The household ate its larder meanwhile.
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, 0);
    sim.world.destroy(wall);
    runUntil(sim, () => order().foodSearchMissed === true, 600, 'the food search misses');
    sim.step();
    expect(order().blocked).toBeUndefined();
  });

  it('holds the order while the husband serves a trade that never comes home, and resumes after', () => {
    const { sim, woman, man, home } = familySim(3);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 800, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    setSettlerJob(sim.world, man(), SOLDIER);
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    sim.step();
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('husbandAway');

    // He keeps the family's house, but nothing calls him into it: the order waits with its reason.
    let enteredHome = false;
    for (let i = 0; i < 600; i++) {
      sim.step();
      if (sim.world.tryGet(man(), Resting)?.at === home()) enteredHome = true;
    }
    expect(enteredHome).toBe(false);
    expect(sim.world.get(man(), Residence).home).toBe(home());
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('husbandAway');

    setSettlerJob(sim.world, man(), CIVILIST);
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'child after he came home');
  });

  it('blocks a child order while the husband is in animal form and refuses a new one', () => {
    const { sim, woman, man, home } = familySim(3);
    sim.world.add(woman(), Marriage, { spouse: man(), child: null });
    sim.world.add(man(), Marriage, { spouse: woman(), child: null });
    sim.world.add(woman(), Residence, { home: home(), since: 0 });
    sim.world.add(man(), Residence, { home: home(), since: 0 });
    sim.world.add(woman(), ChildOrder, { child: 'female' });
    expect(turnPersonIntoAnimal(sim.world, ctxOf(sim), man(), WOLF)).toBe(true);
    sim.step();
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('husbandAway');

    sim.world.remove(woman(), ChildOrder);
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    sim.step();
    expect(sim.world.has(woman(), ChildOrder)).toBe(false);
  });

  it('holds a new child at the population limit with its reason, and lets one under way finish', () => {
    const { sim, woman, home } = orderedCoupleAmong(OTHERS_AT_LIMIT);
    setCustomRules(sim.world, { populationLimit: SMALL_POPULATION_LIMIT });
    // A wife walking for the child's food takes up a new blocker at her next check.
    for (let i = 0; i < WALK_WAIT_CHECK_TICKS; i++) sim.step();
    expect(sim.world.get(woman(), ChildOrder).blocked).toBe('populationLimit');

    // One place more: the hearts start, and a person a script adds meanwhile does not stop the birth.
    setCustomRules(sim.world, { populationLimit: SMALL_POPULATION_LIMIT + 1 });
    runUntil(sim, () => sim.world.has(home(), MakingLove), 4000, 'hearts');
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 24, y: 2, tribe: VIKING, owner: PLAYER });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'birth under way');
  });

  it('refuses a child order on a seat at or past the population limit, leaving no order standing', () => {
    const { sim, woman, home } = housedCoupleAmong(OTHERS_PAST_LIMIT);
    setCustomRules(sim.world, { populationLimit: SMALL_POPULATION_LIMIT });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    sim.step();
    expect(sim.world.has(woman(), ChildOrder)).toBe(false);
    for (let i = 0; i < BIRTH_WINDOW_TICKS; i++) sim.step();
    expect(sim.world.has(home(), MakingLove)).toBe(false);
    expect(sim.world.get(woman(), Marriage).child).toBeNull();
  });

  it('never holds a child of a seat a map script runs at the population limit', () => {
    const { sim, woman } = orderedCoupleAmong(OTHERS_AT_LIMIT);
    sim.enqueueSetup({
      kind: 'setAiControl',
      player: PLAYER,
      enabled: true,
      computerEnabled: false,
      mapAiEnabled: false,
    });
    setCustomRules(sim.world, { populationLimit: SMALL_POPULATION_LIMIT });
    for (let i = 0; i < WALK_WAIT_CHECK_TICKS; i++) sim.step();
    expect(sim.world.get(woman(), ChildOrder).blocked).toBeUndefined();
  });

  it('turns the walking partner toward the other at once, abandoning a walk it had under way', () => {
    const sim = new Simulation({ seed: 3, content: familyContent(), map: grassMap(60, 30) });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 20,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    // Off her row, so the approach crosses rows as well as columns.
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 34, y: 20, tribe: VIKING, owner: PLAYER });
    sim.step();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    // The lower id walks to the partner: the woman, here already walking off west on an errand of her own.
    const [woman, man] = [...sim.world.query(Settler)].sort((a, b) => a - b);
    if (woman === undefined || man === undefined) throw new Error('setup: settlers missing');
    sim.world.add(woman, MoveGoal, { cell: terrain.nodeAt(0, 0) });
    for (let i = 0; i < 4; i++) sim.step();
    const hxOf = (e: Entity): number => {
      const p = sim.world.get(e, Position);
      return nodeOfPosition(p.x, p.y).hx;
    };
    const hxAtMatch = hxOf(woman);

    sim.enqueueSetup({ kind: 'marry', entity: woman });
    let westmost = hxAtMatch;
    const approachGoals = new Set<number>();
    runUntil(
      sim,
      () => {
        westmost = Math.min(westmost, hxOf(woman));
        const goal = sim.world.tryGet(woman, MoveGoal)?.cell;
        if (goal !== undefined && sim.world.has(woman, Wedding)) approachGoals.add(goal);
        return sim.world.has(woman, Marriage);
      },
      400,
      'wedding',
    );
    // At most the live step finishes west before she turns east toward him.
    expect(westmost).toBeGreaterThanOrEqual(hxAtMatch - 1);
    // Re-aimed once: the walk beside him then goes on unchanged to the kiss.
    expect(approachGoals.size).toBe(1);
    expect(sim.world.get(woman, Marriage).spouse).toBe(man);
  });

  it('lets a player move order take the walking partner off the approach, then resumes the wedding', () => {
    const { sim, woman, man } = approachingPair();
    sim.enqueue(playerCommand(PLAYER, { kind: 'moveUnit', entity: woman, x: 0, y: 0 }));
    runUntil(sim, () => hxOfSettler(sim, woman) <= 1, 400, 'the ordered walk west');
    runUntil(sim, () => sim.world.has(woman, Marriage), 600, 'wedding');
    expect(sim.world.get(woman, Marriage).spouse).toBe(man);
  });

  it('lets a player move order take the waiting partner away while the walker waits, then resumes', () => {
    const { sim, woman, man } = approachingPair();
    sim.enqueue(playerCommand(PLAYER, { kind: 'moveUnit', entity: man, x: 58, y: 0 }));
    sim.step();
    runUntil(
      sim,
      () => {
        // The walker stands for the order instead of re-aiming at every node the partner passes.
        if (sim.world.has(man, PlayerOrder)) expect(sim.world.has(woman, MoveGoal)).toBe(false);
        return hxOfSettler(sim, man) >= 57;
      },
      400,
      'the ordered walk east',
    );
    runUntil(sim, () => sim.world.has(woman, Marriage), 600, 'wedding');
    expect(sim.world.get(woman, Marriage).spouse).toBe(man);
  });

  it('lets the waiting partner run from a blow, then resumes the wedding', () => {
    const { sim, woman, man } = approachingPair();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    const hxAtBlow = hxOfSettler(sim, man);
    runFromBlow(sim.world, ctxOf(sim), terrain, man, terrain.nodeAt(hxAtBlow - 1, 0));
    sim.step();
    expect(sim.world.has(man, Fleeing)).toBe(true);
    runUntil(
      sim,
      () => {
        // The walker stands for the flight, as it does for an order.
        if (sim.world.has(man, Fleeing)) expect(sim.world.has(woman, MoveGoal)).toBe(false);
        return !sim.world.has(man, Fleeing);
      },
      200,
      'the run from the blow',
    );
    expect(hxOfSettler(sim, man)).toBeGreaterThan(hxAtBlow);
    expect(sim.world.has(woman, Wedding)).toBe(true);
    runUntil(sim, () => sim.world.has(woman, Marriage), 600, 'wedding');
    expect(sim.world.get(woman, Marriage).spouse).toBe(man);
  });

  it('cancels a paused wedding when a partner dies, keeping the other partner on its order', () => {
    const { sim, woman, man } = approachingPair();
    sim.enqueue(playerCommand(PLAYER, { kind: 'moveUnit', entity: man, x: 58, y: 0 }));
    sim.step();
    sim.enqueueSetup({ kind: 'debugKill', target: woman });
    runUntil(sim, () => !sim.world.isAlive(woman), 5, 'death');
    expect(sim.world.has(man, Wedding)).toBe(false);
    expect(sim.world.has(man, PlayerOrder)).toBe(true);
  });

  it('marrying after one spouse is already housed moves the other in (co-housed as one household)', () => {
    // User report 2026-07-17: assigning a woman to a house while she is still single, then marrying
    // her, left the husband unhoused - the home stayed a one-person household (door dot read single)
    // and makeChild never saw the couple together. Marriage now co-houses the pair.
    const { sim, woman, man, home } = familySim(23);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(sim.world.has(man(), Residence)).toBe(false); // the single man lives nowhere yet

    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage) && sim.world.has(man(), Marriage), 400, 'wedding');

    // On marriage the husband joins her home, and the two are one family (one homeSize slot).
    expect(sim.world.get(man(), Residence).home).toBe(home());
    const families = familiesOf(sim.world, home());
    expect(familyCountOf(sim.world, home())).toBe(families.length);
    expect(families).toHaveLength(1);
    expect(new Set(families[0])).toEqual(new Set([woman(), man()]));
  });

  it("marrying two separately housed singles moves the husband into the wife's home", () => {
    // The man spawns first, so the lower id is his: the wife's home wins regardless of ids.
    const sim = new Simulation({ seed: 29, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 22, y: 0 });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 16, y: 0, tribe: VIKING, owner: PLAYER });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 2,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const [man, woman] = settlers;
    const homes = [...sim.world.query(Building)].sort((a, b) => a - b);
    const [herHome, hisHome] = homes;
    if (man === undefined || woman === undefined || herHome === undefined || hisHome === undefined) {
      throw new Error('setup: settlers or homes missing');
    }
    expect(sim.world.get(man, Settler).jobType).toBe(CIVILIST);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: herHome });
    sim.enqueueSetup({ kind: 'assignHouse', entity: man, house: hisHome });
    sim.step();
    expect(sim.world.get(man, Residence).home).toBe(hisHome);

    sim.enqueueSetup({ kind: 'marry', entity: woman });
    runUntil(sim, () => sim.world.has(woman, Marriage) && sim.world.has(man, Marriage), 400, 'wedding');

    expect(sim.world.get(woman, Residence).home).toBe(herHome);
    expect(sim.world.get(man, Residence).home).toBe(herHome);
    expect(familiesOf(sim.world, herHome)).toHaveLength(1);
    expect(familiesOf(sim.world, hisHome)).toHaveLength(0);
  });

  it('marrying two singles of one home leaves them there as a single family', () => {
    const { sim, woman, man, home } = familySim(31);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'assignHouse', entity: man(), house: home() });
    sim.step();
    expect(familiesOf(sim.world, home())).toHaveLength(2);

    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage) && sim.world.has(man(), Marriage), 400, 'wedding');

    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(sim.world.get(man(), Residence).home).toBe(home());
    expect(familiesOf(sim.world, home())).toHaveLength(1);
  });

  it('marry auto-cancels when no eligible partner exists (a soldier is on a mission)', () => {
    const sim = new Simulation({ seed: 5, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 2,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: SOLDIER, x: 6, y: 0, tribe: VIKING, owner: PLAYER });
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const woman = settlers.find((e) => sim.world.has(e, Female)) as Entity;
    sim.enqueueSetup({ kind: 'marry', entity: woman });
    for (let i = 0; i < 20; i++) sim.step();
    // The only man is a soldier (on a mission) - nobody to marry, the order dissolved into nothing.
    expect(sim.world.has(woman, Wedding)).toBe(false);
    expect(sim.world.has(woman, Marriage)).toBe(false);
  });

  it('a barracks recruit may not marry - the drill would strand the bride', () => {
    const { sim, woman, man, home } = familySim(41);
    expect(findPartnerFor(sim.world, sim.content, woman(), sim.terrain, null)).toBe(man());
    // Committed to a drill the man is a soldier-to-be, even though his trade is civilian mid-walk:
    // the wedding would outlive the walk and leave the bride married to a man who never comes home.
    sim.world.add(man(), TrainingOrder, { house: home(), drillTicksLeft: 100, enrolled: 0, seated: true });
    expect(mayMarry(sim.world, sim.content, man())).toBe(false);
    expect(findPartnerFor(sim.world, sim.content, woman(), sim.terrain, null)).toBeNull();
  });

  it("marries only within the seeker's own player, passing over a nearer man of another", () => {
    const OTHER_PLAYER = 1;
    const { sim, woman, man } = familySim(43);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      x: 4,
      y: 0,
      tribe: VIKING,
      owner: OTHER_PLAYER,
    });
    sim.step();
    expect(findPartnerFor(sim.world, sim.content, woman(), sim.terrain, null)).toBe(man());
  });

  it('a widowed parent keeps the Marriage (the parent-child edge) until the child grows up', () => {
    const { sim, woman, man, home } = familySim(13);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'birth');
    const child = sim.world.get(woman(), Marriage).child as Entity;
    sim.enqueueSetup({ kind: 'debugKill', target: man() });
    runUntil(sim, () => !sim.world.isAlive(man()), 5, 'death');
    // Widowed mid-raising: the Marriage survives as the carrier of the parent-child edge - the family
    // still moves as one household, and the widow may not remarry yet.
    expect(sim.world.has(woman(), Marriage)).toBe(true);
    expect(familyOf(sim.world, woman())).toEqual([woman(), child]);
    expect(mayMarry(sim.world, sim.content, woman())).toBe(false);
    // The child growing up dissolves the stale dead-spouse union: the widow is free again.
    sim.world.remove(child, Age);
    expect(mayMarry(sim.world, sim.content, woman())).toBe(true);
  });

  it("a widower's home slot frees when his wife dies (a lone man is evicted)", () => {
    const { sim, woman, man, home } = familySim(31);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(man(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(man(), Residence).home).toBe(home()); // both housed as one family
    expect(familiesOf(sim.world, home())).toHaveLength(1);

    sim.enqueueSetup({ kind: 'debugKill', target: woman() });
    runUntil(sim, () => !sim.world.isAlive(woman()), 5, 'death');
    // Wife dead, no growing child: the lone man is widowed AND evicted, so the home slot is free for
    // a new family (familiesOf empty - assignHouse now finds a slot).
    expect(sim.world.has(man(), Marriage)).toBe(false);
    expect(sim.world.has(man(), Residence)).toBe(false);
    expect(familiesOf(sim.world, home())).toHaveLength(0);
  });

  it('a widow keeps her home when her husband dies (homes anchor on women)', () => {
    const { sim, woman, man, home } = familySim(41);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();

    sim.enqueueSetup({ kind: 'debugKill', target: man() });
    runUntil(sim, () => !sim.world.isAlive(man()), 5, 'death');
    // The surviving woman is widowed (free to remarry) but NOT evicted: she keeps her slot, and a new
    // husband joins her home on remarriage.
    expect(sim.world.has(woman(), Marriage)).toBe(false);
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(familiesOf(sim.world, home())).toHaveLength(1);
  });

  it("a widower's carve-out expires when his child grows up (evicted, slot freed)", () => {
    const { sim, woman, man, home } = familySim(43);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'birth');
    const child = sim.world.get(woman(), Marriage).child as Entity;
    sim.enqueueSetup({ kind: 'debugKill', target: woman() });
    runUntil(sim, () => !sim.world.isAlive(woman()), 5, 'death');
    expect(sim.world.get(man(), Residence).home).toBe(home()); // the carve-out holds while raising

    // Age the baby to the eve of adulthood; it moves up one stage per tick, so the second step runs the real
    // graduation path.
    sim.world.add(child, Age, { ticks: ADULT_AGE_TICKS - 1, asOf: null, stage: 'child' });
    sim.run(2);
    expect(sim.world.has(child, Age)).toBe(false); // grown - the carve-out expired
    // The widowed father is released: the stale union dissolves, he vacates, and the slot is free.
    expect(sim.world.has(man(), Marriage)).toBe(false);
    expect(sim.world.has(man(), Residence)).toBe(false);
    expect(familiesOf(sim.world, home())).toHaveLength(0);
  });

  it("a widower's carve-out expires when his child dies (evicted, slot freed)", () => {
    const { sim, woman, man, home } = familySim(47);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'female' });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'birth');
    const child = sim.world.get(woman(), Marriage).child as Entity;
    sim.enqueueSetup({ kind: 'debugKill', target: woman() });
    runUntil(sim, () => !sim.world.isAlive(woman()), 5, 'death');
    expect(sim.world.get(man(), Residence).home).toBe(home()); // the carve-out holds while raising

    sim.enqueueSetup({ kind: 'debugKill', target: child });
    runUntil(sim, () => !sim.world.isAlive(child), 5, 'child death');
    // The minor's death is the other expiry: the widowed father is released the same way.
    expect(sim.world.has(man(), Marriage)).toBe(false);
    expect(sim.world.has(man(), Residence)).toBe(false);
    expect(familiesOf(sim.world, home())).toHaveLength(0);
  });

  it('a widow stays housed when her child grows up (free to remarry, slot kept)', () => {
    const { sim, woman, man, home } = familySim(53);
    sim.enqueueSetup({ kind: 'marry', entity: woman() });
    runUntil(sim, () => sim.world.has(woman(), Marriage), 400, 'wedding');
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    sim.enqueueSetup({ kind: 'makeChild', entity: woman(), child: 'male' });
    runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'birth');
    const child = sim.world.get(woman(), Marriage).child as Entity;
    sim.enqueueSetup({ kind: 'debugKill', target: man() });
    runUntil(sim, () => !sim.world.isAlive(man()), 5, 'death');

    sim.world.add(child, Age, { ticks: ADULT_AGE_TICKS - 1, asOf: null, stage: 'child' });
    sim.run(2);
    // Same expiry, opposite sex: the stale union dissolves (she may remarry) but homes anchor on
    // women, so the widow keeps her slot and refills it by remarrying.
    expect(sim.world.has(woman(), Marriage)).toBe(false);
    expect(mayMarry(sim.world, sim.content, woman())).toBe(true);
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(familiesOf(sim.world, home())).toHaveLength(1);
  });

  it('home food feeds only residents', () => {
    const sim = new Simulation({ seed: 11, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 8, y: 0, tribe: VIKING, owner: PLAYER });
    sim.step();
    const stranger = [...sim.world.query(Settler)][0] as Entity;
    const home = homeOf(sim);
    sim.world.mut(home, Stockpile).amounts.set(FOOD, 2);
    // Starve the stranger: hungry beside a stocked home he does NOT live in - he never eats from it.
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: stranger, hunger: 100 });
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.world.get(home, Stockpile).amounts.get(FOOD)).toBe(2); // untouched - not his larder
    expect(needsOf(sim, stranger).hunger).toBe(ONE); // still starving (no other food)
    // Move him in: now it IS his larder and he eats.
    sim.enqueueSetup({ kind: 'assignHouse', entity: stranger, house: home });
    runUntil(sim, () => needsOf(sim, stranger).hunger < ONE, 200, 'resident meal');
    expect(sim.world.get(home, Stockpile).amounts.get(FOOD)).toBe(1);
  });

  it('a resident whose trade never comes home leaves the family larder alone', () => {
    const sim = new Simulation({ seed: 11, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: SOLDIER, x: 8, y: 0, tribe: VIKING, owner: PLAYER });
    sim.step();
    const soldier = [...sim.world.query(Settler)][0] as Entity;
    const home = homeOf(sim);
    sim.world.add(soldier, Residence, { home, since: 0 });
    sim.world.mut(home, Stockpile).amounts.set(FOOD, 2);
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: soldier, hunger: 100 });
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.world.get(home, Stockpile).amounts.get(FOOD)).toBe(2);
  });

  it('a hungry wife feeds herself before waiting, then bears the child (no home↔store starvation loop)', () => {
    // User report (AI player): a hungry wife starved in a loop - the child order dragged her home every
    // tick while the eat drive dragged her elsewhere, so she reached neither and never conceived. She now
    // eats first, from the larder or the distant store, and still bears the child.
    const sim = new Simulation({ seed: 4, content: familyContent(), map: grassMap(60, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 10,
      y: 1,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 11, y: 1, tribe: VIKING, owner: PLAYER });
    // The only food outside the home is a warehouse across the map - a long walk from the couple.
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, WAREHOUSE, VIKING), x: 54, y: 2 });
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const woman = settlers.find((e) => sim.world.has(e, Female)) as Entity;
    const man = settlers.find(
      (e) => !sim.world.has(e, Female) && sim.world.get(e, Settler).jobType === CIVILIST,
    ) as Entity;
    const home = homeOf(sim);
    const warehouse = [...sim.world.query(Building)].find(
      (e) => sim.world.get(e, Building).buildingType === WAREHOUSE,
    ) as Entity;

    wed(sim, woman, man);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: home });
    sim.step();
    sim.world.mut(warehouse, Stockpile).amounts.set(FOOD, 50);
    sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS + 1); // the cost and one meal
    // Send her into the wait already hungry: without feeding first she loops home↔store and starves.
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: woman, hunger: 80 });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
    sim.step();

    // Hunger only ever falls by eating, so a meal-sized dip below its peak proves she ate.
    let minHunger = needsOf(sim, woman).hunger;
    let peakHunger = minHunger;
    runUntil(
      sim,
      () => {
        const hunger = needsOf(sim, woman).hunger;
        if (hunger < minHunger) minHunger = hunger;
        if (hunger > peakHunger) peakHunger = hunger;
        return sim.world.get(woman, Marriage).child !== null;
      },
      4000,
      'hungry child-making',
    );
    expect(sim.world.isAlive(woman)).toBe(true); // fed herself instead of starving in the loop
    // She ate at least one whole meal (the tick's own rise may land alongside it), not merely seeded < ONE.
    expect(minHunger).toBeLessThanOrEqual(
      fx.sub(peakHunger, fx.sub(MEAL, needBar(NEED_DRAIN_UNITS_PER_TICK))),
    );
    expect(playedJobOf(sim.world, sim.content, sim.world.get(woman, Marriage).child as Entity)).toBe(
      BABY_FEMALE,
    );
  });

  it('a wife with no food to fetch searches once per retry period and resumes when a store fills', () => {
    const sim = new Simulation({ seed: 5, content: familyContent(), map: grassMap(40, 4) });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 10,
      y: 1,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 11, y: 1, tribe: VIKING, owner: PLAYER });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, WAREHOUSE, VIKING), x: 30, y: 2 });
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const woman = settlers.find((e) => sim.world.has(e, Female)) as Entity;
    const man = settlers.find(
      (e) => !sim.world.has(e, Female) && sim.world.get(e, Settler).jobType === CIVILIST,
    ) as Entity;
    const warehouse = [...sim.world.query(Building)].find(
      (e) => sim.world.get(e, Building).buildingType === WAREHOUSE,
    ) as Entity;
    wed(sim, woman, man);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: homeOf(sim) });
    sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
    const missed = (): boolean => sim.world.get(woman, ChildOrder).foodSearchMissed === true;
    runUntil(sim, missed, FOOD_SEARCH_RETRY_TICKS, 'first empty search');

    // Food lands just after a retry tick: she sees it on the next one, never in between.
    runUntil(
      sim,
      () => (sim.tick + woman) % FOOD_SEARCH_RETRY_TICKS === 0,
      FOOD_SEARCH_RETRY_TICKS,
      'retry tick',
    );
    expect(missed()).toBe(true);
    sim.world.mut(warehouse, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    for (let i = 1; i < FOOD_SEARCH_RETRY_TICKS; i++) {
      sim.step();
      expect(missed()).toBe(true);
    }
    sim.step();
    expect(missed()).toBe(false);
    expect(sim.world.has(woman, MoveGoal)).toBe(true); // off to the warehouse
  });

  it('a player meal order outranks the child errand, which resumes after the meal', () => {
    const sim = new Simulation({ seed: 4, content: familyContent(), map: grassMap(40, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 10,
      y: 1,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 11, y: 1, tribe: VIKING, owner: PLAYER });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, WAREHOUSE, VIKING), x: 24, y: 2 });
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const woman = settlers.find((e) => sim.world.has(e, Female)) as Entity;
    const man = settlers.find(
      (e) => !sim.world.has(e, Female) && sim.world.get(e, Settler).jobType === CIVILIST,
    ) as Entity;
    const home = homeOf(sim);
    const warehouse = [...sim.world.query(Building)].find(
      (e) => sim.world.get(e, Building).buildingType === WAREHOUSE,
    ) as Entity;

    wed(sim, woman, man);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: home });
    sim.step();
    sim.world.mut(warehouse, Stockpile).amounts.set(FOOD, 50);
    sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    // She is not hungry: only the order sends her out, and the child errand would otherwise hold her home.
    sim.enqueueSetup({ kind: 'makeChild', entity: woman, child: 'female' });
    sim.enqueueSetup({ kind: 'orderNeed', entity: woman, need: 'hunger' });
    sim.step();

    const ate = runUntil(
      sim,
      () => {
        const atomic = sim.world.tryGet(woman, CurrentAtomic);
        return atomic?.effect.kind === 'eat';
      },
      600,
      'ordered meal during the child errand',
    );
    expect(ate).toBeDefined();
    expect(sim.world.get(woman, ChildOrder).child).toBe('female'); // the errand only waited
    runUntil(sim, () => sim.world.get(woman, Marriage).child !== null, 4000, 'child after the meal');
  });

  it.each([
    ['hungry', 85, undefined],
    ['ordered to eat', 0, 'hunger'],
  ] as const)(
    'a wife hauling the child cost eats the food in her hands once %s',
    (_case, hunger, ordered) => {
      const { sim, woman, man, home } = familySim(3);
      orderChildOf(sim, woman(), man(), home());
      runUntil(sim, () => sim.world.has(woman(), Carrying), 600, 'lift');
      expect(sim.world.has(woman(), FamilyDuty)).toBe(true);

      sim.enqueueSetup({ kind: 'debugSetNeeds', target: woman(), hunger });
      if (ordered !== undefined) sim.enqueueSetup({ kind: 'orderNeed', entity: woman(), need: ordered });
      const meal = (): boolean => sim.world.tryGet(woman(), CurrentAtomic)?.effect.kind === 'eat';
      runUntil(
        sim,
        () => meal() || (sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0) > 0,
        600,
        'meal or delivery',
      );

      expect(meal()).toBe(true);
      expect(sim.world.has(woman(), Carrying)).toBe(false);
      runUntil(sim, () => sim.world.get(woman(), Marriage).child !== null, 4000, 'child after the meal');
    },
  );

  it('a hungry wife on an equip errand of the player, which waits for critical hunger, hauls on', () => {
    const { sim, woman, home } = orderedCoupleAmong(0);
    runUntil(sim, () => sim.world.has(woman(), Carrying), 600, 'lift');
    sim.world.add(woman(), EquipOrder, {
      group: 'misc',
      slot: 0,
      goodType: FOOD_EXTRA,
      returnTo: null,
      stage: 'acquire',
      issuer: 'player',
      queued: [],
    });
    sim.enqueueSetup({ kind: 'debugSetNeeds', target: woman(), hunger: 85 });
    runUntil(sim, () => (sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0) > 0, 300, 'delivery');
  });

  it('homeSize caps FAMILIES: singles fill the slots, the family past the last slot is refused', () => {
    const { sim, woman, man, home } = familySim(13);
    // Two unrelated singles = two families, in a homeSize-3 home: both fit.
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.enqueueSetup({ kind: 'assignHouse', entity: man(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(sim.world.get(man(), Residence).home).toBe(home()); // not her family - its own slot
    // Two more singles: the third slot fills, the fourth family is refused.
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 20, y: 0, tribe: VIKING, owner: PLAYER });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 22, y: 0, tribe: VIKING, owner: PLAYER });
    sim.step();
    const singles = [...sim.world.query(Settler)]
      .sort((a, b) => a - b)
      .filter((e) => e !== woman() && e !== man());
    const [third, fourth] = singles as [Entity, Entity];
    sim.enqueueSetup({ kind: 'assignHouse', entity: third, house: home() });
    sim.enqueueSetup({ kind: 'assignHouse', entity: fourth, house: home() });
    sim.step();
    expect(sim.world.get(third, Residence).home).toBe(home());
    expect(sim.world.has(fourth, Residence)).toBe(false); // all three family slots taken
    // A resident re-assigning into its own home is a no-op, never a refused "fourth family".
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
  });

  it('unassignHouse moves the whole family out and frees the slot (the inverse of assignHouse)', () => {
    const { sim, woman, man, home } = familySim(29);
    // Marry the pair directly (skip the wedding walk) and house them: one family in one slot.
    wed(sim, woman(), man());
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
    expect(sim.world.get(man(), Residence).home).toBe(home());
    expect(familiesOf(sim.world, home())).toHaveLength(1);

    // One command on either spouse moves the whole household out - both lose Residence, the slot frees.
    sim.enqueueSetup({ kind: 'unassignHouse', entity: man() });
    sim.step();
    expect(sim.world.has(woman(), Residence)).toBe(false);
    expect(sim.world.has(man(), Residence)).toBe(false);
    expect(familiesOf(sim.world, home())).toHaveLength(0);

    // The freed home takes a family again - assignHouse refills exactly what unassignHouse emptied.
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();
    expect(sim.world.get(woman(), Residence).home).toBe(home());
  });

  it('two order-holding couples in one home take turns: both bear a child, neither cancels the other', () => {
    // Regression (user report 2026-07-16): MakingLove was keyed on the home with no owner, so the second
    // couple's order saw "hearts but MY spouses aren't inside" and cancelled the first couple's session
    // every tick - both couples entered, instantly stepped back out, and no child was ever born.
    const sim = new Simulation({ seed: 21, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    for (const [who, x] of [
      [WOMAN_FIELDS, 2],
      [CIVILIST, 4],
      [WOMAN_FIELDS, 16],
      [CIVILIST, 18],
    ] as const) {
      sim.enqueueSetup({
        kind: 'spawnSettler',
        ...personFields(who),
        x,
        y: 0,
        tribe: VIKING,
        owner: PLAYER,
      });
    }
    sim.step();
    const settlers = [...sim.world.query(Settler)].sort((a, b) => a - b);
    const women = settlers.filter((e) => sim.world.has(e, Female));
    const men = settlers.filter(
      (e) => !sim.world.has(e, Female) && sim.world.get(e, Settler).jobType === CIVILIST,
    );
    const [wifeA, wifeB] = women as [Entity, Entity];
    const [manA, manB] = men as [Entity, Entity];
    wed(sim, wifeA, manA);
    wed(sim, wifeB, manB);
    const home = homeOf(sim);
    sim.enqueueSetup({ kind: 'assignHouse', entity: wifeA, house: home });
    sim.enqueueSetup({ kind: 'assignHouse', entity: wifeB, house: home });
    sim.enqueueSetup({ kind: 'makeChild', entity: wifeA, child: 'female' });
    sim.enqueueSetup({ kind: 'makeChild', entity: wifeB, child: 'male' });
    sim.step();
    // The larder holds one child's cost: the couples must conceive one AFTER the other.
    sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(
      sim,
      () => women.some((wife) => sim.world.get(wife, Marriage).child !== null),
      4000,
      'first birth',
    );
    // Arrival order includes turning: either couple may reach the home first.
    const waiting = women.filter((wife) => sim.world.get(wife, Marriage).child === null);
    expect(waiting).toHaveLength(1); // one cost, one session
    const second = waiting[0];
    if (second === undefined) throw new Error('expected one waiting couple');
    // Restock: the second couple's turn.
    sim.world.mut(home, Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS);
    runUntil(sim, () => sim.world.get(second, Marriage).child !== null, 4000, 'second birth');
    expect(sim.world.get(wifeA, Marriage).child).not.toBeNull();
    expect(sim.world.get(wifeB, Marriage).child).not.toBeNull();
  });

  it('a woman takes no trade: setJob is a recoverable no-op on her', () => {
    const { sim, woman } = familySim(15);
    sim.enqueueSetup({ kind: 'setJob', entity: woman(), jobType: SOLDIER });
    sim.step();
    expect(sim.world.get(woman(), Settler).jobType).toBe(CIVILIST); // her profession is for life
  });

  it('reserves a home for the family while it is still under construction', () => {
    const { sim, woman, home } = familySim(16);
    sim.world.mut(home(), Building).built = fx.fromInt(0);
    sim.world.add(home(), UnderConstruction, { labor: fx.fromInt(0) });

    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    sim.step();

    expect(sim.world.get(woman(), Residence).home).toBe(home());
  });

  it('a housewife hoards: with a home and no child order she stocks the larder to capacity', () => {
    const { sim, woman, home } = familySim(17);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    // The ground pile holds 3 food and the larder caps at 5 - she hauls everything reachable home.
    runUntil(sim, () => (sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0) >= 3, 2000, 'hoarding');
    expect(sim.world.has(woman(), ChildOrder)).toBe(false); // no order drove this - the hoard rung did
  });

  it('a housewife stocks the larder from her own island, past a nearer pile across the water', () => {
    const { sim, home, spawn } = islandsSim();
    const woman = spawn(WOMAN_FIELDS, WEST_SHORE_X);
    sim.world.add(woman, Residence, { home, since: 0 });
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: EAST_X, y: 0, amount: CHILD_FOOD_UNITS });
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 0, y: 0, amount: CHILD_FOOD_UNITS });
    sim.step();

    stepToIdleReplan(sim, woman);

    const goal = sim.world.get(woman, MoveGoal).cell;
    expect(sim.terrain?.xOf(goal)).toBeLessThan(WEST_SHORE_X);
  });

  it('a second housewife hauls from the farther pile while the first walks to the nearer one', () => {
    const sim = new Simulation({ seed: 9, content: familyContent(), map: grassMap(28, 4) });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 2,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 2,
      y: 0,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.step();
    const [first, second] = [...sim.world.query(Female)].sort((a, b) => a - b);
    if (first === undefined || second === undefined) throw new Error('setup: women missing');
    const home = homeOf(sim);
    const pileAt = (x: number): Entity => {
      const pile = sim.world.create();
      sim.world.add(pile, Position, { x: fx.fromInt(x), y: fx.fromInt(2) });
      sim.world.add(pile, Stockpile, { amounts: new Map([[FOOD, 1]]) });
      return pile;
    };
    const near = pileAt(4);
    const far = pileAt(17);
    sim.enqueueSetup({ kind: 'assignHouse', entity: first, house: home });
    sim.enqueueSetup({ kind: 'assignHouse', entity: second, house: home });

    runUntil(
      sim,
      () => sim.world.has(first, PickupClaim) && sim.world.has(second, PickupClaim),
      IDLE_REPLAN_PERIOD_TICKS * 2,
      'both hauls claimed',
    );

    expect(sim.world.get(first, PickupClaim)).toEqual({ source: near, goodType: FOOD, amount: 1 });
    expect(sim.world.get(second, PickupClaim)).toEqual({ source: far, goodType: FOOD, amount: 1 });
  });

  it('a woman carrying food leaves a full larder door instead of retrying its delivery', () => {
    const { sim, woman, home } = familySim(24);
    if (sim.terrain === undefined) throw new Error('setup: terrain missing');
    const door = interactionCell(sim.world, ctxOf(sim), sim.terrain, home());
    sim.world.add(woman(), Residence, { home: home(), since: 0 });
    sim.world.add(woman(), Position, positionOfNode(sim.terrain.xOf(door), sim.terrain.yOf(door)));
    sim.world.add(woman(), Carrying, { goodType: FOOD, amount: 1 });
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, 5);

    sim.run(IDLE_REPLAN_PERIOD_TICKS + DROP_AND_STEP_OFF_TICKS); // her next idle beat, then the drop and a step

    expect(sim.world.has(woman(), Carrying)).toBe(false);
    const at = sim.world.get(woman(), Position);
    expect(nodeOfPosition(at.x, at.y)).not.toEqual({ hx: sim.terrain.xOf(door), hy: sim.terrain.yOf(door) });
    expect(sim.world.get(home(), Stockpile).amounts.get(FOOD)).toBe(5);
  });

  it("a housewife leaves a store's food alone while her larder slot for it is full", () => {
    const sim = new Simulation({ seed: 5, content: familyContent(), map: grassMap(40, 4) });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HOME, VIKING), x: 10, y: 0 });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 10,
      y: 1,
      tribe: VIKING,
      owner: PLAYER,
    });
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, WAREHOUSE, VIKING), x: 24, y: 2 });
    sim.step();
    const woman = [...sim.world.query(Female)][0] as Entity;
    const home = homeOf(sim);
    const warehouse = [...sim.world.query(Building)].find(
      (e) => sim.world.get(e, Building).buildingType === WAREHOUSE,
    ) as Entity;
    const HELD = 10;
    sim.world.mut(home, Stockpile).amounts.set(FOOD, LARDER_SLOT);
    sim.world.mut(warehouse, Stockpile).amounts.set(FOOD, HELD);
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman, house: home });

    // The `food_extra` slot is empty, but the store holds no `food_extra`: nothing to fetch.
    for (let i = 0; i < 600; i++) {
      sim.step();
      expect(sim.world.has(woman, Carrying)).toBe(false);
    }
    expect(sim.world.get(warehouse, Stockpile).amounts.get(FOOD)).toBe(HELD);

    sim.world.mut(warehouse, Stockpile).amounts.set(FOOD_EXTRA, 1);
    runUntil(
      sim,
      () => (sim.world.get(home, Stockpile).amounts.get(FOOD_EXTRA) ?? 0) === 1,
      2000,
      'extra haul',
    );
    expect(sim.world.get(warehouse, Stockpile).amounts.get(FOOD)).toBe(HELD);
  });

  it('a hoarding wife whose route to the nearest pile failed hauls from the second pile instead', () => {
    const { sim, woman, home } = familySim(23);
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 17, y: 2, amount: 2 }); // a second, farther pile
    sim.enqueueSetup({ kind: 'assignHouse', entity: woman(), house: home() });
    // Retire the near pile's cell as her failed goal BEFORE her first plan, the state a shed dead
    // route leaves behind (an intermediate step would let her lift from it first).
    const near = [...sim.world.query(Stockpile, Position)].find(
      (e) => !sim.world.has(e, Building) && fx.toFloat(sim.world.get(e, Position).x) < 10,
    );
    if (near === undefined || sim.terrain === undefined) throw new Error('setup: near pile missing');
    const p = sim.world.get(near, Position);
    const n = nodeOfPosition(p.x, p.y);
    noteUnreachableGoal(sim.world, ctxOf(sim), woman(), sim.terrain.nodeAtClamped(n.hx, n.hy));

    // Her first haul lands from the far pile while the near one stays untouched - the memo read in
    // the family food search, not just the economy picks (the fetch walks the pile's own cell).
    runUntil(sim, () => (sim.world.get(home(), Stockpile).amounts.get(FOOD) ?? 0) >= 1, 2000, 'far haul');
    expect(sim.world.get(near, Stockpile).amounts.get(FOOD)).toBe(3);
  });

  it('a wife stocking the larder from two single-unit piles lifts both instead of hiding each from herself', () => {
    // The family pass runs before the planner releases her last trip's claim; her own claim must never
    // steer her away from the unit she walked to.
    const { sim, woman, man, home } = familySim(31);
    for (const e of sim.world.query(Stockpile)) sim.world.mut(e, Stockpile).amounts.clear();
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 4, y: 2, amount: 1 });
    sim.enqueueSetup({ kind: 'dropGood', good: FOOD, x: 20, y: 2, amount: 1 });
    orderChildOf(sim, woman(), man(), home());
    sim.step();
    sim.world.mut(home(), Stockpile).amounts.set(FOOD, CHILD_FOOD_UNITS - 2);
    runUntil(sim, () => sim.world.has(home(), MakingLove), 3000, 'larder stocked from both piles');
  });
});

describe('marry matches the nearest partner', () => {
  it('weds a man of her own island over a nearer one ashore from a home across the water', () => {
    const { sim, home, spawn } = islandsSim();
    const woman = spawn(WOMAN_FIELDS, EAST_X);
    const visitor = spawn(CIVILIST, EAST_BESIDE_X);
    sim.world.add(visitor, Residence, { home, since: 0 });
    const islander = spawn(CIVILIST, EAST_FAR_X);

    sim.enqueueSetup({ kind: 'marry', entity: woman });
    sim.step();

    expect(sim.world.get(woman, Wedding).partner).toBe(islander);
  });

  it('a woman weds a farther working man over a nearer civilian, and the civilian once every worker is wed', () => {
    const { sim, spawn } = islandsSim();
    const woman = spawn(WOMAN_FIELDS, EAST_X);
    const civilian = spawn(CIVILIST, EAST_BESIDE_X);
    const worker = spawn(WOODCUTTER, EAST_FAR_X);
    expect(findPartnerFor(sim.world, sim.content, woman, sim.terrain, null)).toBe(worker);

    const wife = spawn(WOMAN_FIELDS, EAST_FAR_X);
    wed(sim, worker, wife);
    expect(findPartnerFor(sim.world, sim.content, woman, sim.terrain, null)).toBe(civilian);
  });

  it('weds the bachelor with the shorter walk, not the nearer one across a river', () => {
    const MAP_CELLS = { width: 32, height: 12, river: 14, fordRows: 2 };
    const ROW = 8;
    /** Ten nodes west of the woman by line, over the river and round its ford by walk. */
    const ACROSS_X = 24;
    /** Fourteen nodes east of her on her own bank. */
    const OWN_BANK_X = 48;
    const sim = new Simulation({
      seed: 3,
      content: familyContent(),
      map: waterColumnMap(MAP_CELLS.width, MAP_CELLS.height, MAP_CELLS.river, MAP_CELLS.fordRows),
    });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    const spawn = (who: SpawnedPerson, x: number): Entity => {
      const before = new Set(sim.world.query(Settler));
      sim.enqueueSetup({
        kind: 'spawnSettler',
        ...personFields(who),
        x,
        y: ROW,
        tribe: VIKING,
        owner: PLAYER,
      });
      sim.step();
      const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
      if (spawned === undefined) throw new Error('setup: settler missing');
      return spawned;
    };
    const woman = spawn(WOMAN_FIELDS, EAST_X);
    const across = spawn(WOODCUTTER, ACROSS_X);
    const ownBank = spawn(WOODCUTTER, OWN_BANK_X);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const limit = navigationLimitFor(sim.world, sim.content, terrain, woman);

    expect(findPartnerFor(sim.world, sim.content, woman, terrain, limit)).toBe(ownBank);
    // Ranked by the line the man across the water is the nearer, and he is hers to wed.
    expect(findPartnerFor(sim.world, sim.content, woman, terrain, null)).toBe(across);
    const wife = spawn(WOMAN_FIELDS, OWN_BANK_X);
    wed(sim, ownBank, wife);
    expect(findPartnerFor(sim.world, sim.content, woman, terrain, limit)).toBe(across);
  });
});
