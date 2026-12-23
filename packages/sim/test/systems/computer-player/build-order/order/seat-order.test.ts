import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  ComputerStrategy,
  ECONOMIC_SIDES,
  type EconomicSide,
  type EconomicStrategyState,
  type MilitaryStrategyState,
} from '../../../../../src/components/index.js';
import type { Simulation } from '../../../../../src/index.js';
import {
  type BuildOrder,
  type BuildOrderEntry,
  buildOrderModule,
  DEFAULT_BUILD_ORDER,
  defenceFirst,
  EARLY_SECOND_TAILOR,
  linesByPriority,
  orderSteps,
  SECOND_TOP_POTTERY,
  shapeBuildOrder,
} from '../../../../../src/systems/computer-player/index.js';
import { TOWER_LEAD_TICKS } from '../../../../../src/systems/computer-player/military/deadline.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { placing, typedPlacement } from '../../../../fixtures/buildings.js';
import {
  aiSim,
  BAKERY_TYPE,
  BARRACKS_TYPE,
  completeSites,
  ctxOf,
  HOME_TYPE,
  HQ_X,
  HQ_Y,
  makeAiSeat,
  placeHq,
  SEAT,
  VIKING,
} from '../../support.js';

const BUILDING_UP: MilitaryStrategyState = {
  posture: 'prepare',
  evidence: ['noTarget', 'buildingUp'],
  ownPoints: 0,
  targetOwner: null,
  targetPoints: null,
  strongestPoints: null,
  threatInTicks: null,
  plan: 'balanced',
  decidedAt: 0,
  challenger: null,
};

const FORECAST: MilitaryStrategyState = {
  ...BUILDING_UP,
  evidence: ['forecastThreat', 'noTarget'],
  threatInTicks: 0,
};

const AI_CONTENT = aiContent();

/** A seat whose strategy step has run once, its record then overwritten with `economy` and `military`. */
function seatWith(
  economy: Partial<EconomicStrategyState>,
  military: Partial<MilitaryStrategyState> = {},
): Simulation {
  const sim = aiSim();
  placeHq(sim);
  makeAiSeat(sim, SEAT, { houseBuild: false });
  sim.step();
  const carrier = aiControlEntity(sim.world, SEAT);
  if (carrier === null || !sim.world.has(carrier, ComputerStrategy)) throw new Error('setup: no strategy');
  const held = sim.world.mut(carrier, ComputerStrategy);
  held.economy = { ...held.economy, ...economy };
  held.military = { ...BUILDING_UP, ...military };
  return sim;
}

function firstCommand(sim: Simulation, order: BuildOrder) {
  return [...buildOrderModule(order).run(sim.world, ctxOf(sim), SEAT)][0];
}

describe('the seat strategy shapes the build order', () => {
  it("keeps a custom order's priority on an archetype with the default one", () => {
    const steps = [{ kind: 'place', building: 'home_level_00', count: 1 }] as const;
    const order: BuildOrder = {
      lines: [
        { id: 'opening', steps },
        { id: 'bread', steps },
      ],
      priority: ['bread', 'opening'],
    };
    for (const archetype of ['standard', 'rich'] as const) {
      const shape = { archetype, sides: [], phase: 'opening', defenceFirst: false } as const;
      expect(shapeBuildOrder(order, shape).priority).toEqual(order.priority);
    }
  });

  it('raises the army line over a later economy step while a scripted attack is forecast', () => {
    expect(defenceFirst(BUILDING_UP, true)).toBe(false);
    expect(defenceFirst(FORECAST, false)).toBe(true);
    const shape = { archetype: 'standard', sides: ECONOMIC_SIDES, phase: 'opening' } as const;
    const rank = (order: BuildOrder, id: string) =>
      linesByPriority(order).findIndex((line) => line.id === id);
    const calm = shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, defenceFirst: false });
    const braced = shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, defenceFirst: true });
    expect(rank(calm, 'military')).toBeGreaterThan(rank(calm, 'bread'));
    expect(rank(braced, 'military')).toBeLessThan(rank(braced, 'bread'));
    expect(rank(braced, 'weapons')).toBeLessThan(rank(braced, 'bread'));

    // With one free site the executor gives it to the barracks only while the attack is forecast.
    const order: BuildOrder = {
      lines: [
        {
          id: 'bread',
          steps: [{ kind: 'place', building: 'home_level_00', count: 1, belowTier: 'home_level_01' }],
        },
        { id: 'military', steps: [{ kind: 'place', building: 'barracks', count: 1 }] },
      ],
      priority: DEFAULT_BUILD_ORDER.priority,
    };
    expect(
      typedPlacement(AI_CONTENT, firstCommand(seatWith({ archetype: 'standard' }), order)),
    ).toMatchObject({
      buildingType: HOME_TYPE,
    });
    expect(
      typedPlacement(AI_CONTENT, firstCommand(seatWith({ archetype: 'standard' }, FORECAST), order)),
    ).toMatchObject({
      buildingType: BARRACKS_TYPE,
    });
  });

  it('drops the smithies and the iron gatherer from a seat arming without iron', () => {
    const shape = { archetype: 'standard', phase: 'opening', defenceFirst: false } as const;
    const ironFree = (order: BuildOrder) =>
      orderSteps(order).every(
        (entry) =>
          !(entry.kind === 'collector' && entry.good === 'iron') &&
          !((entry.kind === 'place' || entry.kind === 'upgrade') && entry.building.startsWith('work_smithy')),
      );
    expect(ironFree(shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, sides: ['ironArms'] }))).toBe(false);
    const natural = shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, sides: ['naturalArms'] });
    expect(ironFree(natural)).toBe(true);
    expect(orderSteps(natural).some((e) => e.kind === 'place' && e.building === 'work_armory_00')).toBe(true);
    // The tunics come before the joinery and the armory's weapons, from both tailors at once, which only the
    // iron-poor seat raises; an iron-rich seat raises its joinery ahead of its tailor.
    const ids = linesByPriority(natural).map((line) => line.id);
    expect(ids.indexOf('clothing')).toBeLessThan(ids.indexOf('tools'));
    expect(ids.indexOf('clothing')).toBeLessThan(ids.indexOf('weapons'));
    expect(orderSteps(natural)).toContain(EARLY_SECOND_TAILOR);
    const ironRich = shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, sides: ['ironArms'] });
    expect(orderSteps(ironRich)).not.toContain(EARLY_SECOND_TAILOR);
    const richIds = linesByPriority(ironRich).map((line) => line.id);
    expect(richIds.indexOf('tools')).toBeLessThan(richIds.indexOf('clothing'));
  });

  it('raises the druids where mushrooms lie and the mints where gold lies, each without the other', () => {
    const shape = { archetype: 'standard', phase: 'opening', defenceFirst: false } as const;
    const raises = (sides: readonly EconomicSide[], building: string): boolean =>
      orderSteps(shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, sides })).some(
        (e) => (e.kind === 'place' || e.kind === 'upgrade') && e.building === building,
      );
    expect(raises(['ironArms', 'healingLine'], 'work_druid_01')).toBe(true);
    expect(raises(['ironArms', 'healingLine'], 'work_coin_mint')).toBe(false);
    expect(raises(['ironArms', 'goldLine'], 'work_druid_01')).toBe(false);
    expect(raises(['ironArms', 'goldLine'], 'work_coin_mint')).toBe(true);
    // Without the druids no second top pottery follows them.
    const steps = (sides: readonly EconomicSide[]) =>
      orderSteps(shapeBuildOrder(DEFAULT_BUILD_ORDER, { ...shape, sides }));
    expect(steps(['ironArms', 'healingLine'])).toContain(SECOND_TOP_POTTERY);
    expect(steps(['ironArms', 'goldLine'])).not.toContain(SECOND_TOP_POTTERY);
  });

  it('holds a step until the building it waits on stands, and passes a hold it can never meet', () => {
    // The bakery's own step waits for the military deadline, so only the held home could act at first.
    const bakeryLater: BuildOrderEntry = {
      kind: 'place',
      building: 'work_bakery_00',
      count: 1,
      holdUntil: { kind: 'deadline', leadTicks: TOWER_LEAD_TICKS },
    };
    const waits = (building: string): BuildOrder => ({
      lines: [
        {
          id: 'opening',
          steps: [
            {
              kind: 'place',
              building: 'home_level_00',
              count: 1,
              belowTier: 'home_level_01',
              holdUntil: { kind: 'built', building },
            },
          ],
        },
        { id: 'bread', steps: [bakeryLater] },
      ],
      priority: ['opening', 'bread'],
    });
    const sim = seatWith({ archetype: 'standard' });
    expect(firstCommand(sim, waits('work_bakery_00'))).toBeUndefined();
    // A rising site does not count.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TYPE, VIKING),
      x: HQ_X + 8,
      y: HQ_Y,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    expect(firstCommand(sim, waits('work_bakery_00'))).toBeUndefined();
    completeSites(sim);
    expect(typedPlacement(sim.content, firstCommand(sim, waits('work_bakery_00')))).toMatchObject({
      buildingType: HOME_TYPE,
    });
    expect(typedPlacement(AI_CONTENT, firstCommand(seatWith({}), waits('no_such_building')))).toMatchObject({
      buildingType: HOME_TYPE,
    });
  });
});
