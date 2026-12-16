import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { GROUND_LAND, NEUTRAL_TINT } from '@open-northland/data';
import { cellOfNode, type Simulation, SUCCESSFUL_IF, systems } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { armedSoldierFields } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const WIDTH = 24;
const HEIGHT = 16;
const WEST = { hx: 14, hy: 16 };
const EAST = { hx: 34, hy: 16 };
const RADIUS = 6;
const BROWN_TINT = 0x806759;
const GREEN_TINT = 0x408040;
/** The map author's own tint over the northern cell rows. */
const AUTHORED_TINT = 0x484848;
const AUTHORED_ROWS = 4;
/** A node of an authored cell outside both scripted discs. */
const AUTHORED = { hx: 2, hy: 2 };

function tintOf(sim: Simulation, node: { readonly hx: number; readonly hy: number }): number | undefined {
  const edits = sim.landscapeEdits();
  const { cx, cy } = cellOfNode(node.hx, node.hy);
  return edits.tints[cy * edits.tintColumns + cx];
}

function authoredTints(): number[] {
  return Array.from({ length: WIDTH * HEIGHT }, (_, cell) =>
    Math.floor(cell / WIDTH) < AUTHORED_ROWS ? AUTHORED_TINT : NEUTRAL_TINT,
  );
}

export const terrainEditsScene: SceneDefinition = {
  id: 'terrain-edits',
  seed: 61,
  terrain: { ...grassTerrain(WIDTH, HEIGHT), tints: authoredTints() },
  groundKinds: new Array<number>(WIDTH * HEIGHT * 4).fill(GROUND_LAND),
  build: (sim) =>
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...armedSoldierFields(sim.content.goods, 'sword_short'),
      tribe: PRIMARY_TRIBE,
      owner: HUMAN_PLAYER,
      x: WIDTH,
      y: HEIGHT,
    }),
  initialZoom: 0.8,
  missions: {
    missions: [
      {
        active: true,
        visible: false,
        successfullIf: SUCCESSFUL_IF.all,
        goals: [],
        results: [
          { opcode: 'SetCameraPosition', point: { hx: WIDTH, hy: HEIGHT } },
          { opcode: 'SetVertexColor', point: WEST, range: RADIUS, amount: BROWN_TINT },
          { opcode: 'SetVertexColorOnLand', point: EAST, range: RADIUS, amount: GREEN_TINT },
          { opcode: 'SetHouseBuildForbiddenArea', point: WEST, range: RADIUS, flag: true },
        ],
      },
    ],
  },
  runTicks: systems.MISSION_EVALUATION_TICKS,
  checks: [
    {
      label: 'both terrain regions retain their scripted tints',
      predicate: (sim) => tintOf(sim, WEST) === BROWN_TINT && tintOf(sim, EAST) === GREEN_TINT,
    },
    {
      label: "the author's tint stays where no script wrote",
      predicate: (sim) => tintOf(sim, AUTHORED) === AUTHORED_TINT,
    },
  ],
};
