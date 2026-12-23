import { ANIMAL_TRIBE_BEARS, ANIMAL_TRIBE_SHEEP } from '@open-northland/content/catalog/animal-tribes';
import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_DRUID } from '@open-northland/content/catalog/jobs';
import {
  cellAnchorNode,
  components,
  type Entity,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import { holdsSometimeDuring } from '../runtime.js';
import type { SceneDefinition } from '../types.js';

/**
 * A scripted line turns one of your druids into a bear at the load pass, with the same entity id,
 * name and owner. Select the bear and give it move, attack and stance orders like a soldier; a sheep
 * stands to the east as a target. A second druid turns into a bear after {@link TURN_AT_SECONDS} and
 * back into a person after {@link RETURN_AT_SECONDS}, so both scripted lines show in the browser.
 */

const MAP_W = 28;
const MAP_H = 14;
const ROW = 7;
const DRUID_X = 7;
const SHEEP_AT = { x: 22, y: ROW } as const;
const TURN_AT_SECONDS = 6;
const RETURN_AT_SECONDS = 12;
const RUN_TICKS = RETURN_AT_SECONDS * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS;
const STAYED_BEAR = 1;
const RETURNING = 2;

const { AnimalForm, MissionObjectId, Person, Settler, Health } = components;

function build(sim: Simulation): void {
  const bearDruid = spawnSettlerDirect(sim, JOB_DRUID, DRUID_X, ROW, HUMAN_PLAYER);
  const returningDruid = spawnSettlerDirect(sim, JOB_DRUID, DRUID_X, ROW + 3, HUMAN_PLAYER);
  sim.world.add(bearDruid, MissionObjectId, { id: STAYED_BEAR });
  sim.world.add(returningDruid, MissionObjectId, { id: RETURNING });
  const sheep = cellAnchorNode(SHEEP_AT.x, SHEEP_AT.y);
  sim.enqueueSetup({
    kind: 'spawnAnimalHerd',
    tribe: ANIMAL_TRIBE_SHEEP,
    x: sheep.hx,
    y: sheep.hy,
    count: 1,
  });
}

function stamped(sim: Simulation, id: number): Entity | undefined {
  return [...sim.world.query(MissionObjectId)].find((e) => sim.world.get(e, MissionObjectId).id === id);
}

function isBear(sim: Simulation, id: number): boolean {
  const e = stamped(sim, id);
  return (
    e !== undefined &&
    sim.world.has(e, AnimalForm) &&
    !sim.world.has(e, Person) &&
    sim.world.has(e, Health) &&
    sim.world.has(e, Settler)
  );
}

function isPerson(sim: Simulation, id: number): boolean {
  const e = stamped(sim, id);
  return e !== undefined && sim.world.has(e, Person) && !sim.world.has(e, AnimalForm);
}

export const druidBearScene: SceneDefinition = {
  id: 'druid-bear',
  seed: 59,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions: {
    missions: [
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: 0 }],
        results: [{ opcode: 'TurnHumansIntoAnimals', humanId: STAYED_BEAR, species: ANIMAL_TRIBE_BEARS }],
      },
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: TURN_AT_SECONDS }],
        results: [{ opcode: 'TurnHumansIntoAnimals', humanId: RETURNING, species: ANIMAL_TRIBE_BEARS }],
      },
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'TimeGone', seconds: RETURN_AT_SECONDS }],
        results: [{ opcode: 'TurnAnimalsIntoHumans', objectId: RETURNING }],
      },
    ],
  },
  runTicks: RUN_TICKS,
  initialZoom: 1,
  checks: [
    {
      label: 'the first druid stays a bear in the player’s service',
      predicate: (sim) => isBear(sim, STAYED_BEAR),
    },
    {
      label: 'the second druid turns into a bear, then back into a person',
      predicate: (sim) =>
        isPerson(sim, RETURNING) &&
        holdsSometimeDuring(druidBearScene, RUN_TICKS, (s) => isBear(s, RETURNING)),
    },
  ],
};
