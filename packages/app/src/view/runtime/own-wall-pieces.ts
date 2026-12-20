import type { WallJoint } from '@open-northland/data';
import { entityById, indexesOf, nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import { ownerPlayerOf, placedPositionOf } from '@open-northland/world/game/snapshot/base';
import { idsGroupedBy } from '@open-northland/world/game/snapshot/id-index';
import type { LaidPiece } from '@open-northland/world-view/placement/wall-pieces';

/** The wall pieces of each seat, kept per change. A wall is a piece for as long as it stands, so only
 *  its presence and its owner place it; a stroke of work on it costs the index nothing. */
const PIECES_BY_OWNER = idsGroupedBy(
  (entity) =>
    (entity.components.Palisade as { piece?: unknown } | undefined)?.piece === true
      ? ownerPlayerOf(entity)
      : undefined,
  'wall pieces by owner',
  { presence: ['Palisade'], values: ['Owner'] },
);

/** `owner`'s wall pieces, standing or still sites, with the joints of the record each stands as. */
export function ownWallPieces(
  snapshot: WorldSnapshot,
  owner: number,
  jointsOf: ReadonlyMap<number, readonly WallJoint[]>,
): LaidPiece[] {
  const pieces: LaidPiece[] = [];
  for (const id of indexesOf(snapshot).get(PIECES_BY_OWNER).get(owner) ?? []) {
    const entity = entityById(snapshot, id);
    const gfxIndex = (entity?.components.Palisade as { gfxIndex?: unknown } | undefined)?.gfxIndex;
    const joints = typeof gfxIndex === 'number' ? jointsOf.get(gfxIndex) : undefined;
    const at = entity === undefined ? undefined : placedPositionOf(entity);
    if (joints === undefined || at === undefined) continue;
    const { hx, hy } = nodeOfPosition(at.x, at.y);
    pieces.push({ col: hx, row: hy, joints });
  }
  return pieces;
}
