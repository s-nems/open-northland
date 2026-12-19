import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building } from '../../../../src/components/index.js';
import type { Simulation } from '../../../../src/index.js';
import type { MissionGoalOp } from '../../../../src/systems/missions/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { goalSim, HUT, HUT_LARGE, holds, houseContent, LOAD_PASS, POINT, VIKING } from '../support.js';

const SEAT = 2;
const OTHER_SEAT = 3;
/** The fixture hut stands in for a tower: a type that can raise defence mode, whose site stays one
 *  until its bill is hauled in. */
const TOWER = HUT;
const NEAR = { hx: POINT.hx + 6, hy: POINT.hy };

function defenceContent(): ContentSet {
  const base = houseContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) => (b.typeId === TOWER ? { ...b, canEnableDefenceMode: true } : b)),
    }),
  );
}

const defenceless: MissionGoalOp = { opcode: 'DefenceDied', player: SEAT };

function withBuildings(
  buildings: readonly { type: number; owner?: number; site?: boolean; at?: typeof POINT }[],
): Simulation {
  const sim = goalSim(defenceless, defenceContent());
  for (const { type, owner = SEAT, site = false, at = POINT } of buildings) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, type, VIKING),
      x: at.hx,
      y: at.hy,
      owner,
      force: true,
      underConstruction: site,
    });
  }
  sim.run(LOAD_PASS);
  expect(sim.world.canonicalQuery(Building)).toHaveLength(buildings.length);
  return sim;
}

describe('DefenceDied', () => {
  it('holds for a seat with no building, or with none that can raise defence mode', () => {
    expect(holds(withBuildings([]))).toBe(true);
    expect(holds(withBuildings([{ type: HUT_LARGE }]))).toBe(true);
  });

  it('fails while the seat owns a standing defensive building', () => {
    expect(holds(withBuildings([{ type: HUT_LARGE }, { type: TOWER, at: NEAR }]))).toBe(false);
  });

  it('counts neither a defensive foundation still rising nor another seat’s tower', () => {
    expect(holds(withBuildings([{ type: TOWER, site: true }]))).toBe(true);
    expect(holds(withBuildings([{ type: TOWER, owner: OTHER_SEAT }]))).toBe(true);
  });
});
