import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Upgrading } from '../../../../src/components/index.js';
import type { Simulation } from '../../../../src/index.js';
import type { MissionGoalOp } from '../../../../src/systems/missions/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  goalMission,
  HUT,
  HUT_LARGE,
  holds,
  houseContent,
  POINT,
  runLoadPass,
  scriptedSim,
  VIKING,
} from '../support.js';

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
  buildings: readonly {
    type: number;
    owner?: number;
    site?: boolean;
    upgrade?: boolean;
    at?: typeof POINT;
  }[],
): Simulation {
  const sim = scriptedSim([goalMission(defenceless)], defenceContent());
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
  sim.step();
  const placed = [...sim.world.canonicalQuery(Building)];
  expect(placed).toHaveLength(buildings.length);
  for (const [at, { type, upgrade = false }] of buildings.entries()) {
    const e = placed[at];
    if (upgrade && e !== undefined)
      sim.world.add(e, Upgrading, { target: type, savedStock: new Map(), seeded: new Map() });
  }
  runLoadPass(sim);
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

  it('still counts a defensive building while it is upgraded', () => {
    expect(holds(withBuildings([{ type: TOWER, site: true, upgrade: true }]))).toBe(false);
  });

  it('counts neither a defensive foundation still rising nor another seat’s tower', () => {
    expect(holds(withBuildings([{ type: TOWER, site: true }]))).toBe(true);
    expect(holds(withBuildings([{ type: TOWER, owner: OTHER_SEAT }]))).toBe(true);
  });
});
