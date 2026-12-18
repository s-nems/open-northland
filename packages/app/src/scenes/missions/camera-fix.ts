import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  cameraFixAt,
  cellAnchorNode,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * Map rules that fix the camera. After {@link CAMP_HOLD_AT_SECONDS} a rule holds your view on a rival
 * camp in the east for {@link CAMP_HOLD_SECONDS}; then a rule holds it on your soldier in the west until
 * a third rule frees it at {@link FREE_AT_SECONDS}. While held, no pan, zoom or minimap click moves it.
 */

const MAP_W = 60;
const MAP_H = 14;
const RIVAL_PLAYER = 1;
const HUMAN_AT = { x: 6, y: 7 } as const;
const CAMP_AT = { x: 50, y: 7 } as const;
const CAMP_GUARDS = [
  { x: 49, y: 6 },
  { x: 51, y: 8 },
] as const;
const CAMP_HOLD_AT_SECONDS = 3;
const CAMP_HOLD_SECONDS = 8;
const HOME_HOLD_AT_SECONDS = 18;
const FREE_AT_SECONDS = 26;
/** A hold with no seconds lasts until a line frees it. */
const UNTIL_FREED = 0;
/** Past the freeing rule, with a rule pass to spare. */
const RUN_TICKS = FREE_AT_SECONDS * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS;

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, ARMED.shortSword, HUMAN_AT.x, HUMAN_AT.y, HUMAN_PLAYER);
  for (const at of [CAMP_AT, ...CAMP_GUARDS])
    spawnSettlerDirect(sim, ARMED.shortSword, at.x, at.y, RIVAL_PLAYER);
}

const afterSeconds = (seconds: number) => ({
  successfullIf: SUCCESSFUL_IF.all,
  active: true,
  visible: false,
  goals: [{ opcode: 'TimeGone', seconds } as const],
});

export const cameraFixScene: SceneDefinition = {
  id: 'camera-fix',
  seed: 59,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions: {
    missions: [
      {
        ...afterSeconds(CAMP_HOLD_AT_SECONDS),
        results: [
          {
            opcode: 'FixCameraPosition',
            player: HUMAN_PLAYER,
            point: cellAnchorNode(CAMP_AT.x, CAMP_AT.y),
            seconds: CAMP_HOLD_SECONDS,
          },
        ],
      },
      {
        ...afterSeconds(HOME_HOLD_AT_SECONDS),
        results: [
          {
            opcode: 'FixCameraPosition',
            player: HUMAN_PLAYER,
            point: cellAnchorNode(HUMAN_AT.x, HUMAN_AT.y),
            seconds: UNTIL_FREED,
          },
        ],
      },
      {
        ...afterSeconds(FREE_AT_SECONDS),
        results: [{ opcode: 'UnfixCameraPosition', player: HUMAN_PLAYER }],
      },
    ],
  },
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  checks: [
    {
      label: 'the last rule freed your view',
      predicate: (sim) => {
        const holds = sim.missionPresentation().cameraHolds;
        return holds.length === 0 && cameraFixAt(holds, HUMAN_PLAYER, sim.tick) === null;
      },
    },
  ],
};
