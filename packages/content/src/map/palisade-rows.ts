import {
  fullStateBlockAreaCells,
  type LandscapeBlockArea,
  type WallFamily,
  type WallMaterial,
  wallFamilyOf,
} from '@open-northland/data';
import type { ContentIr, LandscapeTypeRow } from '../ir/rows.js';
import { groundGoodByObjectName } from './resources.js';

export { CLOSED_GATE_LOGIC_ID, OPEN_GATE_LOGIC_ID, WALL_LOGIC_ID } from '@open-northland/data';

/**
 * `transition` tuple fields: the event it answers and the valency it adds. Readable basis: every wall row
 * lists `transition 9 <type> 2 <step> 0`, one step per builder strike, and `transition 10 <type> 2 -1 0`,
 * one lost point per hit.
 */
const TRANSITION_EVENT = 0;
const TRANSITION_VALENCY_STEP = 3;
const BUILD_STRIKE_EVENT = 9;

/** A wall-family logic row a player may own, hit and mend, on its data's valency scale. */
export interface PlayerWallRow extends WallFamily {
  readonly logicId: string;
  readonly maxValency: number;
  /** Valency one builder strike adds. */
  readonly repairValency: number;
}

/**
 * Wall-family rows by logic type, keeping only those flagged `playeridallowed` with a positive valency and
 * build-strike step. Every wall join reads walls through this one map, so a row either becomes a live wall
 * everywhere or stays scenery everywhere.
 */
export function playerWallRows(ir: ContentIr | null): ReadonlyMap<number, PlayerWallRow> {
  const out = new Map<number, PlayerWallRow>();
  for (const row of ir?.landscape ?? []) {
    const wall = playerWallRow(row);
    if (wall !== undefined && row.typeId !== undefined) out.set(row.typeId, wall);
  }
  return out;
}

export function playerWallRow(
  row: Pick<LandscapeTypeRow, 'id' | 'maxValency' | 'playerIdAllowed' | 'transitions'>,
): PlayerWallRow | undefined {
  const family = wallFamilyOf(row.id);
  if (row.id === undefined || family === undefined || row.playerIdAllowed !== true) return undefined;
  const maxValency = row.maxValency ?? 0;
  const repairValency =
    row.transitions?.find((t) => t[TRANSITION_EVENT] === BUILD_STRIKE_EVENT)?.[TRANSITION_VALENCY_STEP] ?? 0;
  if (maxValency <= 0 || repairValency <= 0) return undefined;
  return { ...family, logicId: row.id, maxValency, repairValency };
}

/** A wooden post: the wall row a line of one-node segments is raised from. */
export function isWallPost(wall: WallFamily | undefined): boolean {
  return wall?.role === 'wall' && wall.material === 'wood';
}

/** The edit names of the wall graphics a player raises as a line, one post a node: the wooden wall rows.
 *  A gate is no line: the game cuts it into a finished run. A stone piece is placed one at a time. */
export function wallPostNames(ir: ContentIr | null): ReadonlySet<string> {
  const walls = playerWallRows(ir);
  return new Set(
    (ir?.landscapeGfx ?? []).flatMap((gfx) =>
      gfx.editName !== undefined && isWallPost(walls.get(gfx.logicType)) ? [gfx.editName] : [],
    ),
  );
}

/**
 * The edit names of the landscape graphics a wall stands over, taking them off its node, as the game
 * clears the ground under a wall: each whose record blocks no walking, as grass, flowers, a bush or a
 * mushroom. What blocks walking, as a tree, a stone, a deposit or a chest, refuses the wall. A good's pile
 * stays out: the game pushes loose goods aside rather than razing them, and a node holds one object.
 */
export function wallCoverNames(ir: ContentIr | null): ReadonlySet<string> {
  const piles = ir === null ? new Map<string, string>() : groundGoodByObjectName(ir);
  return new Set(
    (ir?.landscapeGfx ?? []).flatMap((gfx) =>
      gfx.editName !== undefined && (gfx.walkBlockAreas ?? []).length === 0 && !piles.has(gfx.editName)
        ? [gfx.editName]
        : [],
    ),
  );
}

/** A gate graphic's paired state by edit name: `<name>` closed, `<name>_open` open. */
export function gateCounterpartName(wall: WallFamily, editName: string): string | undefined {
  if (wall.role === 'gateClosed') return `${editName}_open`;
  if (wall.role === 'gateOpen') return editName.replace(/_open$/, '');
  return undefined;
}

/**
 * What one piece of a wall costs to raise, in goods by slug. Original behavior for wood: a post costs one
 * wood, and a gate is cut into a finished run for nothing. Project rule for stone: each piece is ordered
 * on its own, a wall for stone alone and a gate, the shorter-lived piece, for stone and the iron of its
 * doors.
 */
export function wallConstructionBill(
  wall: WallFamily,
): readonly { readonly goodId: string; readonly amount: number }[] {
  if (wall.material === 'wood') return [{ goodId: 'wood', amount: 1 }];
  return wall.role === 'wall'
    ? [{ goodId: 'stone', amount: STONE_WALL_STONE }]
    : [
        { goodId: 'stone', amount: STONE_GATE_STONE },
        { goodId: 'iron', amount: STONE_GATE_IRON },
      ];
}

const STONE_WALL_STONE = 4;
const STONE_GATE_STONE = 2;
const STONE_GATE_IRON = 2;

/** The materials of the player wall rows the content holds. */
export function wallMaterials(ir: ContentIr | null): ReadonlySet<WallMaterial> {
  return new Set([...playerWallRows(ir).values()].map((wall) => wall.material));
}

/**
 * Project rule: a one-cell post holds one and a half of its row's pools. Measured in this engine: archers
 * all shoot the first wall on their route, so a one-pool post held them well under half as long as a gate.
 */
export const POST_STRENGTH = 1.5;

/**
 * How many times a wall graphic holds its row's valency and repair step: once per cell its closed body
 * blocks, and never less than {@link POST_STRENGTH}. Source basis: every wall and gate row holds one
 * `maximumValency` pool. Project rule: a gate holds one pool per closed cell, since measured in this
 * engine a one-pool gate fell three to four times faster than a post to the larger squad its longer face
 * admits.
 */
export function wallStrengthScale(closedWalk: readonly Readonly<LandscapeBlockArea>[] | undefined): number {
  return Math.max(POST_STRENGTH, fullStateBlockAreaCells(closedWalk).length);
}

/** Project rule: a wall holds this many hitpoints per valency point, and every blow takes its whole house
 *  column off that pool. */
export const WALL_HITPOINTS_PER_VALENCY = 100;

/** A wall graphic's authored valency `level` as hitpoints, scaled like its pool. */
export function wallLevelHitpoints(level: number, scale: number): number {
  return Math.round(level * scale) * WALL_HITPOINTS_PER_VALENCY;
}

/**
 * A wall row's pool and repair step times `scale`, in hitpoints. The step rounds up so mending a post never
 * slows; both round on the valency scale first, so the strikes to raise or mend a wall stay its valency's.
 */
export function scaledWallRules(
  rules: { readonly maxValency: number; readonly repairValency: number },
  scale: number,
): { readonly maxHitpoints: number; readonly repairPerStrike: number } {
  return {
    maxHitpoints: wallLevelHitpoints(rules.maxValency, scale),
    repairPerStrike: Math.ceil(rules.repairValency * scale) * WALL_HITPOINTS_PER_VALENCY,
  };
}

/**
 * Project rule: every stone piece holds this many of its row's pools, whatever its line or shape. Counted
 * by blocked cells, a piece of the steeper line would hold barely half the pool of one on the level line,
 * though both close the same stretch of wall. With the stone wall row's valency of 150 a piece holds
 * 225,000 hitpoints, over twice the six or seven posts a palisade needs along it, and with the gate
 * row's 100 a stone gate holds 150,000, three palisade gates.
 */
export const STONE_PIECE_STRENGTH = 15;

/** The strength scale of every player wall graphic by gfx index: {@link wallStrengthScale} for wood,
 *  where an open gate reads its closed pair, and {@link STONE_PIECE_STRENGTH} for stone. */
export function wallStrengthScales(ir: ContentIr | null): ReadonlyMap<number, number> {
  const walls = playerWallRows(ir);
  const rows = (ir?.landscapeGfx ?? []).filter((g) => walls.has(g.logicType));
  const byName = new Map(rows.flatMap((g) => (g.editName === undefined ? [] : [[g.editName, g] as const])));
  const out = new Map<number, number>();
  for (const g of rows) {
    const wall = walls.get(g.logicType);
    const pairName =
      wall?.role === 'gateOpen' && g.editName !== undefined
        ? gateCounterpartName(wall, g.editName)
        : undefined;
    const closed = (pairName === undefined ? undefined : byName.get(pairName)) ?? g;
    out.set(
      g.index,
      wall?.material === 'stone' ? STONE_PIECE_STRENGTH : wallStrengthScale(closed.walkBlockAreas),
    );
  }
  return out;
}
