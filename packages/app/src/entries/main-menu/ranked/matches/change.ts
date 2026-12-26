import type { RankedMatchPlayer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { formatChange, formatSigned } from '../format.js';

type Change = Pick<RankedMatchPlayer, 'before' | 'after' | 'bonus'>;

/** What of the change came whatever the result; null without any. */
export function bonusOf({ bonus }: Change): string | null {
  if (bonus === null || bonus === 0) return null;
  return formatMessage(messages().ranking.match.bonus, { points: formatSigned(bonus) });
}

/** The change of a player's points with its sign; empty where the match moved none. */
export function changeOf(change: Change): HTMLElement {
  const { before, after } = change;
  if (before === null || after === null) return node('span', 'ranking-change');
  const way = after > before ? 'is-gain' : after < before ? 'is-loss' : '';
  const element = node('span', `ranking-change ${way}`.trimEnd(), formatChange(before, after));
  element.title = bonusOf(change) ?? '';
  return element;
}
