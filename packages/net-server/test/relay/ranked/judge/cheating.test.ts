import {
  RANKED_AUTO_CLAIM_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { REPLAY_ALLOWANCE_MS } from '../../../../src/relay/ranked/judge/limits.js';
import { CHEAT, type DuelPlan, HONEST, MOVES, RankedDuel } from '../../../support/ranked-duel.js';
import { seededRandom } from '../../../support/virtual-network.js';

/** An honest player against one who sends whatever a client can, at random. Whatever comes, the match ends in
 *  time and no lie wins it. */

const SECOND_MS = 1000;
const seconds = (ms: number): number => ms / SECOND_MS;
/** What the match may stand still in all: a first load, each player's allowances with the one for a replay
 *  the other one is to blame for, the pauses with their countdowns, and what both players' allowances get
 *  back. */
const PAUSES_SECONDS = 30;
const MOST_STANDSTILL =
  seconds(RANKED_LOADING_ALLOWANCE_MS) +
  2 * seconds(RANKED_AWAY_ALLOWANCE_MS + RANKED_LOADING_ALLOWANCE_MS + REPLAY_ALLOWANCE_MS) +
  seconds(RANKED_COUNTDOWN_MS) +
  PAUSES_SECONDS;
const REFILL_A_TICK = 0.6;
/** An honest player's client on a slow computer and link. */
const SLOWEST_EXPORT_SECONDS = 30;
const SLOWEST_LOAD_SECONDS = 60;
/** Far past any end the rules allow. */
const LAST_STEP = 4000;

function randomPlan(random: () => number): DuelPlan {
  const below = (count: number): number => Math.floor(random() * count);
  return {
    loadSteps: below(SLOWEST_LOAD_SECONDS),
    cheatLoads: random() < 0.5,
    endTick: random() < 0.5 ? 20 + below(100) : 200 + below(200),
    winner: random() < 0.5 ? HONEST : CHEAT,
    claims: random() < 0.6,
    cutAt: random() < 0.5 ? below(random() < 0.3 ? SLOWEST_LOAD_SECONDS : 400) : -1,
    cutSteps: 1 + below(40),
    replaySteps: random() < 0.5 ? 1 + below(seconds(REPLAY_ALLOWANCE_MS)) : null,
    exportSteps: below(SLOWEST_EXPORT_SECONDS),
  };
}

/** Plays one match to its end and says what is wrong with it; null when nothing is. */
function flawOf(seed: number): string | null {
  const random = seededRandom(seed);
  const plan = randomPlan(random);
  const duel = new RankedDuel(plan);
  duel.cheat.since = random() < 0.5 ? 0 : 1;
  const leavesAt = random() < 0.2 ? Math.floor(random() * 500) : null;
  if (random() < 0.5)
    while (!duel.judge.started && duel.verdict === null) duel.play(duel.step === 0 ? 'here' : 'nothing');
  const every = 1 + Math.floor(random() * 20);
  const moves: string[] = [];
  while (duel.verdict === null && duel.step < LAST_STEP) {
    if (leavesAt !== null && duel.step >= leavesAt && !duel.gaveUp) duel.honestLeaves();
    const drawn = MOVES[Math.floor(random() * MOVES.length)] ?? 'nothing';
    // Giving up ends a match before much happens in it.
    const isRare = drawn === 'leave' || drawn === 'resign';
    const move = duel.step % every === 0 && (!isRare || random() < 0.2) ? drawn : 'nothing';
    if (move !== 'nothing') moves.push(`${duel.step} ${move}`);
    duel.play(move);
  }
  const flaw = verdictFlaw(duel, plan);
  return flaw === null ? null : `seed ${seed}: ${flaw}, ${JSON.stringify(plan)}, ${moves.join(', ')}`;
}

function verdictFlaw(duel: RankedDuel, plan: DuelPlan): string | null {
  const { verdict, stoodStill, tick, forged, gaveUp, ordersStuck, blamedForCopy } = duel;
  if (verdict === null) return 'never decided';
  if (ordersStuck) return 'orders refused while the clock ran';
  if (blamedForCopy) return 'blamed for a copy the relay got';
  const most = MOST_STANDSTILL + (plan.claims ? 0 : seconds(RANKED_AUTO_CLAIM_MS)) + REFILL_A_TICK * tick;
  if (stoodStill > most) return `stood still for ${stoodStill} s`;
  if (gaveUp) return null;
  const won = tick >= plan.endTick && plan.winner === CHEAT;
  // A forged world is lost in by its own rules, which only a re-run can tell.
  if (verdict.winner === CHEAT && !won && !(forged && verdict.review))
    return `lost to a lie by ${verdict.reason}`;
  if (verdict.winner !== null || verdict.reason === 'review') return null;
  // No result is for a load that stood still over a link that never broke, and for an end nobody won.
  if (duel.cheatGaveUp) return `the cheat gave up without losing, by ${verdict.reason}`;
  return verdict.reason === 'aborted' && duel.cheatBrokeStart
    ? 'the cheat closed its way out of a start'
    : null;
}

const RANDOM_MATCHES = 5000;

describe('a cheat before the judge', () => {
  it('gets nothing out of sending anything at any moment', () => {
    const flaws = Array.from({ length: RANDOM_MATCHES }, (_, seed) => flawOf(seed));
    expect(flaws.filter((flaw) => flaw !== null)).toEqual([]);
  });
});
