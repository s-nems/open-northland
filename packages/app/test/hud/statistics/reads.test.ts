import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { describe, expect, it } from 'vitest';
import { rangeOffered, readSeatStatistics, shownRange } from '../../../src/hud/statistics/reads.js';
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

  it('hands out copies, never the live ledger', async () => {
    const ledger = await host.playerLedger(HUMAN_PLAYER);
    ledger.goodsProduced.set(UNPRODUCED_GOOD, 1);
    expect((await host.playerLedger(HUMAN_PLAYER)).goodsProduced.has(UNPRODUCED_GOOD)).toBe(false);
  });

  it('offers a range once the game is that long and shows the whole game until then', () => {
    const early = (RANGE_MINUTES - 1) * TICKS_PER_MINUTE;
    expect(rangeOffered(RANGE_MINUTES, early)).toBe(false);
    expect(rangeOffered(null, early)).toBe(true);
    expect(shownRange(RANGE_MINUTES, early)).toBeNull();
    expect(shownRange(RANGE_MINUTES, RANGE_MINUTES * TICKS_PER_MINUTE)).toBe(RANGE_MINUTES);
  });
});
