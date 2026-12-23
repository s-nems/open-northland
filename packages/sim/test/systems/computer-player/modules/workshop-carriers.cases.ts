import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Building,
  Carrying,
  JobAssignment,
  removeCurrentAtomic,
  Settler,
  setProfessionProgression,
  setStockAmount,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import { contentIndex } from '../../../../src/core/content-index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { CORE_CREW_FROM_TICKS } from '../../../../src/systems/computer-player/game-phase.js';
import {
  BUILDER_CAP,
  DEFAULT_BUILD_ORDER,
  SeatSupply,
  type SupplyLines,
  supplyLines,
} from '../../../../src/systems/computer-player/index.js';
import {
  buildingStaffing,
  type HeldStaff,
  type SeatStaffing,
} from '../../../../src/systems/computer-player/workforce/staffing-plan.js';
import type { BuildingStaffing } from '../../../../src/systems/computer-player/workforce/staffing-rows.js';
import { EAT_ATOMIC_ID } from '../../../../src/systems/settlers/atomics/start.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  aiSim,
  BAKER,
  BAKERY_TYPE,
  BUILDER,
  CARRIER,
  COLLECTOR,
  collectModule,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  FARMER,
  HQ_TYPE,
  MILL_TYPE,
  MUD,
  placeHq,
  SEAT,
  STONE,
  spawnMen,
  VIKING,
  WOOD,
} from '../support.js';

/** The pottery's and mason hut's crews: the first craftsman's carrier, the supply carrier an upgraded
 *  workshop keeps while its goods run short, the second potter while a product runs short or, at the top
 *  pottery, the crockery is wanted, the potters' product split with its glut sink, and a workshop resting
 *  while its products lie at glut early in the game. The farm's and mill's crews sized by the grain and
 *  flour they lack, the phase's gluts, and the stores' carriers late in the game. */

const POTTER = 12;
const MASON = 13;
const BRICK = 50;
const TILE = 51;
const CROCKERY = 52;
const PILLAR = 53;
const ORNAMENT = 54;
const POTTERY = 50;
const POTTERY_UPGRADED = 51;
const MASON_HUT = 52;
const MASON_HUT_UPGRADED = 53;
const POTTERY_TOP = 54;
/** The top pottery's potter seats. */
const TOP_POTTERY_POTTERS = 3;
/** Enough men that the pool still has a spare hand after the builder reserve and every early post. */
const SPARE_MEN = 20;
/** The top home's own bill lines of the materials, so each good's supply unit is its own number. */
const TOP_HOME_MATERIALS = [
  { goodType: STONE, amount: 4 },
  { goodType: BRICK, amount: 3 },
  { goodType: TILE, amount: 2 },
  { goodType: PILLAR, amount: 5 },
  { goodType: ORNAMENT, amount: 1 },
] as const;

function workshop(
  typeId: number,
  id: string,
  craft: number,
  crafters: number,
  outputs: readonly number[],
  upgradeTarget?: number,
  inputs: readonly number[] = [],
) {
  return {
    typeId,
    id,
    kind: 'workplace' as const,
    workers: [
      { jobType: craft, count: crafters },
      { jobType: CARRIER, count: 1 },
    ],
    recipes: outputs.map((goodType) => ({
      inputs: inputs.map((input) => ({ goodType: input, amount: 1 })),
      outputs: [{ goodType, amount: 1 }],
    })),
    stock: outputs.map((goodType) => ({ goodType, capacity: 10 })),
    construction: [{ goodType: 1, amount: 1 }],
    ...(upgradeTarget === undefined ? {} : { upgradeTarget }),
  };
}

function workshopsContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [
        ...base.goods,
        ...(
          [
            [BRICK, 'brick'],
            [TILE, 'tile'],
            [CROCKERY, 'crockery'],
            [PILLAR, 'pillar'],
            [ORNAMENT, 'ornament'],
          ] as const
        ).map(([typeId, id]) => ({ typeId, id })),
      ],
      jobs: [...base.jobs, { typeId: POTTER, id: 'potter' }, { typeId: MASON, id: 'mason' }],
      buildings: [
        ...base.buildings.map((b) =>
          b.id === 'home_level_02' ? { ...b, construction: [...b.construction, ...TOP_HOME_MATERIALS] } : b,
        ),
        workshop(POTTERY, 'work_pottery_00', POTTER, 1, [BRICK], POTTERY_UPGRADED),
        workshop(POTTERY_UPGRADED, 'work_pottery_01', POTTER, 2, [BRICK, TILE], POTTERY_TOP),
        workshop(POTTERY_TOP, 'work_pottery_02', POTTER, TOP_POTTERY_POTTERS, [BRICK, TILE, CROCKERY]),
        workshop(MASON_HUT, 'work_mason_hut_00', MASON, 1, [PILLAR], MASON_HUT_UPGRADED, [STONE]),
        workshop(MASON_HUT_UPGRADED, 'work_mason_hut_01', MASON, 2, [PILLAR, ORNAMENT]),
      ],
    }),
  );
}

interface Seat {
  readonly sim: Simulation;
  /** One decision at `tick`, the game's start by default. */
  decide(tick?: number): Command[];
  apply(commands: readonly Command[]): void;
  crew(building: Entity, job: number): Entity[];
  /** Put `units` of each good into the headquarters. */
  stock(goods: readonly number[], units: number): void;
}

/** A seat over `content` with the HQ, `men` builders and a building of each of `buildingTypes`, placed
 *  side by side along one row. */
function seatOn(content: ContentSet, buildingTypes: readonly number[], men: number): Seat {
  const sim = aiSim(1, content);
  placeHq(sim);
  for (const [i, buildingType] of buildingTypes.entries()) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, buildingType, VIKING),
      x: FIRST_BUILDING_X + i * BUILDING_SPACING,
      y: 16,
      owner: SEAT,
    });
  }
  spawnMen(sim, men, BUILDER);
  sim.step();
  return {
    sim,
    decide: (tick = 0) => [...collectModule.run(sim.world, { ...ctxOf(sim, tick), content }, SEAT)],
    apply(commands) {
      for (const c of commands) sim.enqueueSetup(c);
      sim.step();
    },
    crew: (building, job) =>
      [...sim.world.query(Settler, JobAssignment)].filter(
        (e) =>
          sim.world.get(e, JobAssignment).workplace === building && sim.world.get(e, Settler).jobType === job,
      ),
    stock(goods, units) {
      for (const good of goods) setStockAmount(sim.world, entityOfBuilding(sim, HQ_TYPE), good, units);
    },
  };
}

const FIRST_BUILDING_X = 40;
const BUILDING_SPACING = 10;

function workshopSeat(men = BUILDER_CAP + SPARE_MEN): Seat {
  const content = workshopsContent();
  const seat = seatOn(content, [POTTERY, MASON_HUT], men);
  // The clay and stone the two workshops eat: plentiful, so their carriers are hired at all.
  for (const good of RAW_GOODS) seat.stock([good], linesOf(content, good).comfort);
  return seat;
}

/** The default build order's supply lines of `good` over `content`. */
function linesOf(content: ContentSet, good: number): SupplyLines {
  const lines = supplyLines(content, DEFAULT_BUILD_ORDER, 'opening').get(good);
  if (lines === undefined) throw new Error(`good ${good} is not managed`);
  return lines;
}

/** Stock every good at its own line. */
function stockAtLine(
  seat: Seat,
  goods: readonly number[],
  line: 'short' | 'comfort' | 'glut',
  offset = 0,
): void {
  const content = workshopsContent();
  for (const good of goods) seat.stock([good], linesOf(content, good)[line] + offset);
}

/** The raw goods the two workshops eat, and the builders need too. */
const RAW_GOODS = [MUD, STONE];

describe('workforce module - a workshop with nothing left to make', () => {
  it('lets the lone mason and his carrier go while the pillars lie at glut, and hires him back once they run short', () => {
    const seat = workshopSeat();
    seat.apply(seat.decide());
    const hut = entityOfBuilding(seat.sim, MASON_HUT);
    const [mason] = seat.crew(hut, MASON);
    const [carrier] = seat.crew(hut, CARRIER);
    if (mason === undefined || carrier === undefined) throw new Error('expected the mason hut crew');
    const released = () =>
      seat.decide().filter((c) => c.kind === 'setJob' && (c.entity === mason || c.entity === carrier));
    const masonHires = () =>
      seat
        .decide()
        .filter((c) => c.kind === 'assignWorker' && c.building === hut && c.jobPriority.includes(MASON));

    stockAtLine(seat, [PILLAR], 'glut', -1);
    expect(released()).toEqual([]);
    stockAtLine(seat, [PILLAR], 'glut');
    // Never mid-action or under a load: the trade change would cancel the one or drop the other.
    seat.sim.world.add(mason, Carrying, { goodType: STONE, amount: 1 });
    expect(released()).toEqual([{ kind: 'setJob', entity: carrier, jobType: BUILDER }]);
    seat.sim.world.remove(mason, Carrying);
    addCurrentAtomic(seat.sim.world, mason, {
      atomicId: EAT_ATOMIC_ID,
      duration: 50,
      effect: { kind: 'eat', goodType: STONE, from: null },
      targetEntity: mason,
      targetTile: null,
    });
    expect(released()).toEqual([{ kind: 'setJob', entity: carrier, jobType: BUILDER }]);
    removeCurrentAtomic(seat.sim.world, mason);
    expect(released()).toEqual([
      { kind: 'setJob', entity: carrier, jobType: BUILDER },
      { kind: 'setJob', entity: mason, jobType: BUILDER },
    ]);
    seat.apply(released());
    expect(seat.crew(hut, MASON)).toEqual([]);

    // The empty hut waits down to the short line, and takes a mason back under it.
    stockAtLine(seat, [PILLAR], 'short');
    expect(masonHires()).toEqual([]);
    stockAtLine(seat, [PILLAR], 'short', -1);
    expect(masonHires()).toHaveLength(1);
  });

  it('rests the mason at any clock while the sites run short of stone and his pillars reach their comfort line', () => {
    const seat = workshopSeat();
    seat.apply(seat.decide());
    const content = workshopsContent();
    const hut = entityOfBuilding(seat.sim, MASON_HUT);
    for (const tick of [0, CORE_CREW_FROM_TICKS]) {
      const tiers = (held: HeldStaff) => planOf(seat, content, hut, held, tick);
      stockAtLine(seat, [STONE], 'short', -1);
      stockAtLine(seat, [PILLAR], 'comfort');
      expect(tiers(alone)).toMatchObject({ operatorMin: 0, operatorTarget: 0 });
      // Pillars under their comfort line keep him at work while the stone runs short.
      stockAtLine(seat, [PILLAR], 'comfort', -1);
      expect(tiers(alone)).toMatchObject({ operatorMin: 1, operatorTarget: 1 });
      // The empty hut waits until the pillars run short or the stone reaches its comfort line.
      stockAtLine(seat, [PILLAR], 'short');
      stockAtLine(seat, [STONE], 'comfort', -1);
      expect(tiers(crewOf(0))).toMatchObject({ operatorMin: 0, operatorTarget: 0 });
      stockAtLine(seat, [PILLAR], 'short', -1);
      expect(tiers(crewOf(0))).toMatchObject({ operatorMin: 1, operatorTarget: 1 });
    }
    // From the core-crew time on, stone at its comfort line brings him back whatever the pillars.
    stockAtLine(seat, [PILLAR], 'glut');
    stockAtLine(seat, [STONE], 'comfort');
    expect(planOf(seat, content, hut, crewOf(0), CORE_CREW_FROM_TICKS)).toMatchObject({
      operatorMin: 1,
      operatorTarget: 1,
    });
  });
});

const WHEAT = 60;
const FLOUR = 61;
const MILLER = 19;
/** The fixture's one food good, which stands in for the bakery's bread. */
const FOOD_SIMPLE = 3;
/** The mill's wheat shelf and the bakery's flour shelf, the consumers' shelves that size each good's unit. */
const INPUT_SHELF = 10;

/** The AI content with the grain chain: the farm grows wheat, the mill grinds it and the bakery bakes the
 *  flour. */
function grainContent(): ContentSet {
  const base = aiContent();
  const shelf = (goodType: number) => ({ goodType, capacity: INPUT_SHELF, input: false });
  const recipe = (input: number, output: number) => ({
    inputs: [{ goodType: input, amount: 1 }],
    outputs: [{ goodType: output, amount: 1 }],
    ticks: 180,
  });
  return parseContentSet(
    withLooks({
      ...base,
      goods: [
        ...base.goods,
        // Field-farmed, as the real wheat: the farm sows it.
        {
          typeId: WHEAT,
          id: 'wheat',
          weight: 1,
          atomics: { harvest: 29, cultivate: 35, plant: 34 },
          farming: { stages: 5, yieldPerField: 1, fieldRadius: 8, maxFields: 6 },
        },
        { typeId: FLOUR, id: 'flour', weight: 1 },
      ],
      buildings: base.buildings.map((b) => {
        if (b.typeId === FARM_TYPE) return { ...b, produces: [WHEAT] };
        if (b.typeId === MILL_TYPE)
          return { ...b, recipes: [recipe(WHEAT, FLOUR)], stock: [shelf(WHEAT), shelf(FLOUR)] };
        if (b.typeId === BAKERY_TYPE)
          return { ...b, recipes: [recipe(FLOUR, FOOD_SIMPLE)], stock: [shelf(FLOUR), ...b.stock] };
        return b;
      }),
    }),
  );
}

/** The operators a building's plan staffs per tier at `tick`, with `held` its live crew. */
function operatorTiers(seat: Seat, content: ContentSet, building: Entity, held: HeldStaff, tick = 0) {
  const plan = planOf(seat, content, building, held, tick);
  return {
    min: plan.operatorMin,
    target: plan.operatorTarget,
    surplus: plan.operatorSurplus ?? plan.operatorTarget,
  };
}

function planOf(
  seat: Seat,
  content: ContentSet,
  building: Entity,
  held: HeldStaff,
  tick = 0,
  breadChainOpen = false,
): BuildingStaffing {
  const { world } = seat.sim;
  const ctx = { ...ctxOf(seat.sim, tick), content };
  const owned = ownedBuildings(world, SEAT);
  const staffing: SeatStaffing = {
    player: SEAT,
    owned,
    supply: SeatSupply.of(world, ctx, SEAT, owned, DEFAULT_BUILD_ORDER),
    profile: AI_PROFILES.hard,
    breadChainOpen,
  };
  const type = contentIndex(content).buildings.get(world.get(building, Building).buildingType);
  const plan = type === undefined ? null : buildingStaffing(world, ctx, staffing, building, type, held);
  if (plan === null) throw new Error('setup: a staffed building');
  return plan;
}

const alone = { operators: 1, carriers: 0 };
const crewOf = (operators: number): HeldStaff => ({ operators, carriers: 0 });

describe('workforce module - the farm and mill crews', () => {
  it('plans one farmer more per unit of grain lacking to comfort, the second at the target tier and the rest from surplus', () => {
    const content = grainContent();
    const seat = seatOn(content, [FARM_TYPE], BUILDER_CAP + SPARE_MEN);
    const farm = entityOfBuilding(seat.sim, FARM_TYPE);
    const { short, comfort } = linesOf(content, WHEAT);
    const tiers = (wheat: number) => {
      seat.stock([WHEAT], wheat);
      return operatorTiers(seat, content, farm, alone);
    };
    // Down to the comfort line a lone farmer keeps the grain up.
    expect(tiers(comfort)).toEqual({ min: 1, target: 1, surplus: 1 });
    // Under it, one more per unit lacking: the second at the target tier, the rest out of surplus.
    expect(tiers(comfort - 1)).toEqual({ min: 1, target: 2, surplus: 2 });
    expect(tiers(short - 1)).toEqual({ min: 1, target: 2, surplus: 3 });
    expect(tiers(0)).toEqual({ min: 1, target: 2, surplus: 4 });
  });

  it('never rests the farm: at the grain glut its crew shrinks to the first farmer', () => {
    const content = grainContent();
    const seat = seatOn(content, [FARM_TYPE], BUILDER_CAP + SPARE_MEN);
    const farm = entityOfBuilding(seat.sim, FARM_TYPE);
    const { glut } = linesOf(content, WHEAT);
    const released = () => seat.decide().filter((c) => c.kind === 'setJob' && c.jobType === BUILDER);

    seat.stock([WHEAT], 0);
    seat.apply(seat.decide());
    const farmers = seat.crew(farm, FARMER).sort((a, b) => a - b);
    expect(farmers).toHaveLength(4);

    seat.stock([WHEAT], glut);
    expect(released()).toEqual(
      farmers.slice(1).map((entity) => ({ kind: 'setJob', entity, jobType: BUILDER })),
    );
    seat.apply(released());
    // The first farmer tends the sown fields however much grain lies in store, and an empty farm takes
    // one back at once.
    expect(released()).toEqual([]);
    expect(seat.crew(farm, FARMER)).toEqual(farmers.slice(0, 1));
    expect(operatorTiers(seat, content, farm, crewOf(0))).toEqual({ min: 1, target: 1, surplus: 1 });
  });
});

const DRUID_HUT = 72;
const DRUID = 30;

describe("workforce module - the druid hut's gatherer slots", () => {
  it('posts no gatherer to a workshop, only to flags in the field', () => {
    const base = aiContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        jobs: [...base.jobs, { typeId: DRUID, id: 'druid' }],
        buildings: [
          ...base.buildings,
          {
            typeId: DRUID_HUT,
            id: 'work_druid_01',
            kind: 'workplace',
            workers: [
              { jobType: DRUID, count: 2 },
              { jobType: CARRIER, count: 1 },
              { jobType: COLLECTOR, count: 2 },
            ],
            construction: [{ goodType: WOOD, amount: 1 }],
          },
        ],
      }),
    );
    const seat = seatOn(content, [DRUID_HUT], BUILDER_CAP + SPARE_MEN);
    const hut = entityOfBuilding(seat.sim, DRUID_HUT);
    const gatherers = seat
      .decide()
      .filter((c) => c.kind === 'assignWorker' && c.building === hut && c.jobPriority[0] === COLLECTOR);
    expect(gatherers).toHaveLength(0);
  });
});

describe('workforce module - a workshop ahead of its trade', () => {
  /** The miller's general track, on which the baker is earned. */
  const MILLER_TRACK = 90;

  /** The AI content with the baker earned from the miller's work, a trade nobody of the seat holds. */
  function bakerGatedContent(): ContentSet {
    const base = aiContent();
    return parseContentSet(
      withLooks({
        ...base,
        jobExperience: [
          ...base.jobExperience,
          {
            typeId: MILLER_TRACK,
            id: 'miller_general',
            jobType: MILLER,
            goodTypes: [],
            experienceFactor: 100,
          },
        ],
        tribes: base.tribes.map((t) =>
          t.typeId !== VIKING
            ? t
            : {
                ...t,
                jobEnables: [...t.jobEnables, { jobType: MILLER, kind: 'job' as const, targetId: BAKER }],
                jobRequirements: [
                  ...t.jobRequirements,
                  {
                    requirement: 'need' as const,
                    target: 'job' as const,
                    targetId: BAKER,
                    amount: 10,
                    experienceTypes: [MILLER_TRACK],
                  },
                ],
              },
        ),
      }),
    );
  }

  it('posts no carrier at a bakery until its baker is in, then both in one decision', () => {
    const content = bakerGatedContent();
    const seat = seatOn(content, [BAKERY_TYPE], BUILDER_CAP + SPARE_MEN);
    const bakery = entityOfBuilding(seat.sim, BAKERY_TYPE);
    const carriersOf = (held: HeldStaff) => {
      const plan = planOf(seat, content, bakery, held);
      return { min: plan.carrierMin, target: plan.carrierTarget };
    };
    const hires = () =>
      seat.decide().flatMap((c) => (c.kind === 'assignWorker' && c.building === bakery ? c.jobPriority : []));
    expect(carriersOf(crewOf(0))).toEqual({ min: 0, target: 0 });
    expect(carriersOf(alone)).toEqual({ min: 1, target: 1 });
    // Nobody qualifies for the baker, so the bakery stays empty.
    expect(hires()).toEqual([]);
    // Once a man qualifies the baker takes the post, and his carrier follows him in the same decision.
    setProfessionProgression(seat.sim.world, false);
    expect(hires()).toEqual([BAKER, CARRIER]);
  });
});
