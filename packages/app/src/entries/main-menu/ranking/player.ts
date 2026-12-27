import type { RankedPlayer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';

/** The player's name, or what stands for a deleted account's. */
export const nameOf = ({ name }: Pick<RankedPlayer, 'name'>): string => name ?? messages().ranking.deleted;

/** A name, `marks` after it, and a badge where it is the reader's own. A long name gives way, the marks never
 *  do. */
export function playerLabel(
  player: RankedPlayer,
  viewer: string | null,
  ...marks: readonly HTMLElement[]
): HTMLElement {
  const label = node('span', `ranking-player${player.name === null ? ' is-deleted' : ''}`);
  const name = node('bdi', 'ranking-player__name', nameOf(player));
  name.title = nameOf(player);
  label.append(name, ...marks);
  if (player.id === viewer) label.append(node('span', 'network-badge is-round', messages().ranking.you));
  return label;
}

/** {@link playerLabel} where the account itself is the subject: a banned one says so, unless it is deleted,
 *  which nobody plays under again. */
export function accountLabel(player: RankedPlayer, viewer: string | null): HTMLElement {
  const copy = messages().ranking;
  const label = playerLabel(player, viewer);
  if (player.banned && player.name !== null) {
    const banned = node('span', 'network-badge is-round ranking-banned', copy.banned);
    banned.title = copy.bannedHint;
    label.append(banned);
  }
  return label;
}

const MEDALS = ['gold', 'silver', 'bronze'] as const;

/** A place in a season's table: the first three as a medal, the others as a number. */
export function placeMark(place: number, season: string): HTMLElement {
  const mark = node('span', 'ranking-place', String(place));
  const medal = MEDALS[place - 1];
  if (medal !== undefined) {
    mark.dataset.medal = medal;
    mark.title = formatMessage(messages().ranking.medal, { place, season });
  }
  return mark;
}
