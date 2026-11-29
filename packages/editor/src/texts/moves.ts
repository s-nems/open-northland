import {
  type BriefingViewTarget,
  callbackView,
  type HypertextBlock,
  viewCallback,
} from '@open-northland/data';
import type { MapContent } from '../model/index.js';
import { type BlockAt, changedAt, inserted, relaid } from './blocks.js';
import type { TextEdit } from './edit.js';

const sameArgs = (a: readonly number[], b: readonly number[]): boolean => a.every((n, at) => n === b[at]);

/**
 * The map with the move of the game's view at `where` of a converted page moving it to `target`, or
 * with a new move to it before the block at `where` for `adds`. A converted page holds a move as the
 * original pages do, a callback the book runs as the page is read; the edit writes it in every
 * language laid out like the lead. An editor page holds no move, so it gets none: null there, and
 * without the page or such a move.
 */
export function setBlockMove(
  map: MapContent,
  where: BlockAt,
  target: BriefingViewTarget,
  adds: boolean,
): TextEdit | null {
  const args = viewCallback(target);
  const made: HypertextBlock = { kind: 'callback', args };
  return relaid(map, where, 'pageMove', {
    layout: () => null,
    converted: (blocks) =>
      adds
        ? inserted<HypertextBlock>(blocks, where.at, made)
        : changedAt(blocks, where.at, (held) => {
            if (held.kind !== 'callback' || callbackView(held.args) === null) return null;
            return sameArgs(held.args, args) ? held : made;
          }),
  });
}
