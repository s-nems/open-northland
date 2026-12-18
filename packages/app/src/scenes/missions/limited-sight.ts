import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  cellAnchorNode,
  FOG_STATE,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * A map rule's sight limit under classic fog of war. Your two soldiers see a neutral watchman to the
 * east; after {@link LIMIT_AT_SECONDS} a rule limits your sight to {@link SIGHT_LIMIT} hexes, so only a
 * small patch around each soldier stays lit and the watchman fades into grey ground. After
 * {@link RESTORE_AT_SECONDS} a second rule gives the sight back and the watchman shows again.
 */

const MAP_W = 30;
const MAP_H = 12;
/** Neutral both ways, so nobody picks a fight. */
const WATCHMAN_PLAYER = 1;
const SOLDIERS_AT = [
  { x: 6, y: 6 },
  { x: 10, y: 6 },
] as const;
/** 4 cells east of the second soldier: inside his own eye, far outside the limit. */
const WATCHMAN_AT = { x: 14, y: 6 } as const;
/** In map points. */
const SIGHT_LIMIT = 2;
const LIMIT_AT_SECONDS = 5;
const RESTORE_AT_SECONDS = 20;
/** Past the limit with a rule pass and the fog refresh after it to spare, short of the restore. */
const RUN_TICKS = LIMIT_AT_SECONDS * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS;

function build(sim: Simulation): void {
  for (const at of SOLDIERS_AT) spawnSettlerDirect(sim, ARMED.shortSword, at.x, at.y, HUMAN_PLAYER);
  spawnSettlerDirect(sim, ARMED.shortSword, WATCHMAN_AT.x, WATCHMAN_AT.y, WATCHMAN_PLAYER);
  sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN_PLAYER, to: WATCHMAN_PLAYER, state: 'neutral' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: WATCHMAN_PLAYER, to: HUMAN_PLAYER, state: 'neutral' });
}

/** The human seat's raw fog state at visual cell (x, y). */
function humanFogAt(sim: Simulation, at: { readonly x: number; readonly y: number }): number | undefined {
  const node = cellAnchorNode(at.x, at.y);
  const cell = systems.cellOfNode(node.hx, node.hy);
  return sim.fog?.stateAt(HUMAN_PLAYER, cell.cx, cell.cy);
}

export const limitedSightScene: SceneDefinition = {
  id: 'limited-sight',
  seed: 59,
  terrain: grassTerrain(MAP_W, MAP_H),
  fog: 'classic-fow',
  build,
  missions: {
    missions: [
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: LIMIT_AT_SECONDS }],
        results: [{ opcode: 'LimitSight', player: HUMAN_PLAYER, range: SIGHT_LIMIT }],
      },
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: RESTORE_AT_SECONDS }],
        results: [{ opcode: 'LimitSight', player: HUMAN_PLAYER }],
      },
    ],
  },
  runTicks: RUN_TICKS,
  initialZoom: 1,
  checks: [
    {
      label: 'the watchman stands on explored ground once the limit took your sight off him',
      predicate: (sim) => humanFogAt(sim, WATCHMAN_AT) === FOG_STATE.EXPLORED,
    },
    {
      label: 'the ground under a soldier stays in sight',
      predicate: (sim) => SOLDIERS_AT.every((at) => humanFogAt(sim, at) === FOG_STATE.VISIBLE),
    },
  ],
};
