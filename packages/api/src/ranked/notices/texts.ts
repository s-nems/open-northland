import type { Match, MatchPlayer } from '../matches.js';
import { shownRating } from '../players.js';
import type { Standing } from '../season-table.js';

export const NOTICE_LANGUAGES = ['pl', 'en'] as const;
export type NoticeLanguage = (typeof NOTICE_LANGUAGES)[number];

/** A name and its points in a table. */
export interface Placed extends Pick<Standing, 'place' | 'rating'> {
  readonly name: string | null;
}

export interface WaitingRoom {
  readonly name: string | null;
  readonly rating: number;
  readonly relay: string;
  /** Null while the map is left to the vetoes. */
  readonly map: string | null;
  readonly speed: number;
}

/** The notices in one language. */
interface NoticeTexts {
  waiting(room: WaitingRoom): string;
  started(match: Match, ratings: readonly number[]): string;
  settled(match: Match, winner: MatchPlayer, loser: MatchPlayer): string;
  noResult(match: Match): string;
  review(match: Match): string;
  leader(leader: Placed): string;
  /** `past` is the season that ended with this one's start, if there was one. */
  season(name: string, past: { readonly name: string; readonly best: readonly Placed[] } | null): string;
}

/** Text in a chat that reads names as markup: a backslash before anything but letters, digits and spaces
 *  keeps it plain. */
function plain(text: string): string {
  return text.replace(/[^\p{L}\p{M}\p{N} ]/gu, '\\$&');
}

const who = (name: string | null): string => (name === null ? '?' : `**${plain(name)}**`);
/** The server knows a map by its id alone, like `bogata_kotlina`. */
const mapName = (id: string): string => {
  const words = id.replaceAll('_', ' ').trim();
  return plain(words.charAt(0).toUpperCase() + words.slice(1));
};
const pair = ({ players }: Match, ratings: readonly number[] = []): string =>
  players
    .map(({ name }, index) => (ratings[index] === undefined ? who(name) : `${who(name)} (${ratings[index]})`))
    .join(' - ');
const moved = ({ name, change }: MatchPlayer, place: string): string =>
  change === null
    ? who(name)
    : `${who(name)} ${shownRating(change.before)} → ${shownRating(change.after)} (${place} ${change.placeAfter})`;
const best = (placed: readonly Placed[]): string =>
  placed.map(({ place, name, rating }) => `${place}. ${who(name)} (${shownRating(rating)})`).join(', ');

export const NOTICE_TEXTS: Readonly<Record<NoticeLanguage, NoticeTexts>> = {
  en: {
    waiting: ({ name, rating, relay, map, speed }) =>
      `${who(name)} (${rating}) is waiting for an opponent in a ranked game. Server: ${plain(relay)}, map: ${map === null ? 'by veto' : mapName(map)}, speed: ×${speed}.`,
    started: (match, ratings) => `Ranked match: ${pair(match, ratings)}, map: ${mapName(match.map)}.`,
    settled: (match, winner, loser) =>
      `${who(winner.name)} wins: ${pair(match)}, map: ${mapName(match.map)}. ${moved(winner, 'place')}, ${moved(loser, 'place')}.`,
    noResult: (match) => `No result: ${pair(match)}, map: ${mapName(match.map)}.`,
    review: (match) =>
      `The match ${pair(match)}, map: ${mapName(match.map)}, is being checked. The points follow.`,
    leader: ({ name, rating }) => `${who(name)} now leads the ranking with ${shownRating(rating)} points.`,
    season: (name, past) =>
      `The season **${plain(name)}** has begun.${past === null || past.best.length === 0 ? '' : ` The best of **${plain(past.name)}**: ${best(past.best)}.`}`,
  },
  pl: {
    waiting: ({ name, rating, relay, map, speed }) =>
      `${who(name)} (${rating}) czeka na przeciwnika w grze rankingowej. Serwer: ${plain(relay)}, mapa: ${map === null ? 'veto' : mapName(map)}, prędkość: ×${speed}.`,
    started: (match, ratings) => `Mecz rankingowy: ${pair(match, ratings)}, mapa: ${mapName(match.map)}.`,
    settled: (match, winner, loser) =>
      `Wygrywa ${who(winner.name)}: ${pair(match)}, mapa: ${mapName(match.map)}. ${moved(winner, 'miejsce')}, ${moved(loser, 'miejsce')}.`,
    noResult: (match) => `Mecz bez wyniku: ${pair(match)}, mapa: ${mapName(match.map)}.`,
    review: (match) =>
      `Mecz ${pair(match)}, mapa: ${mapName(match.map)}, czeka na sprawdzenie. Punkty będą później.`,
    leader: ({ name, rating }) => `Nowy lider rankingu: ${who(name)}, ${shownRating(rating)} punktów.`,
    season: (name, past) =>
      `Rusza sezon **${plain(name)}**.${past === null || past.best.length === 0 ? '' : ` Najlepsi w sezonie **${plain(past.name)}**: ${best(past.best)}.`}`,
  },
};
