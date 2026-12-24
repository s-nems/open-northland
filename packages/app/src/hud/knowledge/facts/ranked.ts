import { RANKED_START_RATING } from '@open-northland/data';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import { type Fact, whole } from './reader.js';

// The times of the relay's judge. It ships with the server alone, so these are copies, which a test pins.
const RESUME_SECONDS = 5;
const AWAY_SECONDS = 60;
const CLAIM_MINUTES = 5;
const EARLY_EXIT_MINUTES = 3;

export const RANKED_FACTS: Readonly<Record<string, Fact>> = {
  'ranked.startPoints': whole(RANKED_START_RATING),
  'ranked.pauses': whole(RANKED_PAUSES),
  'ranked.resumeSeconds': whole(RESUME_SECONDS),
  'ranked.awaySeconds': whole(AWAY_SECONDS),
  'ranked.claimMinutes': whole(CLAIM_MINUTES),
  'ranked.earlyExitMinutes': whole(EARLY_EXIT_MINUTES),
};
