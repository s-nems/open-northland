import { describe, expect, it } from 'vitest';
import { Building, FOG_MODE } from '../../../../src/components/index.js';
import type { Simulation } from '../../../../src/index.js';
import type { HalfCellNode } from '../../../../src/nav/halfcell.js';
import type { MissionGoalOp } from '../../../../src/systems/missions/index.js';
import { placing } from '../../../fixtures/buildings.js';
import {
  goalMission,
  HEADQUARTERS,
  holds,
  loadPassAfter,
  POINT,
  scriptedSim,
  spawn,
  VIKING,
} from '../support.js';

const VIEWER = 0;
const OWNER = 1;
/** Within a civilian's eye from `POINT`, and beyond it. */
const NEAR_EAST = { hx: POINT.hx + 4, hy: POINT.hy };
const FAR_EAST = { hx: POINT.hx + 24, hy: POINT.hy };
/** Far enough west of `FAR_EAST` that a headquarters' own eye there does not reach it. */
const WEST_EDGE = { hx: 2, hy: POINT.hy };
/** The tick the fixture's spawns land and the fog mode takes effect; the script is enabled after it. */
const FOG_SETTLED = 1;

const seen: MissionGoalOp = { opcode: 'PlayerHouseSeen', player: VIEWER, otherPlayer: OWNER };

function houseAt(sim: Simulation, owner: number, at: HalfCellNode): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HEADQUARTERS, VIKING),
    x: at.hx,
    y: at.hy,
    owner,
    force: true,
  });
}

/** The goal judged on the load pass, under fog of war or with fog off, the viewer's eye at `POINT`. */
function judged(fog: boolean, houses: readonly { owner: number; at: HalfCellNode }[]): boolean {
  const sim = scriptedSim([goalMission(seen)]);
  if (fog) sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
  spawn(sim, { player: VIEWER });
  for (const { owner, at } of houses) houseAt(sim, owner, at);
  loadPassAfter(sim, FOG_SETTLED);
  expect(sim.world.canonicalQuery(Building)).toHaveLength(houses.length);
  return holds(sim);
}

describe('PlayerHouseSeen', () => {
  it('holds under fog once a building of the owner stands on ground the viewer explored', () => {
    expect(judged(true, [{ owner: OWNER, at: NEAR_EAST }])).toBe(true);
    expect(judged(true, [{ owner: OWNER, at: FAR_EAST }])).toBe(false);
  });

  it("does not count the viewer's own building as the owner's", () => {
    expect(
      judged(true, [
        { owner: VIEWER, at: WEST_EDGE },
        { owner: OWNER, at: FAR_EAST },
      ]),
    ).toBe(false);
  });

  it('holds with fog off for any building of the owner, and not for an owner with none', () => {
    expect(judged(false, [{ owner: OWNER, at: FAR_EAST }])).toBe(true);
    expect(judged(false, [{ owner: VIEWER, at: NEAR_EAST }])).toBe(false);
  });
});
