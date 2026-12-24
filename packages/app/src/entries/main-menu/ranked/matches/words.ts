import type { RankedMatch, RankedMatchPlayer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { isolated } from '../format.js';
import { nameOf } from '../player.js';

/** The two players, the winner of a settled match first, else in the order of their seats. */
export function sidesOf({
  players,
  winner,
}: Pick<RankedMatch, 'players' | 'winner'>): readonly RankedMatchPlayer[] {
  if (winner === null) return players;
  return [...players].sort((a, b) => Number(b.id === winner) - Number(a.id === winner));
}

/** How the match ended, in the few words of a list. */
export function endingShort({ state, ending }: Pick<RankedMatch, 'state' | 'ending'>): string {
  const { endings, states } = messages().ranking;
  if (state !== 'settled') return states[state];
  return ending === undefined ? '' : endings[ending ?? 'differed'];
}

/** How the match ended, as a sentence that names the players. */
export function endingSentence(match: RankedMatch): string {
  const { said } = messages().ranking.match;
  switch (match.state) {
    case 'settled':
      return settledSentence(match);
    case 'noResult':
      if (match.ending === 'server') return said.serverStopped;
      return match.ending === 'absent' ? said.bothAbsent : said.nobody;
    case 'aborted': {
      const left = match.players.find(({ id }) => id === match.leftBy);
      return left === undefined
        ? said.aborted
        : formatMessage(said.leftEarly, { player: isolated(nameOf(left)) });
    }
    default:
      return said[match.state];
  }
}

/** The endings whose sentence names the loser alone. */
const TOLD_OF_LOSER: readonly RankedMatch['ending'][] = ['resigned', 'left', 'absent'];

/** {@link endingSentence} where nothing beside it says who won. */
export function endingInFull(match: RankedMatch): string {
  const sentence = endingSentence(match);
  if (match.state !== 'settled' || !TOLD_OF_LOSER.includes(match.ending)) return sentence;
  const [winner] = sidesOf(match);
  if (winner === undefined) return sentence;
  const won = formatMessage(messages().ranking.match.said.won, { winner: isolated(nameOf(winner)) });
  return `${won} ${sentence}`;
}

function settledSentence(match: RankedMatch): string {
  const { said } = messages().ranking.match;
  const [winner, loser] = sidesOf(match);
  if (winner === undefined || loser === undefined) return '';
  // A server that stopped decides no match, so that one says only who won.
  const template =
    match.ending === undefined || match.ending === 'server' ? said.won : said[match.ending ?? 'differed'];
  return formatMessage(template, { winner: isolated(nameOf(winner)), loser: isolated(nameOf(loser)) });
}
