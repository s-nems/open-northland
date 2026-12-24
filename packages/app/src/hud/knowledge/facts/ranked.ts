import { RANKED_START_RATING } from '@open-northland/data';
import {
  RANKED_AUTO_CLAIM_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_EARLY_EXIT_MS,
  RANKED_PAUSES,
} from '@open-northland/net-protocol';
import { type Fact, whole } from './reader.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

export const RANKED_FACTS: Readonly<Record<string, Fact>> = {
  'ranked.startPoints': whole(RANKED_START_RATING),
  'ranked.pauses': whole(RANKED_PAUSES),
  'ranked.resumeSeconds': whole(RANKED_COUNTDOWN_MS / SECOND_MS),
  'ranked.awaySeconds': whole(RANKED_AWAY_ALLOWANCE_MS / SECOND_MS),
  'ranked.claimMinutes': whole(RANKED_AUTO_CLAIM_MS / MINUTE_MS),
  'ranked.earlyExitMinutes': whole(RANKED_EARLY_EXIT_MS / MINUTE_MS),
};
