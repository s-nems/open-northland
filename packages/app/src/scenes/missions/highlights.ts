import { NAMED_SEAT_PLAYER } from '@open-northland/data';
import type { MissionDefinition, MissionResultOp, MissionScript, Simulation } from '@open-northland/sim';
import { cellAnchorNode, SUCCESSFUL_IF, systems } from '@open-northland/sim';
import { grassTerrain } from '../../catalog/buildings.js';
import { JOB_BUILDER, JOB_CIVILIST } from '../../catalog/jobs.js';
import { HUMAN_PLAYER } from '../../game/rules.js';
import { BUILDING_HOME_00, spawnSettlerDirect } from '../../game/sandbox/index.js';
import type { SceneDefinition } from '../types.js';

/**
 * A tutorial that walks through every kind of interface highlight, one step at a time, each step
 * clearing the last one's highlights for every seat and naming itself on the info line. First a GUI
 * marker over the man, then the settler's orders medallion and the ring's "change profession" order,
 * each with a bubble, until the man is a builder. Then the beam's build button and the home's card in
 * the construction window, then the road tool for every seat without a bubble, then three beam buttons
 * one after another. The script cannot see a construction site or a road, so the steps past the first
 * move on after a while.
 */

const MAP_W = 20;
const MAP_H = 12;
const MAN_AT = { x: 10, y: 6 } as const;

/** The scene's string table ids: the bubbles, then the info line of each step. */
const ORDERS_TEXT = 1;
const PROFESSION_TEXT = 2;
const BUILD_TEXT = 3;
const HOME_TEXT = 4;
const RESIDENTS_TEXT = 5;
const STATISTICS_TEXT = 6;
const KNOWLEDGE_TEXT = 7;
const ORDERS_STEP_TEXT = 10;
const BUILD_STEP_TEXT = 11;
const ROAD_STEP_TEXT = 12;
const BEAM_STEP_TEXT = 13;
const DONE_TEXT = 14;

const INFO_LINE = 0;
/** The GUI marker slot that points at the man until he is a builder. */
const MAN_MARKER = 0;
const MAN_NODE = cellAnchorNode(MAN_AT.x, MAN_AT.y);
/** "Any human never given a mission id" in `CheckHumanJob`: the scene's one man. */
const ANY_HUMAN = 0;

/** How long each timed step stays up, in seconds. */
const BUILD_STEP_SECONDS = 30;
const ROAD_STEP_SECONDS = 15;
const BEAM_BUTTON_SECONDS = 6;

/** Indexes of the steps another step activates, in the order the script lists them. */
const ROAD_STEP = 2;
const RESIDENTS_STEP = 3;
const STATISTICS_STEP = 4;
const KNOWLEDGE_STEP = 5;
const DONE_STEP = 6;

const CLEAR_ALL: MissionResultOp = { opcode: 'ClearHighlights', player: NAMED_SEAT_PLAYER };

function info(stringId: number): MissionResultOp {
  return { opcode: 'InfoShowString', player: HUMAN_PLAYER, index: INFO_LINE, stringId };
}

function next(missionIndex: number): MissionResultOp {
  return { opcode: 'ActivateMission', missionIndex };
}

/** A step activated by the one before it, which fires once its own goals hold. */
function step(
  goals: MissionDefinition['goals'],
  results: readonly MissionResultOp[],
  active = false,
): MissionDefinition {
  return {
    successfullIf: SUCCESSFUL_IF.all,
    active,
    visible: false,
    goals,
    results: [CLEAR_ALL, ...results],
  };
}

function after(seconds: number): MissionDefinition['goals'] {
  return [{ opcode: 'TimeGone', seconds }];
}

const missions: MissionScript = {
  missions: [
    // The first step fires on the first pass and leaves its highlights up until the man is a builder.
    step(
      [],
      [
        info(ORDERS_STEP_TEXT),
        { opcode: 'SetGuiMarker', objectId: MAN_MARKER, point: MAN_NODE, clear: false },
        { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'settlerOrders', stringId: ORDERS_TEXT },
        {
          opcode: 'HighlightControl',
          player: HUMAN_PLAYER,
          control: 'orderChangeProfession',
          stringId: PROFESSION_TEXT,
        },
      ],
      true,
    ),
    step(
      [{ opcode: 'CheckHumanJob', humanId: ANY_HUMAN, job: JOB_BUILDER }],
      [
        info(BUILD_STEP_TEXT),
        { opcode: 'SetGuiMarker', objectId: MAN_MARKER, point: MAN_NODE, clear: true },
        { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'buildMenu', stringId: BUILD_TEXT },
        {
          opcode: 'HighlightBuilding',
          player: HUMAN_PLAYER,
          houseType: BUILDING_HOME_00,
          stringId: HOME_TEXT,
        },
        next(ROAD_STEP),
      ],
      true,
    ),
    step(after(BUILD_STEP_SECONDS), [
      info(ROAD_STEP_TEXT),
      { opcode: 'HighlightControl', player: NAMED_SEAT_PLAYER, control: 'roadTool' },
      next(RESIDENTS_STEP),
    ]),
    step(after(ROAD_STEP_SECONDS), [
      info(BEAM_STEP_TEXT),
      { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'residents', stringId: RESIDENTS_TEXT },
      next(STATISTICS_STEP),
    ]),
    step(after(BEAM_BUTTON_SECONDS), [
      { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'statistics', stringId: STATISTICS_TEXT },
      next(KNOWLEDGE_STEP),
    ]),
    step(after(BEAM_BUTTON_SECONDS), [
      { opcode: 'HighlightControl', player: HUMAN_PLAYER, control: 'knowledge', stringId: KNOWLEDGE_TEXT },
      next(DONE_STEP),
    ]),
    step(after(BEAM_BUTTON_SECONDS), [info(DONE_TEXT)]),
  ],
};

/** Past the first pass, which lights the first step, with one more pass to spare. */
const RUN_TICKS = 2 * systems.MISSION_EVALUATION_TICKS;

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, JOB_CIVILIST, MAN_AT.x, MAN_AT.y);
}

export const highlightsScene: SceneDefinition = {
  id: 'highlights',
  seed: 47,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  // The home's card has to be one the player can place.
  progression: false,
  missions,
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'the first step lights the orders medallion and the change-profession order, each with a bubble',
      predicate: (sim) => {
        const { highlights } = sim.missionPresentation();
        const controls = highlights.map((each) =>
          each.target.kind === 'control' ? each.target.control : null,
        );
        return (
          highlights.length === 2 &&
          controls.includes('settlerOrders') &&
          controls.includes('orderChangeProfession') &&
          highlights.every((each) => each.seat === HUMAN_PLAYER && each.text !== undefined)
        );
      },
    },
  ],
};
