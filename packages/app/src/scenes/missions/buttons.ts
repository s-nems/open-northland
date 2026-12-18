import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  BUILDING_WAREHOUSE_00,
  GOOD_BOW_SHORT,
  GOOD_SPEAR_WOODEN,
  GOOD_SWORD_SHORT,
  GOOD_WOOD,
} from '@open-northland/content/catalog/ids/index';
import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import type { ButtonIcon, MissionButton } from '@open-northland/data';
import {
  components,
  type MissionResultOp,
  type MissionScript,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
} from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import {
  ARMED,
  placeBuiltSandboxBuilding,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * The buttons a map's rules show a seat, listed behind their tab beside the goal slip's: a call for
 * reinforcements that stands on the shortcut row and waits ten seconds between presses, a gift that
 * leaves once taken and asks which weapon the elders' man carries, a council that stays locked, with
 * its reason, until the gift is taken, and further orders that fill the list. A press fires its rule
 * on the same tick. The browser view pairs this with the panel, its keys and the question's window.
 */

const MAP_W = 24;
const MAP_H = 12;

/** A seat no rule shows a button. */
const NEIGHBOUR_PLAYER = 1;
const HUMAN_AT = { x: 6, y: 6 } as const;
const WAREHOUSE_AT = { x: 9, y: 4 } as const;
/** Where each called soldier appears, in half-cell nodes. */
const MUSTER_POINT = { hx: 20, hy: 16 } as const;

/** The buttons, by their place in the script. */
export const REINFORCEMENTS_BUTTON = 0;
export const GIFT_BUTTON = 1;
export const COUNCIL_BUTTON = 2;
/** The seconds a seat waits between two calls for reinforcements. */
export const REINFORCEMENTS_WAIT_SECONDS = 10;

/** The scene's own string table. */
const TEXT = {
  reinforcements: 1,
  reinforcementsHint: 2,
  gift: 3,
  giftHint: 4,
  council: 5,
  councilLocked: 6,
  giftTaken: 7,
  councilHeld: 8,
  goal: 9,
  giftTitle: 16,
  giftText: 17,
  giftSwords: 18,
  giftBows: 19,
  giftSpears: 20,
} as const;
/** The captions the scene's further buttons share, in turn. */
const ORDER_TEXTS = [10, 11, 12, 13, 14, 15] as const;
/** The further buttons, which no rule waits for: enough to fill the panel past its height. */
const ORDER_ICONS = [
  'spear',
  'bridge',
  'gate',
  'fire',
  'coins',
  'rune',
  'ship',
  'tower',
  'bread',
  'map',
  'bell',
  'raven',
  'wolf',
  'anchor',
  'torch',
  'tent',
  'hammer',
  'crown',
] as const satisfies readonly ButtonIcon[];
const MERCHANT_WOOD = 40;
/** Every third of them stands on the shortcut row as well. */
const PINNED_EVERY = 3;
const FIRST_ORDER_BUTTON = 3;
const orderButtons = ORDER_ICONS.map(
  (icon, index): MissionButton => ({
    stringId: ORDER_TEXTS[index % ORDER_TEXTS.length] ?? TEXT.gift,
    icon,
    pinned: index % PINNED_EVERY === 0,
    once: false,
    cooldownSeconds: 0,
    // The merchant's call costs wood the empty warehouse lacks, so its button stands greyed.
    ...(icon === 'coins' ? { cost: [{ good: GOOD_WOOD, amount: MERCHANT_WOOD }] } : {}),
  }),
);

/** The mission object id the called soldiers carry, and the counter of calls. */
const REINFORCEMENTS_ID = 7;
export const CALLS_COUNTER = 0;
const NO_BEHAVIOUR = 0;

const RULE = { opening: 0, reinforcements: 1, gift: 2, council: 3, goal: 4 } as const;
/** The question the gift opens, and the weapon each of its answers arms the elders' man with. */
export const GIFT_QUESTION = 0;
export const GIFT_WEAPONS = [GOOD_SWORD_SHORT, GOOD_BOW_SHORT, GOOD_SPEAR_WOODEN] as const;
/** The mission object id the elders' man carries. */
const GIFT_ID = 8;
/** The calls the scene's one goal asks for, listed on the goal slip. */
const CALLS_WANTED = 3;

/** Past the load pass, which shows the buttons, with one more pass to spare. */
const RUN_TICKS = 2 * systems.MISSION_EVALUATION_TICKS;

const always = { successfullIf: SUCCESSFUL_IF.all, active: true, visible: false } as const;

const missions: MissionScript = {
  counters: [0],
  buttons: [
    {
      stringId: TEXT.reinforcements,
      hintStringId: TEXT.reinforcementsHint,
      icon: 'horn',
      pinned: true,
      once: false,
      cooldownSeconds: REINFORCEMENTS_WAIT_SECONDS,
    },
    {
      stringId: TEXT.gift,
      hintStringId: TEXT.giftHint,
      icon: 'chest',
      pinned: false,
      once: true,
      cooldownSeconds: 0,
    },
    { stringId: TEXT.council, icon: 'speech', pinned: true, once: false, cooldownSeconds: 0 },
    ...orderButtons,
  ],
  questions: [
    {
      titleStringId: TEXT.giftTitle,
      textStringId: TEXT.giftText,
      answers: [
        { stringId: TEXT.giftSwords, icon: 'sword' },
        { stringId: TEXT.giftBows, icon: 'bow' },
        { stringId: TEXT.giftSpears, icon: 'spear' },
      ],
    },
  ],
  missions: [
    {
      ...always,
      goals: [],
      results: [
        { opcode: 'ShowButton', button: REINFORCEMENTS_BUTTON, player: HUMAN_PLAYER },
        { opcode: 'ShowButton', button: GIFT_BUTTON, player: HUMAN_PLAYER },
        { opcode: 'ShowButton', button: COUNCIL_BUTTON, player: HUMAN_PLAYER },
        {
          opcode: 'LockButton',
          button: COUNCIL_BUTTON,
          player: HUMAN_PLAYER,
          stringId: TEXT.councilLocked,
        },
        ...orderButtons.map(
          (_, index): MissionResultOp => ({
            opcode: 'ShowButton',
            button: FIRST_ORDER_BUTTON + index,
            player: HUMAN_PLAYER,
          }),
        ),
      ],
    },
    {
      ...always,
      goals: [{ opcode: 'ButtonPressed', button: REINFORCEMENTS_BUTTON, player: HUMAN_PLAYER }],
      results: [
        {
          opcode: 'SetHuman',
          player: HUMAN_PLAYER,
          tribe: PRIMARY_TRIBE,
          job: JOB_SOLDIER,
          weapon: GOOD_SWORD_SHORT,
          point: MUSTER_POINT,
          humanId: REINFORCEMENTS_ID,
          behaviour: NO_BEHAVIOUR,
        },
        { opcode: 'AddToCounter', counter: CALLS_COUNTER, amount: 1 },
        { opcode: 'ActivateMission', missionIndex: RULE.reinforcements },
      ],
    },
    {
      ...always,
      goals: [{ opcode: 'ButtonPressed', button: GIFT_BUTTON, player: HUMAN_PLAYER }],
      results: [
        { opcode: 'ShowNotice', player: HUMAN_PLAYER, titleStringId: TEXT.giftTaken },
        { opcode: 'UnlockButton', button: COUNCIL_BUTTON, player: HUMAN_PLAYER },
        { opcode: 'AskQuestion', question: GIFT_QUESTION, player: HUMAN_PLAYER },
      ],
    },
    {
      ...always,
      goals: [{ opcode: 'ButtonPressed', button: COUNCIL_BUTTON, player: HUMAN_PLAYER }],
      results: [
        { opcode: 'ShowNotice', player: HUMAN_PLAYER, titleStringId: TEXT.councilHeld },
        { opcode: 'ActivateMission', missionIndex: RULE.council },
      ],
    },
    {
      successfullIf: SUCCESSFUL_IF.all,
      active: true,
      visible: true,
      description: TEXT.goal,
      goals: [{ opcode: 'CounterIs', counter: CALLS_COUNTER, comparison: 'atLeast', value: CALLS_WANTED }],
      results: [],
    },
    ...GIFT_WEAPONS.map((weapon, answer): MissionScript['missions'][number] => ({
      ...always,
      goals: [{ opcode: 'QuestionAnswered', question: GIFT_QUESTION, answer, player: HUMAN_PLAYER }],
      results: [
        {
          opcode: 'SetHuman',
          player: HUMAN_PLAYER,
          tribe: PRIMARY_TRIBE,
          job: JOB_SOLDIER,
          weapon,
          point: MUSTER_POINT,
          humanId: GIFT_ID,
          behaviour: NO_BEHAVIOUR,
        },
      ],
    })),
  ],
};

function build(sim: Simulation): void {
  spawnSettlerDirect(sim, ARMED.shortSword, HUMAN_AT.x, HUMAN_AT.y, HUMAN_PLAYER);
  placeBuiltSandboxBuilding(sim, BUILDING_WAREHOUSE_00, WAREHOUSE_AT.x, WAREHOUSE_AT.y, HUMAN_PLAYER);
}

export const buttonsScene: SceneDefinition = {
  id: 'buttons',
  seed: 43,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions,
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  checks: [
    {
      label: 'the script shows the player its buttons, the council among the first three locked',
      predicate: (sim) => {
        const shown = sim.shownButtons(HUMAN_PLAYER).slice(0, FIRST_ORDER_BUTTON);
        return (
          shown.map((button) => button.button).join() ===
            [REINFORCEMENTS_BUTTON, GIFT_BUTTON, COUNCIL_BUTTON].join() &&
          shown.map((button) => button.locked).join() === [false, false, true].join()
        );
      },
    },
    {
      label: 'the neighbour, whom no rule showed a button, holds none',
      predicate: (sim) => sim.shownButtons(NEIGHBOUR_PLAYER).length === 0,
    },
    {
      label: 'nothing happens until the player presses: no soldier was called',
      predicate: (sim) => components.missionCounters(sim.world)[CALLS_COUNTER] === 0,
    },
  ],
};
