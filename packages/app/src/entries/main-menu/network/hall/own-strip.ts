import { formatMessage, messages } from '@open-northland/i18n';
import type { PlayerFlag } from '@open-northland/net-protocol';
import { node, textButton } from '../../dom.js';
import { formatDay, formatPoints, formatRecord } from '../../ranking/format.js';
import { nickWithFlag } from '../flags/catalog.js';
import { withIcon } from '../icons.js';
import type { HallRoom } from './model.js';
import type { HallDeps } from './types.js';

interface OwnStripDeps extends Pick<HallDeps, 'play' | 'create' | 'openProfile'> {
  /** The player who waits for a ranked game, null while nobody does. */
  readonly rival: () => HallRoom | null;
  readonly flagOf: (nick: string) => PlayerFlag | undefined;
  readonly enter: (room: HallRoom) => void;
}

/** Where the player stands in the season, and the way into a ranked game: against whoever waits for one, else in a
 *  room of their own. What keeps ranked games shut is said here and nowhere else in the lobby. */
export function ownStrip({ play, create, openProfile, rival, flagOf, enter }: OwnStripDeps) {
  const copy = messages().networkRanked;
  const element = node('section', 'menu-panel network-own');
  const facts = node('div', 'network-own__facts');
  const status = node('p', 'network-warn');
  status.setAttribute('role', 'status');
  const waits = node('span', 'network-own__waits network-muted');
  const go = withIcon(
    textButton('main-menu__ghost', copy.own.play, () => {
      const waiting = rival();
      if (waiting === null) create(true);
      else enter(waiting);
    }),
    'swords',
  );
  const end = node('div', 'network-own__end');
  end.append(waits, go);
  element.append(facts, status, end);
  let enabled = false;
  /** What the facts say, which stay as they are while it is the same. */
  let told = '';

  /** A figure over what it is. */
  const figure = (value: string, name: string, className = ''): HTMLElement => {
    const box = node('div', 'network-own__figure');
    box.append(node('strong', className, value), node('span', '', name));
    return box;
  };
  function update(): void {
    const { own, config } = play;
    const now = play.status();
    // Nobody without an account is told of points, nor on a server that has none.
    element.hidden = now === 'notHere' || own === null;
    const shut = now === 'closed' || now === 'unreachable' ? copy.status[now] : '';
    status.textContent = shut;
    status.hidden = shut === '';
    end.hidden = shut !== '';
    go.disabled = !enabled || now !== 'open';
    const waiting = now === 'open' ? rival() : null;
    const [nick] = waiting?.room.members ?? [];
    waits.hidden = nick === undefined;
    if (nick !== undefined) {
      const [before = '', after = ''] = copy.own.waits.split('{nick}');
      waits.replaceChildren(before, nickWithFlag('bdi', '', nick, flagOf(nick)), after);
    }
    const season = config?.season ?? null;
    const standing = own?.standing ?? null;
    const telling = JSON.stringify([season, own]);
    if (telling === told) return;
    told = telling;
    const about =
      season === null
        ? []
        : [
            figure(
              season.name,
              formatMessage(messages().ranking.since, { date: formatDay(season.startsAt) }),
            ),
          ];
    if (own == null) facts.replaceChildren(...about);
    else if (standing === null) facts.replaceChildren(...about, node('p', 'network-muted', copy.own.fresh));
    else {
      const { columns } = messages().ranking;
      const place = textButton('network-own__place', '', () => openProfile({ account: own.account }));
      place.append(figure(String(standing.place), columns.place, 'is-place'));
      place.title = formatMessage(copy.room.profileOf, { nick: own.name });
      facts.replaceChildren(
        place,
        figure(formatPoints(standing.rating), columns.points),
        figure(formatRecord(standing.won, standing.lost), columns.record),
        ...about,
      );
    }
  }
  return {
    element,
    update,
    enable(on: boolean): void {
      enabled = on;
      update();
    },
  };
}
