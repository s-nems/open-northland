import { formatMessage, messages } from '@open-northland/i18n';
import type { RankedPhase, RankedPlayerView, RankedStake } from '@open-northland/net-protocol';
import { node } from '../../../dom.js';
import { formatPoints, formatRecord, formatShare } from '../../../ranked/format.js';
import { playerLabel } from '../../../ranked/player.js';
import { button } from '../../room/controls.js';
import { stakesText } from './model.js';

/** One player's side of the room: who it is, as facts, and what the match would change for them. */
export function playerCard(own: boolean, openProfile: (account: string) => void) {
  const copy = messages().networkRanked;
  const ordinary = messages().networkRoom;
  const root = node('section', `network-room__card network-player${own ? ' is-own' : ''}`);
  const name = node('h3', 'network-player__name');
  const readiness = node('p', 'network-room__readiness');
  readiness.setAttribute('role', 'status');
  const head = node('header', 'network-player__head');
  head.append(name, readiness);
  const points = node('strong', 'network-player__points');
  const record = node('span');
  const standing = node('p', 'network-player__standing');
  standing.append(points, record);
  const exits = node('p', 'network-room__muted');
  exits.title = copy.room.earlyExitsHint;
  const stakes = node('p', 'network-player__stakes');
  const repeated = node('p', 'network-room__muted');
  const nations = node('p', 'network-room__muted');
  let account: string | null = null;
  const profile = button(copy.room.profile, () => {
    if (account !== null) openProfile(account);
  });
  profile.classList.add('network-player__profile');
  const facts = node('div', 'network-player__facts');
  facts.append(standing, stakes, repeated, exits, nations);
  const about = node('div', 'network-player__about');
  about.append(facts, profile);
  root.append(head, about);
  let named = '';
  return {
    root,
    /** `share` is what the stake is of a full match's points. */
    update(player: RankedPlayerView, phase: RankedPhase, stake: RankedStake | null, share = 1): void {
      // While maps are struck and drawn the players are not what the screen is about.
      about.hidden = phase === 'veto' || phase === 'setup';
      if (account !== player.account || named !== player.name) {
        account = player.account;
        named = player.name;
        name.replaceChildren(
          playerLabel({ id: account, name: named, banned: false }, own ? player.account : null),
        );
        profile.setAttribute('aria-label', formatMessage(copy.room.profileOf, { nick: named }));
      }
      points.textContent = formatMessage(copy.points, { points: formatPoints(player.rating) });
      record.textContent =
        player.games === 0
          ? copy.room.newcomer
          : formatMessage(copy.own.record, { record: formatRecord(player.won, player.lost) });
      exits.textContent = formatMessage(copy.room.earlyExits, { count: player.earlyExits });
      stakes.textContent = stake === null ? '' : stakesText(stake);
      stakes.hidden = stake === null || phase === 'decided';
      repeated.textContent = formatMessage(copy.room.repeated, { percent: formatShare(share) });
      repeated.hidden = stakes.hidden || share === 1;
      nations.textContent = player.nationsChosen ? copy.room.nationsChosen : copy.room.nationsOpen;
      nations.hidden = own || phase === 'playing' || phase === 'decided';
      const at = readinessOf(player, phase);
      readiness.textContent = at === null ? '' : at.text;
      readiness.classList.toggle('is-ready', at?.done === true);
    },
  };

  function readinessOf(player: RankedPlayerView, phase: RankedPhase) {
    if (phase === 'open')
      return { text: player.ready ? ordinary.ready : ordinary.notReady, done: player.ready };
    if (phase === 'veto')
      return {
        text: player.decided ? copy.vetoes.done : copy.vetoes.choosing,
        done: player.decided,
      };
    return null;
  }
}

/** The place of an opponent who has not come yet. */
export function emptyCard() {
  const copy = messages().networkRanked.room;
  const root = node('section', 'network-room__card network-player is-empty');
  const hint = node('p', 'network-room__muted');
  const title = node('h3', '', copy.waiting);
  title.setAttribute('role', 'status');
  root.append(title, hint);
  return {
    root,
    update(locked: boolean): void {
      hint.textContent = locked ? copy.waitingLocked : copy.waitingHint;
    },
  };
}
