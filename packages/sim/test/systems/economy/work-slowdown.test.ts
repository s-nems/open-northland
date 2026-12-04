import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Crop,
  Equipment,
  type EquipmentSlot,
  MISC_EQUIP_SLOTS,
  MineDeposit,
  Position,
  Regrowth,
  Resource,
  SettlerProgress,
  STANDARD_RULE_FACTOR,
  Stockpile,
  setCustomRules,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, Simulation } from '../../../src/index.js';
import {
  anchorOnlyFootprint,
  atomicSystem,
  fieldGrowthSystem,
  productionSystem,
  scheduleTreeRegrowth,
  stampResourceFootprintData,
} from '../../../src/systems/index.js';
import { LANDSCAPE_GROWTH_PERIOD_TICKS } from '../../../src/systems/landscape/growth-clock.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf, fixtureTick, nextTickCtxOf } from '../../fixtures/context.js';
import { settlerAt } from '../../fixtures/settler.js';
import { grassCellMap, grassNodeMap } from '../../fixtures/terrain.js';
import { treeAt, treeContent } from '../../fixtures/trees.js';
import { farmAt, fieldAtNode, grassMap } from './farming/support.js';
import { CYCLE_TICKS, PLANK, sawmill, WOOD } from './production/system/support.js';

// The work slowdown match rule at a factor off the standard: the same work, played that many times over.

const SLOWDOWN = 3;
const MINER = 5;
const STONE = 4;
const CHIP_ATOMIC = 25;
const TOOL_IRON = 12;
const DEPOSIT_SIZE = 3;
/** Far more strokes than any unit takes, so a stuck loop fails rather than hangs. */
const STROKE_LIMIT = 200;
/** A map whose growth sections each hold a node, with a field in the first section. */
const SECTIONED_CELLS = 20;
const FIRST_SECTION_NODE = 1;
const MAP_NODES = 40;
const FELLED = { hx: 20, hy: 20 } as const;

function simAt(
  factor: number,
  options: Partial<Omit<ConstructorParameters<typeof Simulation>[0], 'seed'>> = {},
) {
  const sim = new Simulation({ seed: 7, content: testContent(), ...options });
  setCustomRules(sim.world, { workSlowdownFactor: factor });
  return sim;
}

/** The tick a sawmill holding one batch's wood deposits the plank, and what its carpenter learned. */
function firstPlank(factor: number): { tick: number; experience: unknown } {
  const sim = simAt(factor);
  const { mill, worker } = sawmill(sim, [
    [WOOD, 1],
    [PLANK, 0],
  ]);
  if (worker === null) throw new Error('the sawmill is staffed');
  while ((sim.world.get(mill, Stockpile).amounts.get(PLANK) ?? 0) === 0) {
    productionSystem(sim.world, nextTickCtxOf(sim));
  }
  return { tick: fixtureTick(sim), experience: [...sim.world.get(worker, SettlerProgress).experience] };
}

/** Chip a fresh stone deposit until its first unit drops: the strokes it took, the wear on the miner's
 *  iron tool and what the miner learned. */
function firstStone(factor: number): { strokes: number; wear: unknown; experience: unknown } {
  const sim = simAt(factor, { map: grassCellMap(4, 1) });
  const miner = settlerAt(sim, { jobType: MINER, position: { x: fx.fromInt(1), y: fx.fromInt(0) } });
  sim.world.add(miner, Equipment, {
    boots: null,
    tool: { goodType: TOOL_IRON, degreeOfUse: fx.fromInt(0) },
    weapon: null,
    armor: null,
    misc: new Array<EquipmentSlot | null>(MISC_EQUIP_SLOTS).fill(null),
  });
  const deposit = sim.world.create();
  sim.world.add(deposit, Position, { x: fx.fromInt(2), y: fx.fromInt(0) });
  sim.world.add(deposit, Resource, { goodType: STONE, remaining: DEPOSIT_SIZE, harvestAtomic: CHIP_ATOMIC });
  stampResourceFootprintData(sim.world, deposit, anchorOnlyFootprint());
  const levels = sim.content.goods.find((g) => g.id === 'stone')?.gathering?.depositLevels ?? 0;
  sim.world.add(deposit, MineDeposit, { initial: DEPOSIT_SIZE, levels, strikes: 0 });
  const clip = sim.content.atomicAnimations.find((a) => a.name === 'viking_mine')?.length ?? 0;
  let strokes = 0;
  while (sim.world.get(deposit, Resource).remaining === DEPOSIT_SIZE && strokes < STROKE_LIMIT) {
    addCurrentAtomic(sim.world, miner, {
      atomicId: CHIP_ATOMIC,
      duration: clip,
      effect: { kind: 'harvest', resource: deposit, goodType: STONE },
      targetEntity: deposit,
      targetTile: null,
    });
    for (let t = 0; t < clip; t++) atomicSystem(sim.world, nextTickCtxOf(sim));
    strokes++;
  }
  return {
    strokes,
    wear: sim.world.get(miner, Equipment).tool?.degreeOfUse,
    experience: [...sim.world.get(miner, SettlerProgress).experience],
  };
}

/** The stage of a fresh field in the first growth section once the trigger has run at `ticks`. */
function fieldStageAfter(factor: number, ticks: readonly number[]): number {
  const sim = simAt(factor, { map: grassMap(SECTIONED_CELLS, SECTIONED_CELLS) });
  const farm = farmAt(sim, SECTIONED_CELLS / 2, SECTIONED_CELLS / 2);
  const field = fieldAtNode(sim, farm, FIRST_SECTION_NODE, FIRST_SECTION_NODE);
  for (const tick of ticks) fieldGrowthSystem(sim.world, { ...ctxOf(sim), tick });
  return sim.world.get(field, Crop).stage;
}

/** The delay a felled tree's regrowth is scheduled out at. */
function treeRegrowthDelay(factor: number): number {
  const sim = new Simulation({ seed: 7, content: treeContent(), map: grassNodeMap(MAP_NODES, MAP_NODES) });
  setCustomRules(sim.world, { workSlowdownFactor: factor });
  const tree: Entity = treeAt(sim, FELLED.hx, FELLED.hy, 3);
  scheduleTreeRegrowth(sim.world, ctxOf(sim), tree);
  const [due] = [...sim.world.query(Regrowth)].map((e) => sim.world.get(e, Regrowth).dueAtTick);
  return (due ?? 0) - sim.tick;
}

describe('work slowdown', () => {
  it('plays a workshop batch its factor of times before the product lands, teaching what one batch does', () => {
    const standard = firstPlank(STANDARD_RULE_FACTOR);
    const slowed = firstPlank(SLOWDOWN);
    // The batch starts on the first tick and its clock on the next, so its plays land back to back.
    expect(standard.tick).toBe(CYCLE_TICKS + 1);
    expect(slowed.tick).toBe(SLOWDOWN * CYCLE_TICKS + 1);
    expect(slowed.experience).toEqual(standard.experience);
  });

  it('takes its factor of strokes on a gathered unit, wearing the tool and teaching as one unit does', () => {
    const standard = firstStone(STANDARD_RULE_FACTOR);
    const slowed = firstStone(SLOWDOWN);
    expect(standard.strokes).toBeGreaterThan(0);
    expect(slowed.strokes).toBe(SLOWDOWN * standard.strokes);
    expect(slowed.wear).toBe(standard.wear);
    expect(slowed.experience).toEqual(standard.experience);
  });

  it('runs the landscape growth trigger its factor of times less often', () => {
    const period = LANDSCAPE_GROWTH_PERIOD_TICKS;
    const fresh = fieldStageAfter(STANDARD_RULE_FACTOR, []);
    expect(fieldStageAfter(STANDARD_RULE_FACTOR, [period])).toBe(fresh + 1);
    expect(fieldStageAfter(SLOWDOWN, [period, 2 * period])).toBe(fresh);
    expect(fieldStageAfter(SLOWDOWN, [SLOWDOWN * period])).toBe(fresh + 1);
  });

  it('schedules a regrowth its factor of times further out', () => {
    expect(treeRegrowthDelay(SLOWDOWN)).toBe(SLOWDOWN * treeRegrowthDelay(STANDARD_RULE_FACTOR));
  });
});
