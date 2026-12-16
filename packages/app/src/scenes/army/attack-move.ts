import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode, components, type Entity, fx, type Simulation, systems } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, spawnSettlerDirect } from '@open-northland/world/game/sandbox/index';
import { enemyLivingSettlers } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

const MAP_W = 34;
const MAP_H = 14;

const BLUE_X: readonly number[] = [2, 3];
const BLUE_Y_FIRST = 5;
const BLUE_Y_LAST = 8;

/** Halfway along the route: unarmed men who never pick a fight and, set to DEFEND, stand under blows
 *  instead of running from them, so only an attack-moving warband ever fights them, where they stand. */
const PICKET_X = 16;
const PICKET_Y: readonly number[] = [5, 6, 7, 8];

/** The ordered destination column, well beyond the picket. */
const GOAL_X = 30;

/** Arrival is a band in cells, not one column: the formation fans the rank out around the clicked tile. */
const ARRIVED_X = GOAL_X - 3;

/** Below the full rank: the fight scatters the formation, so stragglers are still closing at the end. */
const ARRIVED_MIN = 6;

const { Owner, Position, Settler, Stance } = components;

function build(sim: Simulation): void {
  for (const x of BLUE_X) {
    for (let y = BLUE_Y_FIRST; y <= BLUE_Y_LAST; y++) {
      const warrior = spawnSettlerDirect(sim, ARMED.shortSword, x, y, HUMAN_PLAYER);
      // One command per unit, as the player's A + left-click formation order issues.
      const goal = cellAnchorNode(GOAL_X, y);
      sim.enqueueSetup({ kind: 'attackMoveUnit', entity: warrior, x: goal.hx, y: goal.hy });
    }
  }
  for (const y of PICKET_Y) standFast(sim, spawnSettlerDirect(sim, JOB_CIVILIST, PICKET_X, y, ENEMY_PLAYER));
}

/** DEFEND set by hand keeps an unarmed civilian where it stands: any other non-fighting stance has it run
 *  from a blow, and with nothing to hit back with it never picks a fight. */
function standFast(sim: Simulation, e: Entity): void {
  const stance = sim.world.mut(e, Stance);
  stance.mode = systems.MILITARY_MODE.DEFEND;
  stance.anchorCell = null;
}

function blueArrived(sim: Simulation): number {
  let n = 0;
  for (const e of sim.world.query(Settler, Owner, Position)) {
    if (sim.world.get(e, Owner).player !== HUMAN_PLAYER) continue;
    if (sim.world.get(e, Position).x >= fx.fromInt(ARRIVED_X)) n++;
  }
  return n;
}

export const attackMoveScene: SceneDefinition = {
  id: 'attack-move',
  seed: 5,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: 900,
  initialZoom: 0.8,
  checks: [
    {
      label: 'the picket standing in the warband’s path is cut down',
      predicate: (sim) => enemyLivingSettlers(sim) === 0,
    },
    {
      label: 'the warband walks on and reaches the ordered column',
      predicate: (sim) => blueArrived(sim) >= ARRIVED_MIN,
    },
  ],
};
