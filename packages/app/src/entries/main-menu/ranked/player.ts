import type { RankedPlayer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';

/** A tick on a round seal: the name of an account, which nobody else can take. */
const SEAL =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.4 12.4 3.1 3.1 6.1-6.7"/></svg>';

/** The player's name, or what stands for a deleted account's. */
export const nameOf = ({ name }: Pick<RankedPlayer, 'name'>): string => name ?? messages().ranking.deleted;

/** The mark every account name carries. */
function verifiedMark(): HTMLElement {
  const { verified } = messages().ranking;
  const mark = node('span', 'ranking-mark');
  mark.innerHTML = SEAL;
  mark.title = verified;
  return mark;
}

function tag(text: string, className = '', hint = ''): HTMLElement {
  const element = node('span', `ranking-tag ${className}`.trimEnd(), text);
  element.title = hint;
  return element;
}

/** A name with its mark, and a tag where it is the reader's own. A long name gives way, the marks never
 *  do. */
export function playerLabel(player: RankedPlayer, viewer: string | null): HTMLElement {
  const copy = messages().ranking;
  const label = node('span', 'ranking-player');
  const name = node('bdi', 'ranking-player__name', nameOf(player));
  name.title = nameOf(player);
  label.append(name);
  if (player.name === null) label.classList.add('is-deleted');
  else label.append(verifiedMark());
  if (player.id === viewer) label.append(tag(copy.you, 'is-you'));
  return label;
}

/** {@link playerLabel} where the account itself is the subject: a banned one says so, unless it is deleted,
 *  which nobody plays under again. */
export function accountLabel(player: RankedPlayer, viewer: string | null): HTMLElement {
  const copy = messages().ranking;
  const label = playerLabel(player, viewer);
  if (player.banned && player.name !== null) label.append(tag(copy.banned, 'is-banned', copy.bannedHint));
  return label;
}

/** The places a finished season gives a badge for. */
export const BADGE_PLACES = 3;

/** The badge of a first to third place in a finished season: a coin, its metal by the place. */
export function placeBadge(place: number, season: string): HTMLElement {
  const coin = node('span', 'ranking-coin', String(place));
  coin.dataset.place = String(place);
  coin.title = formatMessage(messages().ranking.medal, { place, season });
  return coin;
}
