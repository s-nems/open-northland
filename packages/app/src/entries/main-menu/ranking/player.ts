import type { RankedPlayer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';

/** A tick on a round seal: the name of an account, which nobody else can take. */
const SEAL =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="m7.4 12.4 3.1 3.1 6.1-6.7"/></svg>';

/** The player's name, or what stands for a deleted account's. */
export const nameOf = ({ name }: Pick<RankedPlayer, 'name'>): string => name ?? messages().ranking.deleted;

/** About the longest name that fits a line of a duel's side in its full size. */
const SHORT_NAME = 13;
/** Whether a side of a duel writes the name smaller. One in wide letters then still takes two lines. */
export const isLongName = (name: string): boolean => name.length > SHORT_NAME;

/** The mark of an account's name, for a place where other names stand as well. */
export function verifiedMark(): HTMLElement {
  const { verified } = messages().ranking;
  const mark = node('span', 'ranking-mark');
  mark.innerHTML = SEAL;
  mark.title = verified;
  return mark;
}

function tag(text: string, className: string, hint = ''): HTMLElement {
  const element = node('span', `ranking-tag ${className}`, text);
  element.title = hint;
  return element;
}

/** A name, `marks` after it, and a tag where it is the reader's own. A long name gives way, the marks never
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
  if (player.id === viewer) label.append(tag(messages().ranking.you, 'is-you'));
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
