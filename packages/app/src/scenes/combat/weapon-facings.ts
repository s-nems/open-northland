import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import type { HalfCellNode, Simulation } from '@open-northland/sim';
import { cellAnchorNode, components, nodeOfPosition, systems } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, type SandboxPerson, spawnSettlerAtNode } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const { Health, Owner, Position, Settler, Stance, WalkFacing } = components;
const { E, SE, SW, W, NW, NE, N, S } = components.WALK_DIRECTION;

/** One row of lanes per weapon class, fists to longbow. */
const SOLDIERS: readonly SandboxPerson[] = [
  JOB_SOLDIER,
  ARMED.ironSpear,
  ARMED.shortSword,
  ARMED.longSword,
  ARMED.shortBow,
  ARMED.longBow,
] as const;
const BOWMEN: readonly SandboxPerson[] = [ARMED.shortBow, ARMED.longBow];
/** The weapons that strike one node out; the rest of the melee reach two. */
const SHORT_REACH: readonly SandboxPerson[] = [JOB_SOLDIER, ARMED.shortSword];

interface NodeStep {
  readonly hx: number;
  readonly hy: number;
  /** One node down or up is a hex neighbour on the east side only from an odd node row. */
  readonly fromOddRow?: true;
}

/**
 * One column of lanes per heading, as the half-cell node step from attacker to target, one node and two
 * nodes of reach. A node is 34 px across and 19 px down, and an odd row sits 17 px east, so (1, 2) is
 * south-east and (0, 2) straight south. No neighbour lies straight north or south: one row away is
 * always a quarter column east or west, so a one-node weapon has no lane on those two headings.
 */
const HEADINGS: readonly { facing: number; near: NodeStep | null; far: NodeStep }[] = [
  { facing: E, near: { hx: 1, hy: 0 }, far: { hx: 2, hy: 0 } },
  { facing: SE, near: { hx: 1, hy: 1, fromOddRow: true }, far: { hx: 1, hy: 2 } },
  { facing: S, near: null, far: { hx: 0, hy: 2 } },
  { facing: SW, near: { hx: -1, hy: 1 }, far: { hx: -1, hy: 2 } },
  { facing: W, near: { hx: -1, hy: 0 }, far: { hx: -2, hy: 0 } },
  { facing: NW, near: { hx: -1, hy: -1 }, far: { hx: -1, hy: -2 } },
  { facing: N, near: null, far: { hx: 0, hy: -2 } },
  { facing: NE, near: { hx: 1, hy: -1, fromOddRow: true }, far: { hx: 1, hy: -2 } },
];

/** An archer shoots from twice the long step, inside the short bow's reach. */
const RANGED_STEPS = 2;
/** Lane spacing in cells, wide enough that no attacker prefers a neighbouring lane's target. */
const LANE_COLUMNS = 10;
const LANE_ROWS = 14;
const MARGIN = 6;
const MAP_W = MARGIN * 2 + LANE_COLUMNS * HEADINGS.length;
const MAP_H = MARGIN * 2 + LANE_ROWS * SOLDIERS.length;
/** Both sides outlast the run: a struck target swings back, and the scene shows the attackers' motion. */
const HITPOINTS = 100_000;

interface Lane {
  readonly facing: number;
  readonly who: SandboxPerson;
  readonly attacker: HalfCellNode;
  readonly target: HalfCellNode;
}

const LANES: readonly Lane[] = SOLDIERS.flatMap((who, row) =>
  HEADINGS.flatMap(({ facing, near, far }, column): Lane[] => {
    const anchor = cellAnchorNode(MARGIN + column * LANE_COLUMNS, MARGIN + row * LANE_ROWS);
    const step = SHORT_REACH.includes(who) ? near : far;
    if (step === null) return [];
    const steps = BOWMEN.includes(who) ? RANGED_STEPS : 1;
    const attacker = { hx: anchor.hx, hy: anchor.hy + (step.fromOddRow === true ? 1 : 0) };
    const target = { hx: attacker.hx + step.hx * steps, hy: attacker.hy + step.hy * steps };
    return [{ facing, who, attacker, target }];
  }),
);

function spawnSturdy(sim: Simulation, who: SandboxPerson, node: HalfCellNode, owner: number) {
  const e = spawnSettlerAtNode(sim, who, node, owner);
  const health = sim.world.mut(e, Health);
  health.hitpoints = HITPOINTS;
  health.max = HITPOINTS;
  return e;
}

function build(sim: Simulation): void {
  for (const lane of LANES) {
    const target = spawnSturdy(sim, ARMED.shortSword, lane.target, ENEMY_PLAYER);
    const stance = sim.world.mut(target, Stance);
    stance.mode = systems.MILITARY_MODE.IGNORE;
    stance.anchorCell = null;
    const attacker = spawnSturdy(sim, lane.who, lane.attacker, HUMAN_PLAYER);
    sim.enqueueSetup({ kind: 'attackUnit', entity: attacker, target });
  }
}

/** Every lane's attacker still on its own node, facing its target. */
function everyLaneFacesItsTarget(sim: Simulation): boolean {
  const facingByNode = new Map<string, number | undefined>();
  for (const e of sim.world.query(Settler, Owner, Position)) {
    if (sim.world.get(e, Owner).player !== HUMAN_PLAYER) continue;
    const p = sim.world.get(e, Position);
    const node = nodeOfPosition(p.x, p.y);
    facingByNode.set(`${node.hx},${node.hy}`, sim.world.tryGet(e, WalkFacing)?.direction);
  }
  return LANES.every((lane) => facingByNode.get(`${lane.attacker.hx},${lane.attacker.hy}`) === lane.facing);
}

export const weaponFacingsScene: SceneDefinition = {
  id: 'weapon-facings',
  seed: 43,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: 120,
  initialZoom: 1.1,
  checks: [
    {
      label: 'every weapon class swings at its target from its own spot along each heading its reach allows',
      predicate: everyLaneFacesItsTarget,
    },
  ],
};
