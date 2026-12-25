import { RANKED_COUNTDOWN_MS, TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { RETURN_SNAPSHOT_MAX_TICKS } from '../../../src/relay/snapshots/resync.js';
import { HeadlessClient } from '../../support/headless-client.js';
import { RANKED_LINK, rankedSession } from '../../support/ranked-session.js';
import { relink, runFor, runUntil } from '../../support/session-run.js';
import { buildTestWorld, restoreTestWorld } from '../../support/test-world.js';

/** Two clients with a sim each: one reloads its page in a running ranked match. */

const SECOND_MS = 1000;
/** Too far to replay for a player back without a world, who is given a copy instead. */
const FAR_MS = RETURN_SNAPSHOT_MAX_TICKS * TICK_MS;
const RUN_ON_TICKS = 60;

describe('a page reloaded in a ranked match', () => {
  it('goes on from the opponent’s world after a countdown, the opponent not a tick further', async () => {
    const { host, stage, ania, bjorn, links } = await rankedSession();
    await runFor(stage, [ania, bjorn], RANKED_COUNTDOWN_MS + FAR_MS);
    links.get(bjorn)?.close();
    await runFor(stage, [ania], SECOND_MS);
    const stoodAt = ania.tick ?? 0;
    const again = new HeadlessClient({
      token: 'bjorn-token-0123456789',
      nick: 'Bjorn',
      buildWorld: buildTestWorld,
      restoreWorld: restoreTestWorld,
      now: stage.clock.now,
    });
    relink(stage, again, RANKED_LINK);
    await runFor(stage, [ania, again], RANKED_COUNTDOWN_MS);
    expect([ania.tick, again.tick]).toEqual([stoodAt, stoodAt]);
    expect(again.restoredFrom).toEqual([stoodAt]);
    const captures = await runUntil(stage, [ania, again], stoodAt + RUN_ON_TICKS);
    expect(captures.get(again)?.hash).toBe(captures.get(ania)?.hash);
    ania.resign();
    await runFor(stage, [ania, again], SECOND_MS);
    // A copy from another client stands in the match, so it is run again.
    expect(host.outcomes).toMatchObject([[expect.any(String), { winner: 'account-bjorn', review: true }]]);
    for (const each of [ania, again])
      expect([each.rejections, each.errors, each.desyncs]).toEqual([[], [], []]);
  });
});
