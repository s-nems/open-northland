import { expect, it } from 'vitest';
import { knowledgeContent } from '../../../../../content/test/support/knowledge-content.js';
import {
  AUTO_CLAIM_MS,
  AWAY_ALLOWANCE_MS,
  COUNTDOWN_MS,
  EARLY_EXIT_MS,
} from '../../../../../net-server/src/relay/ranked/judge/limits.js';
import { createKnowledgeBase } from '../../../../src/hud/knowledge/base.js';
import { RANKED_FACTS } from '../../../../src/hud/knowledge/facts/ranked.js';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

it("tells the times the relay's judge keeps", () => {
  const base = createKnowledgeBase(knowledgeContent());
  const told = (name: string) => RANKED_FACTS[`ranked.${name}`]?.read(base);
  expect({
    resume: told('resumeSeconds'),
    away: told('awaySeconds'),
    claim: told('claimMinutes'),
    earlyExit: told('earlyExitMinutes'),
  }).toEqual({
    resume: COUNTDOWN_MS / SECOND_MS,
    away: AWAY_ALLOWANCE_MS / SECOND_MS,
    claim: AUTO_CLAIM_MS / MINUTE_MS,
    earlyExit: EARLY_EXIT_MS / MINUTE_MS,
  });
});
