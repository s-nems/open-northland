import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { GATHERERS, GOOD_WOOD } from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import type { Entity, Simulation } from '@open-northland/sim';
import { cellAnchorNode, components, nodeOfPosition, systems } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  isPlayedAs,
  placeFlag,
  placeResourceNode,
  type SandboxPerson,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const { ActionPace, Felling, Health, Owner, Position, Settler, Stance, WorkFlag } = components;

/** The paces compared, top to bottom, in percent of the full pace. */
const PACES = [50, 100, 200] as const;
/** Wide enough that the fastest walker is still under way when the run ends. */
const WIDTH = 44;
const BAND_ROWS = 8;
const FIRST_ROW = 3;
const RACE_START_X = 2;
const RACE_FINISH_X = 42;
const DUEL_X = 4;
const DUEL_ROW = 2;
const FLAG_X = 16;
const WORK_ROW = 4;
const TREE_DX = 3;
const FLAG_RADIUS_NODES = 8;
/** Both sides of a duel outlast the run, so the blows keep coming. */
const HITPOINTS = 100_000;
const RUN_TICKS = 300;
const WOOD = GATHERERS.find((gatherer) => gatherer.good === GOOD_WOOD);

const bandY = (band: number): number => FIRST_ROW + band * BAND_ROWS;
const treeCell = (band: number) => ({ x: FLAG_X + TREE_DX, y: bandY(band) + WORK_ROW });

function sturdy(sim: Simulation, x: number, y: number, owner: number): Entity {
  const e = spawnSettlerDirect(sim, ARMED.shortSword, x, y, owner);
  const health = sim.world.mut(e, Health);
  health.hitpoints = HITPOINTS;
  health.max = HITPOINTS;
  return e;
}

function paced(sim: Simulation, e: Entity, pace: number): Entity {
  sim.world.add(e, ActionPace, { walk: pace, attack: pace, work: pace });
  return e;
}

function build(sim: Simulation): void {
  if (WOOD === undefined) throw new Error('action-pace: missing woodcutter');
  for (const [band, pace] of PACES.entries()) {
    const y = bandY(band);
    const racer = paced(sim, spawnSettlerDirect(sim, JOB_COLLECTOR, RACE_START_X, y, HUMAN_PLAYER), pace);
    const finish = cellAnchorNode(RACE_FINISH_X, y);
    sim.enqueueSetup({ kind: 'moveUnit', entity: racer, x: finish.hx, y: finish.hy });

    const target = sturdy(sim, DUEL_X + 1, y + DUEL_ROW, ENEMY_PLAYER);
    const stance = sim.world.mut(target, Stance);
    stance.mode = systems.MILITARY_MODE.IGNORE;
    stance.anchorCell = null;
    const striker = paced(sim, sturdy(sim, DUEL_X, y + DUEL_ROW, HUMAN_PLAYER), pace);
    sim.enqueueSetup({ kind: 'attackUnit', entity: striker, target });

    const tree = treeCell(band);
    placeResourceNode(sim, WOOD, tree.x, tree.y);
    const flag = placeFlag(sim, FLAG_X, y + WORK_ROW);
    const cutter = paced(
      sim,
      spawnSettlerDirect(sim, WOOD.job, FLAG_X + 1, y + WORK_ROW, HUMAN_PLAYER),
      pace,
    );
    sim.world.add(cutter, WorkFlag, { flag, radius: FLAG_RADIUS_NODES });
  }
}

/** The strokes landed on the band's tree; a tree already felled counts as more than any standing one. */
function chops(sim: Simulation, band: number): number {
  const cell = treeCell(band);
  const anchor = cellAnchorNode(cell.x, cell.y);
  for (const e of sim.world.query(Felling, Position)) {
    const pos = sim.world.get(e, Position);
    const at = nodeOfPosition(pos.x, pos.y);
    if (at.hx === anchor.hx && at.hy === anchor.hy) return sim.world.get(e, Felling).chops;
  }
  return Number.POSITIVE_INFINITY;
}

/** The band's one settler of `owner` in `job`, the flagged woodcutter left out. */
function settlerOfBand(sim: Simulation, band: number, who: SandboxPerson, owner: number): Entity {
  const top = cellAnchorNode(0, bandY(band)).hy;
  const below = cellAnchorNode(0, bandY(band + 1)).hy;
  for (const e of sim.world.query(Settler, Owner, Position)) {
    if (!isPlayedAs(sim, e, who) || sim.world.get(e, Owner).player !== owner) continue;
    if (sim.world.has(e, WorkFlag)) continue;
    const pos = sim.world.get(e, Position);
    const { hy } = nodeOfPosition(pos.x, pos.y);
    if (hy >= top && hy < below) return e;
  }
  throw new Error('action-pace: a band lost its settler');
}

/** Whether `measure` grows from each band to the next faster one. */
function fasterDoesMore(measure: (band: number) => number): boolean {
  const values = PACES.map((_, band) => measure(band));
  return values.every((v, i) => i === 0 || v > (values[i - 1] ?? v));
}

export const actionPaceScene: SceneDefinition = {
  id: 'action-pace',
  seed: 61,
  terrain: grassTerrain(WIDTH, FIRST_ROW + PACES.length * BAND_ROWS),
  build,
  progression: false,
  initialZoom: 0.8,
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'a faster walker has covered more ground',
      predicate: (sim) =>
        fasterDoesMore(
          (band) => sim.world.get(settlerOfBand(sim, band, JOB_COLLECTOR, HUMAN_PLAYER), Position).x,
        ),
    },
    {
      label: 'a faster striker has dealt more damage',
      predicate: (sim) =>
        fasterDoesMore((band) => {
          const target = settlerOfBand(sim, band, ARMED.shortSword, ENEMY_PLAYER);
          return HITPOINTS - sim.world.get(target, Health).hitpoints;
        }),
    },
    {
      label: 'a faster woodcutter has chopped more of its tree',
      predicate: (sim) => fasterDoesMore((band) => chops(sim, band)),
    },
  ],
};
