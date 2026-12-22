import { footprintCellDx, joinedAnchor } from '@open-northland/data';
import { ownerOf, Palisade, Position } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { ScriptLandscapeType, TerrainGraph } from '../../nav/terrain/index.js';
import { landscapeTypes } from '../landscape/view.js';
import { canonicalById, NodeBuckets } from '../spatial/nodes.js';

/** A wall laid one piece at a time, joined end to end, rather than a post of a line. */
export function isWallPiece(type: ScriptLandscapeType | undefined): boolean {
  return type?.wall?.joints !== undefined;
}

/** What one body node of a wall piece may stand over when it joins another piece of its owner. */
interface JoinedWallAllowance {
  readonly x: number;
  readonly y: number;
  readonly obstacle: number;
  readonly walls: number;
}

const piecesOf = new WeakMap<TerrainGraph, readonly ScriptLandscapeType[]>();

/** Every piece row of the map catalog, in catalog order. */
function wallPieceTypes(terrain: TerrainGraph): readonly ScriptLandscapeType[] {
  let pieces = piecesOf.get(terrain);
  if (pieces === undefined) {
    pieces = [...landscapeTypes(terrain).values()].filter(isWallPiece);
    piecesOf.set(terrain, pieces);
  }
  return pieces;
}

/**
 * The wall stamps a piece of `type` may stand over when laid for `owner`, by anchor: the bodies of the
 * owner's pieces, standing or still sites, that one of its joints meets. Source basis: the pictures of
 * two joined pieces overlap at the joint, and so do the nodes their records block, by one to three.
 * Any other wall under the piece still refuses it, so a second piece never lands on a taken joint.
 */
export function joinedPieceAllowance(
  world: World,
  terrain: TerrainGraph,
  type: ScriptLandscapeType,
  owner: number | undefined,
): (x: number, y: number) => ((slot: number) => JoinedWallAllowance | undefined) | undefined {
  const joints = type.wall?.joints;
  if (joints === undefined) return () => undefined;
  let byNode: NodeBuckets | undefined;
  return (x, y) => {
    byNode ??= new NodeBuckets(world, canonicalById(world.query(Palisade, Position)));
    const joined = new Set<Entity>();
    for (const own of joints) {
      for (const piece of wallPieceTypes(terrain)) {
        for (const other of piece.wall?.joints ?? []) {
          const anchor = joinedAnchor(x, y, own, other);
          if (anchor === undefined) continue;
          for (const e of byNode.at(anchor.hx, anchor.hy)) {
            if (world.get(e, Palisade).gfxIndex === piece.typeId && ownerOf(world, e) === owner)
              joined.add(e);
          }
        }
      }
    }
    if (joined.size === 0) return undefined;
    const stamps = new Map<number, number>();
    for (const e of joined) {
      const at = world.get(e, Position);
      const node = nodeOfPosition(at.x, at.y);
      for (const cell of world.get(e, Palisade).placementWalk) {
        const slot = (node.hy + cell.dy) * terrain.width + node.hx + footprintCellDx(node.hy, cell);
        stamps.set(slot, (stamps.get(slot) ?? 0) + 1);
      }
    }
    return (slot) => {
      const walls = stamps.get(slot);
      return walls === undefined
        ? undefined
        : { x: slot % terrain.width, y: Math.floor(slot / terrain.width), obstacle: 0, walls };
    };
  };
}
