import {
  components,
  type Entity,
  playerCommand,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
} from '@open-northland/sim';
import { grassTerrain } from '../../catalog/buildings.js';
import { JOB_ARCHER, JOB_SOLDIER_SWORD } from '../../catalog/jobs.js';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '../../game/rules.js';
import {
  GATHERERS,
  placeBuiltSandboxBuilding,
  placeResourceNode,
  soldierWith,
  spawnSandboxSettler,
  spawnSettlerDirect,
  spawnVehicleDirect,
  VEHICLE_CATAPULT,
  WEAPON_SHORT_BOW,
  WEAPON_SWORD,
} from '../../game/sandbox/index.js';
import { enemyBuildings } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

/**
 * The catapult's fight (docs/formats/VEHICLES.md "Catapult"): a swordsman boards a viking catapult and
 * is ordered to batter an enemy hut inside the weapon band; the stones fly, the hut falls, and the
 * catapult, left in its attack stance, turns on the picket that is still shooting at it. Watch the shot
 * clip loop with its smoke, the stones arc onto the hut and burst on its roof, the scattered ones fall
 * around the archer, and the archer's arrows land on the hull, which raises the "vehicle attacked" note.
 * A tree in the hut's yard falls to the first stone that comes down on or beside it.
 */

const MAP_W = 24;
const MAP_H = 18;

const CATAPULT_AT = { x: 5, y: 9 } as const;
/** The commander stands beside the catapult, off its footprint. */
const COMMANDER_AT = { x: 3, y: 9 } as const;
/** Catapult hits the commander has landed: enough stones fly true to raze the hut, whose clean-room
 *  body is its one door node, inside the run, while the rest still scatter around the picket. */
const COMMANDER_CATAPULT_HITS = 30;
/** Eighteen nodes east: inside the weapon band, so the first stone flies without a drive. */
const ENEMY_HUT: readonly [string, number, number] = ['home_level_00', 14, 9];
/** Trees in the hut's yard, as whole tiles, where the stones meant for the hut come down. */
const HUT_GROVE: readonly [number, number][] = [
  [13, 10],
  [14, 10],
  [15, 10],
  [16, 10],
  [14, 11],
  [15, 11],
];
/** The picket: an archer in bow reach of the hull, and a swordsman standing off. */
const ENEMY_PICKET: readonly [number, number, number, number][] = [
  [JOB_ARCHER, WEAPON_SHORT_BOW, 9, 12],
  [JOB_SOLDIER_SWORD, WEAPON_SWORD, 13, 13],
];
/** Enough to outlast the stones that land on the picket before the run ends, so the catapult's turn on it
 *  is still in progress to check. */
const PICKET_HITPOINTS = 100_000;
/** After the commander has walked to the door and stepped in. */
const ATTACK_ORDER_TICK = 40;
/** Claims a position no session transport hands out for that tick. */
const ORDER_SEQUENCE = 1_000_000;
/** The hut has fallen and the picket is under fire. Measured: every check holds from about tick 820 to
 *  1510. */
const RUN_TICKS = 1100;
/** Between the catapult and the hut, so the browser opens on the whole exchange. */
const CAMERA_AT = { hx: 20, hy: 19 } as const;

const { Felling, Health, Owner, SettlerProgress, Vehicle } = components;

function build(sim: Simulation): void {
  const catapult = spawnVehicleDirect(sim, VEHICLE_CATAPULT, CATAPULT_AT.x, CATAPULT_AT.y);
  const commander = spawnSettlerDirect(sim, soldierWith('sword_short'), COMMANDER_AT.x, COMMANDER_AT.y);
  sim.world
    .mut(commander, SettlerProgress)
    .experience.set(systems.FIGHT_EXPERIENCE_TYPE.CATAPULT, COMMANDER_CATAPULT_HITS);
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity: commander, vehicle: catapult }));
  const hut = placeBuiltSandboxBuilding(sim, ENEMY_HUT[0], ENEMY_HUT[1], ENEMY_HUT[2], ENEMY_PLAYER);
  const wood = GATHERERS.find((g) => g.id === 'wood');
  if (wood === undefined) throw new Error('vehicle-catapult: no wood gatherer spec');
  for (const [x, y] of HUT_GROVE) placeResourceNode(sim, wood, x, y);
  for (const [job, weaponTypeId, x, y] of ENEMY_PICKET) {
    spawnSandboxSettler(sim, job, x, y, ENEMY_PLAYER, { weaponTypeId, hitpoints: PICKET_HITPOINTS });
  }
  sim.enqueueAt(
    playerCommand(HUMAN_PLAYER, {
      kind: 'attackWithVehicle',
      vehicle: catapult,
      target: { kind: 'entity', entity: hut },
    }),
    ATTACK_ORDER_TICK,
    ORDER_SEQUENCE,
  );
  sim.enqueueAt(
    playerCommand(HUMAN_PLAYER, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }),
    ATTACK_ORDER_TICK,
    ORDER_SEQUENCE + 1,
  );
}

function ownCatapult(sim: Simulation): Entity | undefined {
  return sim.vehiclesOf(HUMAN_PLAYER).find((v) => v.vehicleType === VEHICLE_CATAPULT)?.entity;
}

export const vehicleCatapultScene: SceneDefinition = {
  id: 'vehicle-catapult',
  seed: 23,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions: {
    missions: [
      {
        active: true,
        visible: false,
        successfullIf: SUCCESSFUL_IF.all,
        goals: [],
        results: [{ opcode: 'SetCameraPosition', point: CAMERA_AT }],
      },
    ],
  },
  runTicks: RUN_TICKS,
  initialZoom: 1,
  checks: [
    {
      label: 'the ordered hut is razed by the stones',
      predicate: (sim) => enemyBuildings(sim).length === 0,
    },
    {
      label: "the stones felled trees in the hut's yard",
      predicate: (sim) => [...sim.world.query(Felling)].length < HUT_GROVE.length,
    },
    {
      label: 'the catapult stands in its attack stance with its commander aboard',
      predicate: (sim) => {
        const e = ownCatapult(sim);
        if (e === undefined) return false;
        const vehicle = sim.world.get(e, Vehicle);
        return vehicle.stance === 'attack' && vehicle.passengers.some((seat) => seat?.inside === true);
      },
    },
    {
      label: "the picket's arrows wore the hull down",
      predicate: (sim) => {
        const e = ownCatapult(sim);
        if (e === undefined) return false;
        const health = sim.world.get(e, Health);
        return health.hitpoints > 0 && health.hitpoints < health.max;
      },
    },
    {
      // A lone man is a one-node mark the scattered stones mostly miss, so the turn itself is the
      // check, not a kill.
      label: 'the catapult turned on the picket once the hut fell',
      predicate: (sim) => {
        const e = ownCatapult(sim);
        const target = e === undefined ? null : sim.world.get(e, Vehicle).attack?.target;
        if (target === null || target === undefined || target.kind !== 'entity') return false;
        return sim.world.tryGet(target.entity, Owner)?.player === ENEMY_PLAYER;
      },
    },
  ],
};
