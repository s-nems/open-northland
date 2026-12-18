import type { UiString } from '@open-northland/content/gui/gfx';
import { countedLabel, goodLabel } from '@open-northland/content/labels';
import { type ContentSet, hexDistanceBetween, MISSION_BEHAVIOUR, speciesJob } from '@open-northland/data';
import { type Messages, messages } from '@open-northland/i18n';
import {
  type HalfCellNode,
  type MissionResultOp,
  type MissionScript,
  missionResultsRun,
  SUCCESSFUL_IF,
} from '@open-northland/sim';
import { jobDisplayName } from '@open-northland/world/game/names';
import { vehicleLabel } from '@open-northland/world/game/technology';
import { playerLabel } from '../../../hud/dom/diplomacy-window/model.js';

/** A mission a chest's opening fires: it holds once no closed chest stands within `range` of `point`. */
interface ChestTrigger {
  readonly point: HalfCellNode;
  readonly range: number;
  readonly results: readonly MissionResultOp[];
}

type BehaviourWord = Exclude<keyof Messages['hud']['chestScript'], 'script'>;

/** The human behaviour bits a chest script hands out that change play, in the order the line names them;
 *  a bit only drawn (the glow, the import marker) goes unnamed. */
const BEHAVIOUR_WORDS: readonly (readonly [number, BehaviourWord])[] = [
  [MISSION_BEHAVIOUR.NEEDS_FROZEN, 'needsFrozen'],
  [MISSION_BEHAVIOUR.WALKS_FAST, 'walksFast'],
];

const triggersByScript = new WeakMap<MissionScript, readonly ChestTrigger[]>();

function chestTriggers(script: MissionScript): readonly ChestTrigger[] {
  let found = triggersByScript.get(script);
  if (found === undefined) {
    const list: ChestTrigger[] = [];
    // What a mission runs includes the results of the missions its run lines name.
    const run = missionResultsRun(script);
    for (const [index, mission] of script.missions.entries()) {
      if (mission.successfullIf !== SUCCESSFUL_IF.none) continue;
      for (const goal of mission.goals) {
        // A place that moves names no chest until the goal is judged.
        if (goal.opcode === 'ChestNearPos' && goal.range >= 0 && goal.at === undefined)
          list.push({ point: goal.point, range: goal.range, results: run[index] ?? mission.results });
      }
    }
    found = list;
    triggersByScript.set(script, found);
  }
  return found;
}

function add(counts: Map<number, number>, key: number, amount: number): void {
  counts.set(key, (counts.get(key) ?? 0) + amount);
}

/** Counts the people a spawn line makes by the job they are drawn as: a person's, a monster's species'. */
function addPeople(
  content: ContentSet,
  people: Map<number, number>,
  line: { readonly job?: number | undefined; readonly species?: number | undefined },
  amount: number,
): void {
  const job = line.species === undefined ? line.job : speciesJob(content, line.species);
  if (job !== undefined) add(people, job, amount);
}

function behaviourWords(mask: number): string | null {
  const words = messages().hud.chestScript;
  const named = BEHAVIOUR_WORDS.filter(([bit]) => (mask & bit) !== 0).map(([, word]) => words[word]);
  return named.length === 0 ? null : named.join(', ');
}

export interface ChestScriptNaming {
  readonly content: ContentSet;
  readonly uiString: UiString;
  readonly missions: MissionScript | undefined;
  readonly seatName: (player: number) => string | undefined;
}

/**
 * What the map script does once the chest at `node` opens, as label parts: the behaviour a seat's people
 * get, the people and vehicles that stand up, the goods handed over. A chest whose missions do only what
 * the line does not name (a film, the next mission) reads as the map script; an empty list means no
 * mission waits on the chest.
 */
export function chestScriptParts(naming: ChestScriptNaming, node: HalfCellNode): readonly string[] {
  if (naming.missions === undefined) return [];
  const { content } = naming;
  const behaviours = new Map<string, Set<number>>();
  const people = new Map<number, number>();
  const goods = new Map<number, number>();
  const vehicles = new Map<number, number>();
  let triggered = false;
  for (const trigger of chestTriggers(naming.missions)) {
    if (hexDistanceBetween(node.hx, node.hy, trigger.point.hx, trigger.point.hy) > trigger.range) continue;
    triggered = true;
    for (const result of trigger.results) {
      // How much a line takes from the running map is not known before it runs.
      if (result.live !== undefined) continue;
      switch (result.opcode) {
        case 'SetPlayerBehaviourFlag':
          if (result.flag) {
            // Keyed by the words, so two masks differing only in unnamed bits read as one line.
            const words = behaviourWords(result.amount);
            if (words === null) break;
            const players = behaviours.get(words) ?? new Set<number>();
            players.add(result.player);
            behaviours.set(words, players);
          }
          break;
        case 'SetHuman':
          addPeople(content, people, result, 1);
          break;
        case 'SetHumanX':
          addPeople(content, people, result, result.amount);
          break;
        case 'SetVehicle':
          add(vehicles, result.vehicleType, 1);
          break;
        case 'AddGoodsToAnyStock':
        case 'AddGoodsToHouses':
          add(goods, result.good, result.amount);
          break;
        default:
          break;
      }
    }
  }
  if (!triggered) return [];
  const parts: string[] = [];
  for (const [words, players] of behaviours) {
    const names = [...players]
      .sort((a, b) => a - b)
      .map((player) => playerLabel(naming.uiString, player, naming.seatName(player)));
    parts.push(`${names.join(', ')}: ${words}`);
  }
  for (const [jobType, count] of people) parts.push(countedLabel(jobDisplayName(content, jobType), count));
  for (const [goodType, amount] of goods) parts.push(countedLabel(goodLabel(content, goodType), amount));
  for (const [vehicleType, count] of vehicles)
    parts.push(countedLabel(vehicleLabel(content, vehicleType) ?? `#${vehicleType}`, count));
  return parts.length === 0 ? [messages().hud.chestScript.script] : parts;
}
