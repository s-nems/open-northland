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
 * A map rule's timed reveal under classic fog of war. Your soldier stands in the west; after
 * {@link REVEAL_AT_SECONDS} the rule shows you a rival camp in the far east for
 * {@link SHOWN_SECONDS}, its soldiers in sight, and then the camp falls back to grey ground with no
 * units on it.
 */

const MAP_W = 50;
const MAP_H = 12;
const RIVAL_PLAYER = 1;
const HUMAN_AT = { x: 6, y: 6 } as const;
/** Far beyond your soldier's eye. */
const CAMP_AT = { x: 38, y: 6 } as const;
const CAMP_GUARDS = [
  { x: 37, y: 5 },
  { x: 39, y: 7 },
] as const;
/** In map points around the camp. */
const REVEAL_RANGE = 10;
const REVEAL_AT_SECONDS = 5;
const SHOWN_SECONDS = 10;
/** Past the reveal's end, with a rule pass and the fog refresh after it to spare. */
const RUN_TICKS =
  (REVEAL_AT_SECONDS + SHOWN_SECONDS) * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS;

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, ARMED.shortSword, HUMAN_AT.x, HUMAN_AT.y, HUMAN_PLAYER);
  for (const at of [CAMP_AT, ...CAMP_GUARDS])
    spawnSettlerDirect(sim, ARMED.shortSword, at.x, at.y, RIVAL_PLAYER);
}

/** The human seat's raw fog state at visual cell (x, y). */
function humanFogAt(sim: Simulation, at: { readonly x: number; readonly y: number }): number | undefined {
  const node = cellAnchorNode(at.x, at.y);
  const cell = systems.cellOfNode(node.hx, node.hy);
  return sim.fog?.stateAt(HUMAN_PLAYER, cell.cx, cell.cy);
}

export const timedRevealScene: SceneDefinition = {
  id: 'timed-reveal',
  seed: 53,
  terrain: grassTerrain(MAP_W, MAP_H),
  fog: 'classic-fow',
  build,
  missions: {
    missions: [
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: REVEAL_AT_SECONDS }],
        results: [
          {
            opcode: 'ExploreAreaFor',
            player: HUMAN_PLAYER,
            point: cellAnchorNode(CAMP_AT.x, CAMP_AT.y),
            range: REVEAL_RANGE,
            seconds: SHOWN_SECONDS,
          },
        ],
      },
    ],
  },
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  checks: [
    {
      label: 'the camp the rule showed is explored ground once its seconds ran out, no longer in sight',
      predicate: (sim) => humanFogAt(sim, CAMP_AT) === FOG_STATE.EXPLORED,
    },
  ],
};
