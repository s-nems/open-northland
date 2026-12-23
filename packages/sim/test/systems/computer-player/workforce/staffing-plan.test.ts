import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { EconomicArchetype } from '../../../../src/components/index.js';
import { contentIndex } from '../../../../src/core/content-index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import { DEFAULT_BUILD_ORDER } from '../../../../src/systems/computer-player/index.js';
import { buildingStaffing } from '../../../../src/systems/computer-player/workforce/staffing-plan.js';
import { SeatSupply } from '../../../../src/systems/computer-player/workforce/supply.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  aiSim,
  ctxOf,
  entityOfBuilding,
  HQ_Y,
  JOINERY_TYPE,
  MILLER,
  placeHq,
  SEAT,
  seatEconomy,
  VIKING,
} from '../support.js';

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
});
