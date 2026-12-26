import type { RankedMatch } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { RankingContext } from '../context.js';
import { formatAge } from '../format.js';
import { nameOf } from '../player.js';
import { changeOf } from './change.js';
import { endingShort, sidesOf } from './words.js';

/** As many as the tallest window holds. */
const MOST = 20;

/** The last matches, a line each; a press on one opens it. */
export function recentCard(context: RankingContext) {
  const copy = messages().ranking;
  const element = node('section', 'network-hall__card network-own ranking-recent');
  const title = node('h2');
  const list = node('ul', 'ranking-recent__list');
  // Gives the list its height to round to whole lines (ranking.css).
  const frame = node('div');
  frame.append(list);
  const none = node('p', 'network-menu__muted', copy.empty.noMatches);
  element.append(title, frame, none);

  const lineOf = (match: RankedMatch, of: string | null): HTMLElement => {
    const sides = sidesOf(match);
    const names = node('span', 'ranking-recent__names');
    for (const player of sides.filter(({ id }) => id !== of)) {
      // An element of its own, or a name written from right to left would take it to its other end.
      if (names.childElementCount > 0) names.append(node('span', 'ranking-recent__dash', '–'));
      const won = of === null && player.id === match.winner;
      const name = node('bdi', won ? 'is-winner' : '', nameOf(player));
      name.title = nameOf(player);
      names.append(name);
      if (won) names.append(node('span', 'ranking-aside', copy.match.winner));
    }
    // The winner's, or the reader's own.
    const told = of === null ? sides[0] : sides.find(({ id }) => id === of);
    const when = node(
      'span',
      'ranking-recent__when',
      match.state === 'settled' ? formatAge(match.endedAt ?? match.startedAt) : endingShort(match),
    );
    const open = node('button', 'ranking-open');
    open.type = 'button';
    open.append(names, told === undefined ? node('span') : changeOf(told), when);
    open.addEventListener('click', () => context.go({ kind: 'match', id: match.id, known: match }));
    const line = node('li');
    line.append(open);
    return line;
  };

  return {
    element,
    /** `of` is whose matches they are, told from that player's side; null for everybody's. Not shown at all
     *  while there are none to know of. */
    show(name: string, matches: readonly RankedMatch[] | null, of: string | null): void {
      element.hidden = matches === null;
      if (matches === null) return;
      title.textContent = name;
      list.replaceChildren(...matches.slice(0, MOST).map((match) => lineOf(match, of)));
      list.scrollTop = 0;
      none.hidden = matches.length > 0;
      frame.hidden = matches.length === 0;
    },
  };
}
