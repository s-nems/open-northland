import {
  RANKED_BONUS,
  RANKED_BONUS_GAMES,
  RANKED_FULL_REPEATS,
  RANKED_LATER_REPEAT,
  RANKED_LEAST_DEVIATION,
  RANKED_LEAST_WIN,
  RANKED_NEWCOMER,
  RANKED_REPEAT_WINDOW_MS,
  RANKED_START_RATING,
  type RankedSkill,
  skillAfterGame,
} from '@open-northland/data';
import {
  RANKED_ALLOWANCE_REFILL,
  RANKED_AUTO_CLAIM_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_CRAWL_BELOW_SPEED,
  RANKED_LOADING_ALLOWANCE_MS,
  RANKED_LOST_TOGETHER_MS,
  RANKED_PAUSES,
} from '@open-northland/net-protocol';
import { type Fact, PERCENT, whole } from './reader.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** The gaps in strength the article prices a match at. */
const SMALL_GAP = 200;
const LARGE_GAP = 400;

/** Two players of many matches, the opponent `gap` points stronger. */
const regular = (gap: number): RankedSkill => ({
  rating: RANKED_START_RATING + gap,
  deviation: RANKED_LEAST_DEVIATION,
});

/** What `mine` wins from `theirs` and loses to them, in whole points without a sign. */
function stakes(name: string, mine: RankedSkill, theirs: RankedSkill): Readonly<Record<string, Fact>> {
  const moved = (won: boolean): number => skillAfterGame(mine, theirs, won, 1).rating - mine.rating;
  return { [`ranked.${name}Win`]: whole(moved(true)), [`ranked.${name}Loss`]: whole(-moved(false)) };
}

export const RANKED_FACTS: Readonly<Record<string, Fact>> = {
  'ranked.startPoints': whole(RANKED_START_RATING),
  'ranked.bonus': whole(RANKED_BONUS),
  'ranked.bonusGames': whole(RANKED_BONUS_GAMES),
  'ranked.leastWin': whole(RANKED_LEAST_WIN),
  'ranked.fullRepeats': whole(RANKED_FULL_REPEATS),
  'ranked.repeatPercent': whole(RANKED_LATER_REPEAT * PERCENT),
  'ranked.repeatDays': whole(RANKED_REPEAT_WINDOW_MS / DAY_MS),
  'ranked.smallGap': whole(SMALL_GAP),
  'ranked.largeGap': whole(LARGE_GAP),
  ...stakes('farWeaker', regular(0), regular(-LARGE_GAP)),
  ...stakes('weaker', regular(0), regular(-SMALL_GAP)),
  ...stakes('equal', regular(0), regular(0)),
  ...stakes('stronger', regular(0), regular(SMALL_GAP)),
  ...stakes('farStronger', regular(0), regular(LARGE_GAP)),
  ...stakes('first', RANKED_NEWCOMER, RANKED_NEWCOMER),
  'ranked.pauses': whole(RANKED_PAUSES),
  'ranked.resumeSeconds': whole(RANKED_COUNTDOWN_MS / SECOND_MS),
  'ranked.awaySeconds': whole(RANKED_AWAY_ALLOWANCE_MS / SECOND_MS),
  'ranked.refillSeconds': whole((RANKED_ALLOWANCE_REFILL * MINUTE_MS) / SECOND_MS),
  'ranked.loadingMinutes': whole(RANKED_LOADING_ALLOWANCE_MS / MINUTE_MS),
  'ranked.claimMinutes': whole(RANKED_AUTO_CLAIM_MS / MINUTE_MS),
  'ranked.togetherSeconds': whole(RANKED_LOST_TOGETHER_MS / SECOND_MS),
  'ranked.crawlSpeed': whole(RANKED_CRAWL_BELOW_SPEED),
};
