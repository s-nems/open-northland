import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { BUILDING_HEADQUARTERS, BUILDING_HOME_00 } from '@open-northland/content/catalog/ids/index';
import { FULL_DARKNESS_PCT } from '@open-northland/data';
import { type Simulation, SUCCESSFUL_IF, systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { placeBuiltSandboxBuilding } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * A map rule's darkness over a small village. On its first pass the script tints a patch of ground
 * warm and darkens the whole world to a full night, whose lamps light the houses; after
 * {@link LIFT_SECONDS} a second rule lifts it. The patch keeps its tint under the night and after it.
 */

const MAP_W = 24;
const MAP_H = 14;
const HEADQUARTERS_AT = { x: 8, y: 6 } as const;
const HOME_AT = { x: 14, y: 7 } as const;
/** The warm patch, in half-cell nodes, and its colour. */
const PATCH = { hx: 22, hy: 20 } as const;
const PATCH_RANGE = 4;
const WARM_TINT = 0xc08040;
/** How long the night stands before the second rule lifts it. */
const LIFT_SECONDS = 15;
/** Past the lift's pass, with one more pass to spare. */
const RUN_TICKS = LIFT_SECONDS * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS;

function build(sim: Simulation): void {
  placeBuiltSandboxBuilding(sim, BUILDING_HEADQUARTERS, HEADQUARTERS_AT.x, HEADQUARTERS_AT.y);
  placeBuiltSandboxBuilding(sim, BUILDING_HOME_00, HOME_AT.x, HOME_AT.y);
}

export const darknessScene: SceneDefinition = {
  id: 'darkness',
  seed: 47,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions: {
    missions: [
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [],
        results: [
          { opcode: 'SetVertexColor', point: PATCH, range: PATCH_RANGE, amount: WARM_TINT },
          { opcode: 'SetDarkness', darknessPct: FULL_DARKNESS_PCT },
        ],
      },
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: LIFT_SECONDS }],
        results: [{ opcode: 'SetDarkness', darknessPct: 0 }],
      },
    ],
  },
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'the second rule lifted the night the first one let fall',
      predicate: (sim) => sim.missionPresentation().darknessPct === 0,
    },
  ],
};
