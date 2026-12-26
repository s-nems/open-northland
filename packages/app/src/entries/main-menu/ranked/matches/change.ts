import type { RankedMatchPlayer } from '@open-northland/data';
import { node } from '../../dom.js';
import { formatChange } from '../format.js';

/** The change of a player's points with its sign; empty where the match moved none. */
export function changeOf({ before, after }: Pick<RankedMatchPlayer, 'before' | 'after'>): HTMLElement {
  if (before === null || after === null) return node('span', 'ranking-change');
  const way = after > before ? 'is-gain' : after < before ? 'is-loss' : '';
  return node('span', `ranking-change ${way}`.trimEnd(), formatChange(before, after));
}
