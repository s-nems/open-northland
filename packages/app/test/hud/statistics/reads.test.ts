import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { describe, expect, it } from 'vitest';
import { rangeStartTick, readSeatStatistics } from '../../../src/hud/statistics/reads.js';
import { createSceneSim, getScene } from '../../../src/scenes/index.js';

const OTHER_SEAT = 1;
/** Past the first history sample, taken once a game minute. */
const PLAYED_TICKS = TICKS_PER_MINUTE + 1;
const RANGE_MINUTES = 10;
const UNPRODUCED_GOOD = 999;

function playedSandbox() {
  const scene = getScene('sandbox');
  if (scene === undefined) throw new Error("no 'sandbox' scene in the registry");
  const sim = createSceneSim(scene);
  for (let i = 0; i < PLAYED_TICKS; i++) sim.step();
  return sim;
}

describe('statistics reads', () => {
  const sim = playedSandbox();
  const host = inlineSessionHost(sim);
  const midMatch = { seat: HUMAN_PLAYER, matchOver: false };

  it("reads only the shown seat's statistics during a match, any seat once it is over", async () => {
    expect(await readSeatStatistics(host, midMatch, OTHER_SEAT, null, sim.tick)).toBeNull();
    const after = { seat: HUMAN_PLAYER, matchOver: true };
    expect(await readSeatStatistics(host, after, OTHER_SEAT, null, sim.tick)).not.toBeNull();
  });

  it('answers with plain data a worker can post, a score per history sample', async () => {
    const stats = await readSeatStatistics(host, midMatch, HUMAN_PLAYER, null, sim.tick);
    if (stats === null) throw new Error('the own seat is always readable');
    expect(stats.history.ticks).toEqual([TICKS_PER_MINUTE]);
    expect(stats.score.map((sample) => sample.tick)).toEqual(stats.history.ticks);
    expect(structuredClone(stats)).toEqual(stats);
  });

  it('hands out copies, never the live ledger', async () => {
    const ledger = await host.playerLedger(HUMAN_PLAYER);
    ledger.goodsProduced.set(UNPRODUCED_GOOD, 1);
    expect((await host.playerLedger(HUMAN_PLAYER)).goodsProduced.has(UNPRODUCED_GOOD)).toBe(false);
  });

  it('starts a range that many game minutes back, never before the game', () => {
    expect(rangeStartTick(RANGE_MINUTES, PLAYED_TICKS)).toBe(0);
    expect(rangeStartTick(null, PLAYED_TICKS)).toBe(0);
    const late = (RANGE_MINUTES + 1) * TICKS_PER_MINUTE;
    expect(rangeStartTick(RANGE_MINUTES, late)).toBe(TICKS_PER_MINUTE);
  });
});
