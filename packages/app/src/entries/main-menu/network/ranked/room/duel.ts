import { RANKED_BONUS_GAMES } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import type { RankedPhase, RankedPlayerView, RankedStake } from '@open-northland/net-protocol';
import { bonusOfNext, type RankedResultRow } from '../../../../../hud/ranked/model.js';
import { isolated, signedPoints } from '../../../../../hud/ranked/words.js';
import { node } from '../../../dom.js';
import { formatChange, formatPoints, formatRecord, formatShare } from '../../../ranked/format.js';
import { isLongName, playerLabel, verifiedMark } from '../../../ranked/player.js';
import { stakeTexts } from './model.js';

export interface DuelSide {
  readonly player: RankedPlayerView;
  /** In the season's table; null while there is none or it is not known. */
  readonly place: number | null;
  /** The nation drawn for the match, once the start revealed it. */
  readonly nation: number | null;
  /** What a decided match did to the points. */
  readonly result: RankedResultRow | null;
}

export interface DuelView {
  readonly phase: RankedPhase;
  readonly self: DuelSide;
  readonly opponent: DuelSide | null;
  readonly locked: boolean;
  /** What the match is worth to the reader. */
  readonly stake: RankedStake | null;
  /** What the stake is of a full match's points. */
  readonly share: number;
  /** The name of a season that began while the room waited. */
  readonly season: string | null;
}

/** Who plays whom, for how much, and which of them is ready. */
export function duelCard(openProfile: (account: string) => void) {
  const copy = messages().networkRanked;
  const root = node('section', 'network-room__card network-duel');
  const own = side(true, openProfile);
  const other = side(false, openProfile);
  const empty = node('div', 'network-duel__side network-duel__free');
  const waiting = node('h3', '', copy.room.waiting);
  waiting.setAttribute('role', 'status');
  const invite = node('p', 'network-room__muted');
  empty.append(waiting, invite);

  const versus = node('span', 'network-duel__versus', 'VS');
  versus.setAttribute('aria-hidden', 'true');
  const win = node('b', 'is-gain');
  const loss = node('b', 'is-loss');
  const amounts = node('span', 'network-duel__amounts');
  amounts.append(win, ' / ', loss);
  const stake = node('p', 'network-duel__stake');
  stake.append(amounts, node('span', 'network-room__muted', copy.room.stake));
  stake.setAttribute('role', 'img');
  const middle = node('div', 'network-duel__middle');
  middle.append(versus, stake);
  const note = node('p', 'network-duel__note');
  note.setAttribute('role', 'status');
  root.append(own.root, middle, other.root, empty, note);

  return {
    root,
    update(view: DuelView): void {
      const { phase, opponent } = view;
      own.update(view.self, phase);
      other.root.hidden = opponent === null;
      empty.hidden = opponent !== null;
      root.classList.toggle('is-waiting', opponent === null);
      invite.textContent = view.locked ? copy.room.waitingLocked : copy.room.waitingHint;
      if (opponent !== null) other.update(opponent, phase);
      stake.hidden = view.stake === null || phase === 'decided';
      if (view.stake !== null) {
        const texts = stakeTexts(view.stake);
        win.textContent = texts.win;
        loss.textContent = texts.loss;
        stake.setAttribute('aria-label', texts.sentence);
        stake.title = texts.sentence;
      }
      const { newSeason, repeated, bonus } = copy.room;
      const { player } = view.self;
      const extra = phase === 'decided' ? 0 : bonusOfNext(player);
      const notes = [
        ...(view.season === null ? [] : [formatMessage(newSeason, { season: isolated(view.season) })]),
        ...(stake.hidden || view.share === 1
          ? []
          : [formatMessage(repeated, { percent: formatShare(view.share) })]),
        ...(extra === 0
          ? []
          : [
              formatMessage(bonus, {
                points: signedPoints(extra),
                game: player.games + 1,
                games: RANKED_BONUS_GAMES,
              }),
            ]),
      ].join(' ');
      if (note.textContent !== notes) note.textContent = notes;
      note.hidden = notes === '';
    },
  };
}

function side(own: boolean, openProfile: (account: string) => void) {
  const copy = messages().networkRanked;
  const root = node('div', `network-duel__side${own ? ' is-own' : ''}`);
  const heading = node('h3', 'network-duel__name');
  const profile = node('button', 'network-link');
  profile.type = 'button';
  heading.append(profile);
  const points = node('strong', 'network-duel__points');
  const about = node('p', 'network-room__muted network-duel__about');
  const status = node('p', 'network-duel__status');
  status.setAttribute('role', 'status');
  root.append(heading, points, about, status);
  let shown = { account: '', name: '' };
  profile.addEventListener('click', () => openProfile(shown.account));

  return {
    root,
    update({ player, place, nation, result }: DuelSide, phase: RankedPhase): void {
      const { account, name } = player;
      if (shown.account !== account || shown.name !== name) {
        shown = { account, name };
        profile.classList.toggle('is-long', isLongName(name));
        const viewer = own ? account : null;
        profile.replaceChildren(playerLabel({ id: account, name, banned: false }, viewer, verifiedMark()));
        const label = formatMessage(copy.room.profileOf, { nick: name });
        profile.title = label;
        profile.setAttribute('aria-label', label);
      }
      const after = result?.after ?? null;
      const rating = formatPoints(after?.points ?? player.rating);
      points.textContent = rating;
      points.setAttribute('aria-label', formatMessage(copy.points, { points: rating }));
      const at = after?.place ?? place;
      about.textContent = [
        ...(nation === null ? [] : [tribeName(nation)]),
        ...(at === null ? [] : [formatMessage(copy.own.place, { place: at })]),
        ...(phase === 'decided'
          ? []
          : [
              player.games === 0
                ? copy.room.newcomer
                : formatMessage(copy.own.record, { record: formatRecord(player.won, player.lost) }),
            ]),
      ].join(' · ');
      const word = wordOf(player, phase);
      const change =
        result === null || after === null ? null : { from: result.before.points, to: after.points };
      const text = change === null ? (word?.text ?? '') : formatChange(change.from, change.to);
      if (status.textContent !== text) status.textContent = text;
      status.hidden = text === '';
      status.classList.toggle('is-ready', change === null && word?.done === true);
      status.classList.toggle('is-gain', change !== null && change.to > change.from);
      status.classList.toggle('is-loss', change !== null && change.to < change.from);
    },
  };
}

/** How far the player is with what the room waits for. */
function wordOf(player: RankedPlayerView, phase: RankedPhase): { text: string; done: boolean } | null {
  switch (phase) {
    case 'open':
    case 'setup':
      return {
        text: player.ready ? messages().networkRoom.ready : messages().networkRanked.room.notReady,
        done: player.ready,
      };
    default:
      return null;
  }
}
