import { VEHICLE_CATAPULT } from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER } from '@open-northland/content/catalog/jobs';
import {
  cellAnchorNode,
  components,
  type Entity,
  playerCommand,
  type Simulation,
  systems,
} from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import {
  ARMED,
  type SandboxPerson,
  spawnSettlerDirect,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';

/** The set-up steps the vehicle scenes share: crews for the human player's vehicles, and the place their
 *  timed orders take. */

/** The first place in a tick's orders no session transport hands out: a scene numbers the orders it times
 *  up from here. */
export const ORDER_SEQUENCE = 1_000_000;

/** The catapult experience of a commander who never scatters, so every stone lands on its mark. */
const MASTER_CATAPULT_SKILL = 100;

/** A map cell. */
export interface Cell {
  readonly x: number;
  readonly y: number;
}

/** A catapult and the man beside it who takes it over. */
export interface CatapultPost {
  readonly catapult: Cell;
  readonly commander: Cell;
}

/** Spawn `who` at `at` and order him aboard `vehicle`. */
export function sendAboard(sim: Simulation, vehicle: Entity, who: SandboxPerson, at: Cell): Entity {
  const entity = spawnSettlerDirect(sim, who, at.x, at.y, HUMAN_PLAYER);
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity, vehicle }));
  return entity;
}

/** A catapult and the swordsman who boards it, `skill` hits practised at it. */
export function crewedCatapult(sim: Simulation, post: CatapultPost, skill = MASTER_CATAPULT_SKILL): Entity {
  const catapult = spawnVehicleDirect(sim, VEHICLE_CATAPULT, post.catapult.x, post.catapult.y);
  const commander = sendAboard(sim, catapult, ARMED.shortSword, post.commander);
  const { experience } = sim.world.mut(commander, components.SettlerProgress);
  experience.set(systems.FIGHT_EXPERIENCE_TYPE.CATAPULT, skill);
  return catapult;
}

/** A carrier who enters the world already seated in the vehicle standing at `at`, as its commander. */
export function seatCommander(sim: Simulation, at: Cell): void {
  const { hx: x, hy: y } = cellAnchorNode(at.x, at.y);
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: JOB_CARRIER,
    tribe: PRIMARY_TRIBE,
    owner: HUMAN_PLAYER,
    x,
    y,
    vehicle: { x, y, inside: true },
  });
}
