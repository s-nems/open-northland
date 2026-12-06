import { NAMED_SEAT_PLAYER } from '@open-northland/data';
import type { MissionScript, Simulation } from '@open-northland/sim';
import { SUCCESSFUL_IF, systems } from '@open-northland/sim';
import { grassTerrain } from '../../catalog/buildings.js';
import { JOB_CIVILIST } from '../../catalog/jobs.js';
import { HUMAN_PLAYER } from '../../game/rules.js';
import { BUILDING_HOME_00, CIVILIAN, spawnSettlerDirect } from '../../game/sandbox/index.js';
import type { SceneDefinition } from '../types.js';

/**
 * A tutorial's highlights of the interface. On its first pass the script lights the beam's build
 * button and the home's card in the construction window, each with a bubble, the selected settler's
 * orders medallion with a bubble, and the ring's "change profession" order and the road tool without
 * one, the road tool for every seat. Each pulses only while it is on screen: open the construction
 * window, select a settler, open the ring.
 */

const MAP_W = 20;
const MAP_H = 12;
const MAN_AT = { x: 9, y: 6 } as const;
const WOMAN_AT = { x: 11, y: 6 } as const;

/** The scene's string table ids. */
const BUILD_TEXT = 1;
const HOME_TEXT = 2;
const ORDERS_TEXT = 3;

/** Past the first pass, which sets every highlight, with one more pass to spare. */
const RUN_TICKS = 2 * systems.MISSION_EVALUATION_TICKS;

const HIGHLIGHT_COUNT = 5;

const missions: MissionScript = {
  missions: [
    {
      successfullIf: SUCCESSFUL_IF.all,
      active: true,
      visible: false,
      goals: [],
      results: [
        { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'buildMenu', stringId: BUILD_TEXT },
        {
          opcode: 'HighlightBuilding',
          player: HUMAN_PLAYER,
          houseType: BUILDING_HOME_00,
          stringId: HOME_TEXT,
        },
        { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'settlerOrders', stringId: ORDERS_TEXT },
        { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'orderChangeProfession' },
        { opcode: 'HighlightControl', player: NAMED_SEAT_PLAYER, control: 'roadTool' },
      ],
    },
  ],
};

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, JOB_CIVILIST, MAN_AT.x, MAN_AT.y);
  spawnSettlerDirect(sim, CIVILIAN.woman, WOMAN_AT.x, WOMAN_AT.y);
}

export const highlightsScene: SceneDefinition = {
  id: 'highlights',
  seed: 47,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions,
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'the script left every highlight it set, the road tool for every seat',
      predicate: (sim) => {
        const { highlights } = sim.missionPresentation();
        return (
          highlights.length === HIGHLIGHT_COUNT &&
          highlights.filter((each) => each.seat === null).length === 1 &&
          highlights.some(
            (each) => each.target.kind === 'building' && each.target.houseType === BUILDING_HOME_00,
          )
        );
      },
    },
  ],
};
