import type { ConvertedBlock, GroupId } from '@open-northland/data/map-format';
import type { MapContent } from '../model/index.js';
import { type BlockAt, changedAt, inserted, relaid } from './blocks.js';
import type { TextEdit } from './edit.js';

/** Where a converted page's move takes the game's view: to a node, or to the mean place of a group of
 *  people, vehicles or buildings. */
export type MoveTarget =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: 'group'; readonly group: GroupId };

type MoveBlock = Extract<ConvertedBlock, { kind: 'lookAt' | 'lookAtGroup' }>;

function moveBlock(target: MoveTarget): MoveBlock {
  return target.kind === 'node'
    ? { kind: 'lookAt', hx: target.hx, hy: target.hy }
    : { kind: 'lookAtGroup', group: target.group };
}

const sameMove = (a: MoveBlock, b: MoveBlock): boolean =>
  a.kind === 'lookAt'
    ? b.kind === 'lookAt' && a.hx === b.hx && a.hy === b.hy
    : b.kind === a.kind && a.group === b.group;

/** The move of the game's view block `block` makes, or null for any other block. */
export function moveOf(block: ConvertedBlock | undefined): MoveTarget | null {
  if (block?.kind === 'lookAt') return { kind: 'node', hx: block.hx, hy: block.hy };
  return block?.kind === 'lookAtGroup' ? { kind: 'group', group: block.group } : null;
}

/**
 * The map with the move of the game's view at `where` of a converted page moving it to `target`, or
 * with a new move to it before the block at `where` for `adds`; the edit writes it in every language
 * laid out like the lead. An editor page holds no move, so it gets none: null there, and without the
 * page or such a move.
 */
export function setBlockMove(
  map: MapContent,
  where: BlockAt,
  target: MoveTarget,
  adds: boolean,
): TextEdit | null {
  const made = moveBlock(target);
  return relaid(map, where, 'pageMove', {
    layout: () => null,
    converted: (blocks) =>
      adds
        ? inserted<ConvertedBlock>(blocks, where.at, made)
        : changedAt(blocks, where.at, (held) => {
            if (held.kind !== 'lookAt' && held.kind !== 'lookAtGroup') return null;
            return sameMove(held, made) ? held : made;
          }),
  });
}
