import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type EconomicArchetype, setStockAmount } from '../../../../src/components/index.js';
import { contentIndex } from '../../../../src/core/content-index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { gamePhase } from '../../../../src/systems/computer-player/game-phase.js';
import { DEFAULT_BUILD_ORDER, supplyLines } from '../../../../src/systems/computer-player/index.js';
import { buildingStaffing } from '../../../../src/systems/computer-player/workforce/staffing-plan.js';
import { SeatSupply } from '../../../../src/systems/computer-player/workforce/supply.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  aiSim,
  ctxOf,
  entityOfBuilding,
  HQ_TYPE,
  HQ_Y,
  JOINERY_TYPE,
  MILLER,
  placeHq,
  SEAT,
  seatEconomy,
  VIKING,
  WOOD,
} from '../support.js';

/** Free fixture slots for the lower pottery's goods. */
const BRICK = 26;
const TILE = 27;
/** The joinery's bill per material, so both goods carry supply lines. */
const MATERIAL_BILL_UNITS = 3;

/** The fixture joinery recast as the lower pottery, bricks and tiles from wood, with the tile gated behind
 *  a trade nobody of the seat holds while `tileUnearned`. */
function potteryContent(tileUnearned: boolean): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [
        ...base.goods,
        { typeId: BRICK, id: 'brick', weight: 1 },
        { typeId: TILE, id: 'tile', weight: 1 },
      ],
      buildings: base.buildings.map((b) =>
        b.typeId === JOINERY_TYPE
          ? {
              ...b,
              id: 'work_pottery_00',
              recipes: [BRICK, TILE].map((good) => ({
                inputs: [{ goodType: WOOD, amount: 1 }],
                outputs: [{ goodType: good, amount: 1 }],
                ticks: 180,
              })),
              construction: [
                { goodType: BRICK, amount: MATERIAL_BILL_UNITS },
                { goodType: TILE, amount: MATERIAL_BILL_UNITS },
              ],
            }
          : b,
      ),
      tribes: base.tribes.map((t) =>
        t.typeId !== VIKING || !tileUnearned
          ? t
          : {
              ...t,
              jobEnables: [...t.jobEnables, { jobType: MILLER, kind: 'good' as const, targetId: TILE }],
            },
      ),
    }),
  );
}

/** The lower pottery's operators, worked by one potter, with bricks and tiles in store at their glut. */
function potteryOperators(tileUnearned: boolean): number | undefined {
  const content = potteryContent(tileUnearned);
  const sim = aiSim(1, content);
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, JOINERY_TYPE, VIKING),
    x: 40,
    y: HQ_Y,
    owner: SEAT,
  });
  sim.step();
  const ctx = { ...ctxOf(sim), content };
  const lines = supplyLines(content, DEFAULT_BUILD_ORDER, gamePhase(ctx.tick));
  const hq = entityOfBuilding(sim, HQ_TYPE);
  for (const good of [BRICK, TILE]) {
    const glut = lines.get(good)?.glut;
    if (glut === undefined) throw new Error('setup: bricks and tiles take lines');
    setStockAmount(sim.world, hq, good, glut);
  }
  const owned = ownedBuildings(sim.world, SEAT);
  const supply = SeatSupply.of(sim.world, ctx, SEAT, owned, DEFAULT_BUILD_ORDER);
  const seat = { player: SEAT, owned, supply, profile: AI_PROFILES.hard };
  const type = contentIndex(content).buildings.get(JOINERY_TYPE);
  if (type === undefined) throw new Error('setup: no pottery type');
  const pottery = entityOfBuilding(sim, JOINERY_TYPE);
  return buildingStaffing(sim.world, ctx, seat, pottery, type, { operators: 1, carriers: 0 })?.operatorTarget;
}

/** A free fixture slot for the small ship. */
const SHIP_SMALL = 28;

/** The joinery's plan on a seat of `archetype`, the small ship gated behind a trade nobody holds. */
function joineryPlan(archetype: EconomicArchetype, shipUnearned: boolean, id = 'work_joinery_01') {
  const base = aiContent();
  const content = parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: SHIP_SMALL, id: 'ship_small', weight: 1 }],
      buildings: base.buildings.map((b) => (b.typeId === JOINERY_TYPE ? { ...b, id } : b)),
      tribes: base.tribes.map((t) =>
        t.typeId !== VIKING || !shipUnearned
          ? t
          : {
              ...t,
              jobEnables: [...t.jobEnables, { jobType: MILLER, kind: 'good' as const, targetId: SHIP_SMALL }],
            },
      ),
    }),
  );
  const sim = aiSim(1, content);
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, JOINERY_TYPE, VIKING),
    x: 40,
    y: HQ_Y,
    owner: SEAT,
  });
  seatEconomy(sim, archetype);
  sim.step();
  const ctx = { ...ctxOf(sim), content };
  const owned = ownedBuildings(sim.world, SEAT);
  const supply = SeatSupply.of(sim.world, ctx, SEAT, owned, DEFAULT_BUILD_ORDER);
  const seat = { player: SEAT, owned, supply, profile: AI_PROFILES.hard };
  const type = contentIndex(content).buildings.get(JOINERY_TYPE);
  if (type === undefined) throw new Error('setup: no joinery type');
  const joinery = entityOfBuilding(sim, JOINERY_TYPE);
  return buildingStaffing(sim.world, ctx, seat, joinery, type, { operators: 1, carriers: 0 });
}

describe('buildingStaffing', () => {
  it('runs one fed joiner on an island seat until he earns the small ship, and no other seat', () => {
    expect(joineryPlan('islands', true)).toMatchObject({ operatorTarget: 1, carrierMin: 1 });
    expect(joineryPlan('islands', false)?.operatorTarget).toBeGreaterThan(1);
    expect(joineryPlan('standard', true)?.operatorTarget).toBeGreaterThan(1);
  });

  it('runs the whole ship crew and a porter as minimum posts on an island seat alone', () => {
    const SHIP_JOINERY = 'work_joinery_03';
    const island = joineryPlan('islands', false, SHIP_JOINERY);
    const standard = joineryPlan('standard', false, SHIP_JOINERY);
    expect(island?.carrierMin).toBeGreaterThan(standard?.carrierMin ?? 0);
    expect(island?.operatorMin).toBeGreaterThan(standard?.operatorMin ?? 0);
  });

  it('keeps the potter at work with his goods at glut until the tile is discovered, and rests him after', () => {
    expect(potteryOperators(true)).toBe(1);
    expect(potteryOperators(false)).toBe(0);
  });
});
