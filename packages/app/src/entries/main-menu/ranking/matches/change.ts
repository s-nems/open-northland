import type { RankedMatchPlayer } from '@open-northland/data';
import { bonusText } from '../../../../hud/ranked/words.js';
import { node } from '../../dom.js';
import { formatChange } from '../format.js';

type Change = Pick<RankedMatchPlayer, 'before' | 'after' | 'bonus'>;

/** The change of a player's points with its sign; null where the match moved none. */
export function changeOf({ before, after, bonus }: Change): HTMLElement | null {
  if (before === null || after === null) return null;
  const way = after > before ? ' network-ok' : after < before ? ' network-bad' : '';
  const element = node('span', `ranking-change${way}`, formatChange(before, after));
  element.title = bonusText(bonus) ?? '';
  return element;
}
