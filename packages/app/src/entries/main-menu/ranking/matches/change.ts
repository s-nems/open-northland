import type { RankedMatchPlayer } from '@open-northland/data';
import { bonusText } from '../../../../hud/ranked/words.js';
import { node } from '../../dom.js';
import { formatChange } from '../format.js';

type Change = Pick<RankedMatchPlayer, 'before' | 'after' | 'bonus'>;

/** The change of a player's points with its sign; empty where the match moved none. */
export function changeOf({ before, after, bonus }: Change): HTMLElement {
  if (before === null || after === null) return node('span', 'ranking-change');
  const way = after > before ? 'is-gain' : after < before ? 'is-loss' : '';
  const element = node('span', `ranking-change ${way}`.trimEnd(), formatChange(before, after));
  element.title = bonusText(bonus) ?? '';
  return element;
}
