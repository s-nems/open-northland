import { RANKED_START_RATING } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { isolated } from '../../../../hud/ranked/words.js';
import { node } from '../../dom.js';
import { formatPoints, formatRecord } from '../../ranked/format.js';
import { button } from '../parts.js';
import type { RankedPlay } from './play.js';

interface OwnCardDeps {
  readonly play: Pick<RankedPlay, 'status' | 'config' | 'own'>;
  readonly signIn: () => void;
  readonly openProfile: (account: string) => void;
}

/** The player's own place in the season, or the way to get one. What keeps ranked games shut is said here
 *  and nowhere else in the hall. */
export function ownRankingCard({ play, signIn, openProfile }: OwnCardDeps) {
  const copy = messages().networkRanked;
  const element = node('section', 'network-hall__card network-own');
  const season = node('span', 'network-own__season');
  const head = node('header', 'network-own__head');
  head.append(node('h2', '', copy.own.title), season);
  const status = node('p', 'network-own__status');
  status.setAttribute('role', 'status');
  const signedOut = node('div', 'network-own__line');
  signedOut.append(node('p', '', copy.own.signedOut), button(messages().account.signIn, signIn));
  const signedIn = node('div', 'network-own__line');
  const points = node('strong', 'network-own__points');
  const name = node('bdi');
  const profile = node('button', 'network-link network-own__name');
  profile.type = 'button';
  profile.append(name);
  const place = node('p', 'network-menu__muted');
  const who = node('div', 'network-own__who');
  who.append(profile, place);
  signedIn.append(who, points);
  let account: string | null = null;
  profile.addEventListener('click', () => {
    if (account !== null) openProfile(account);
  });
  element.append(head, signedOut, signedIn, status);
  return {
    element,
    update(): void {
      const { own, config } = play;
      const now = play.status();
      season.textContent = config?.season == null ? '' : isolated(config.season.name);
      const shut = now === 'open' || now === 'asking' ? '' : copy.status[now];
      status.textContent = shut;
      status.hidden = shut === '';
      // Where there is nothing to play, or nothing known of it yet, nobody is asked to sign in for it.
      signedOut.hidden = own !== null || now !== 'open';
      signedIn.hidden = own == null;
      if (own == null) return;
      account = own.account;
      name.textContent = own.name;
      profile.title = formatMessage(copy.room.profileOf, { nick: own.name });
      points.textContent = formatMessage(copy.points, {
        points: formatPoints(own.standing?.rating ?? RANKED_START_RATING),
      });
      place.textContent =
        own.standing === null
          ? copy.own.fresh
          : [
              formatMessage(copy.own.place, { place: own.standing.place }),
              formatMessage(copy.own.record, { record: formatRecord(own.standing.won, own.standing.lost) }),
            ].join(' · ');
    },
  };
}
