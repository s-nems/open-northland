import {
  RANKED_BONUS,
  RANKED_BONUS_GAMES,
  RANKED_FULL_REPEATS,
  RANKED_LATER_REPEAT,
  RANKED_LEAST_WIN,
  RANKED_START_RATING,
} from '@open-northland/data';
import {
  RANKED_AUTO_CLAIM_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_PAUSES,
} from '@open-northland/net-protocol';
import { type Fact, whole } from './reader.js';

const PERCENT = 100;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

export const RANKED_FACTS: Readonly<Record<string, Fact>> = {
  'ranked.startPoints': whole(RANKED_START_RATING),
  'ranked.bonus': whole(RANKED_BONUS),
  'ranked.bonusGames': whole(RANKED_BONUS_GAMES),
  'ranked.leastWin': whole(RANKED_LEAST_WIN),
  'ranked.fullRepeats': whole(RANKED_FULL_REPEATS),
  'ranked.repeatPercent': whole(RANKED_LATER_REPEAT * PERCENT),
  'ranked.pauses': whole(RANKED_PAUSES),
  'ranked.resumeSeconds': whole(RANKED_COUNTDOWN_MS / SECOND_MS),
  'ranked.awaySeconds': whole(RANKED_AWAY_ALLOWANCE_MS / SECOND_MS),
  'ranked.claimMinutes': whole(RANKED_AUTO_CLAIM_MS / MINUTE_MS),
};
