import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { BUILDING_WATCHTOWER } from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { components, type Entity, type Simulation } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  isPlayedAs,
  placeBuiltSandboxBuilding,
  type SoldierSpawn,
  spawnSandboxSettler,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import { goodBySlug } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

const { Garrison, Health, Position, Resting, Settler } = components;

const MAP_W = 28;
const MAP_H = 14;
const TOWER = { x: 8, y: 7 } as const;
interface Tile {
  readonly x: number;
  readonly y: number;
}

/** Clear of the tower's footprint. A full small-tower garrison is `logicworker 40 3` short bows and
 *  `41 3` long ones. */
const SHORT_BOW_STARTS: readonly Tile[] = [
  { x: 4, y: 5 },
  { x: 4, y: 7 },
  { x: 4, y: 9 },
];
const LONG_BOW_STARTS: readonly Tile[] = [
  { x: 2, y: 5 },
  { x: 2, y: 7 },
  { x: 2, y: 9 },
];
const GARRISON_SIZE = SHORT_BOW_STARTS.length + LONG_BOW_STARTS.length;
const BOWMEN: readonly SoldierSpawn[] = [ARMED.shortBow, ARMED.longBow];
/** 8 cells (16 half-cell nodes) east of the tower: at the edge of a soldier's sight, so it advances,
 *  and past the short bow's plain `maximumrange 15`, so arrows meeting it can only be the manned 23. */
const ASSAULT_X = 16;
const ASSAULT_ROWS: readonly number[] = [6, 8];
/** Over-tough on purpose, so the party survives its walk under fire and reaches the wall. */
const ENEMY_HITPOINTS = 200_000;

const CARRIER_START: Tile = { x: 6, y: 11 };

/** The tower larder's `logicstock 16 25` ceiling, enough that no archer comes down for a meal. */
const TOWER_RATIONS = 25;
/** The larder's eat slot (`goodtypes.ini` 16). */
const FOOD_GOOD = 'food_simple';

/** After the assault has started on the wall, but before it razes the tower (measured: around tick 500). */
const RUN_TICKS = 380;

function build(sim: Simulation): void {
  const tower = placeBuiltSandboxBuilding(sim, BUILDING_WATCHTOWER, TOWER.x, TOWER.y);
  // By slug: the sandbox catalog carries the food goods at +100, so naming an id would stock a shelf
  // real content's tower does not have.
  sim.world.mut(tower, components.Stockpile).amounts.set(goodBySlug(sim, FOOD_GOOD), TOWER_RATIONS);
  // A soldier holding a bow is played as its class, which the tower's post of that bow takes.
  for (const start of SHORT_BOW_STARTS) man(sim, tower, ARMED.shortBow, start);
  for (const start of LONG_BOW_STARTS) man(sim, tower, ARMED.longBow, start);
  // The tower's third slot is a plain hauler (`logicworker 24`), not garrison.
  const carrier = spawnSettlerDirect(sim, JOB_CARRIER, CARRIER_START.x, CARRIER_START.y);
  sim.enqueueSetup({ kind: 'assignWorker', entity: carrier, building: tower, jobPriority: [JOB_CARRIER] });
  for (const y of ASSAULT_ROWS) enemySwordsman(sim, ASSAULT_X, y);
}

/** The `jobPriority` offers him only the soldier's post his bow takes, never the tower's hauler slot. */
function man(sim: Simulation, tower: Entity, bowman: SoldierSpawn, start: Tile): void {
  const archer = spawnSettlerDirect(sim, bowman, start.x, start.y);
  sim.enqueueSetup({ kind: 'assignWorker', entity: archer, building: tower, jobPriority: [JOB_SOLDIER] });
}

function enemySwordsman(sim: Simulation, x: number, y: number): void {
  spawnSandboxSettler(sim, ARMED.shortSword, x, y, ENEMY_PLAYER, {
    hitpoints: ENEMY_HITPOINTS,
  });
}

/** Filters by bow class, so the tower's own hauler is not counted as one of the men on the wall. */
function archers(sim: Simulation): Entity[] {
  return [...sim.world.query(Settler, components.Owner)].filter(
    (e) =>
      sim.world.get(e, components.Owner).player === HUMAN_PLAYER &&
      BOWMEN.some((bowman) => isPlayedAs(sim, e, bowman)),
  );
}

function enemies(sim: Simulation): Entity[] {
  return [...sim.world.query(Settler, components.Owner, Health)].filter(
    (e) => sim.world.get(e, components.Owner).player === ENEMY_PLAYER,
  );
}

/** The scene places exactly one building. */
function tower(sim: Simulation): Entity | undefined {
  return [...sim.world.query(components.Building)][0];
}

function samePlace(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return a.x === b.x && a.y === b.y;
}

export const towerGarrisonScene: SceneDefinition = {
  id: 'tower-garrison',
  seed: 11,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: RUN_TICKS,
  initialZoom: 0.9,
  checks: [
    {
      label: 'every archer holds the tower - inside it, hidden, on its own tile',
      predicate: (sim) => {
        const post = tower(sim);
        const manning = archers(sim);
        if (post === undefined || manning.length !== GARRISON_SIZE) return false;
        const at = sim.world.get(post, Position);
        return manning.every((e) => {
          const held = sim.world.tryGet(e, Garrison);
          const pos = sim.world.get(e, Position);
          return (
            held?.post === post &&
            sim.world.tryGet(e, Resting)?.at === post &&
            pos.x === at.x &&
            pos.y === at.y
          );
        });
      },
    },
    {
      label: 'each kept his own bow class - a tower post never re-trades him into a hauler',
      predicate: (sim) => {
        const held = archers(sim);
        return BOWMEN.every((bowman) => held.some((e) => isPlayedAs(sim, e, bowman)));
      },
    },
    {
      label: 'the assault is shot at on its way in',
      predicate: (sim) => {
        const rank = enemies(sim);
        return (
          rank.length === ASSAULT_ROWS.length &&
          rank.some((e) => sim.world.get(e, Health).hitpoints < ENEMY_HITPOINTS)
        );
      },
    },
    {
      label: 'it reaches the wall and batters the tower instead of the men inside',
      predicate: (sim) => {
        const post = tower(sim);
        if (post === undefined) return false;
        const unhurt = archers(sim).every((e) => {
          const h = sim.world.get(e, Health);
          return h.hitpoints === h.max;
        });
        const struck = sim.world.get(post, Health);
        return unhurt && struck.hitpoints < struck.max;
      },
    },
    {
      label: 'no archer ever left the wall - not to chase, not for a meal',
      predicate: (sim) => {
        const post = tower(sim);
        if (post === undefined) return false;
        const at = sim.world.get(post, Position);
        return archers(sim).every((e) => samePlace(sim.world.get(e, Position), at));
      },
    },
  ],
};
