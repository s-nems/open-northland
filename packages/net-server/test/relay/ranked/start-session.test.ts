import { RANKED_COUNTDOWN_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { RANKED_LINK, rankedSession } from '../../support/ranked-session.js';
import { relink, runFor, runUntil } from '../../support/session-run.js';

/** Two clients with a sim each walk a ranked room from its creation over the vetoes into the running game. */

const UNTIL_TICK = 60;
const SEED = 4711;
const SPEED = 2;
const SECOND_MS = 1000;

describe('a ranked game', () => {
  it('starts by itself once both sent the same setup, and runs in step on the drawn seed', async () => {
    // Of the two maps left the second, its first pair, the sides swapped, one nation each, the seed.
    const { host, stage, ania, bjorn } = await rankedSession([1, 0, 1, 0, 0, SEED], undefined, SPEED);
    const both = [ania, bjorn];
    expect(both.map((each) => each.session)).toMatchObject([
      { world: { mapId: 'brody' }, duel: true, seed: SEED, localSeat: 1, speed: SPEED, rules: { peace: 45 } },
      { world: { mapId: 'brody' }, duel: true, seed: SEED, localSeat: 0, speed: SPEED, rules: { peace: 45 } },
    ]);
    expect(JSON.parse(host.lines[0]?.[1] ?? '')).toMatchObject({ kind: 'header', session: { speed: SPEED } });
    const captures = await runUntil(stage, both, UNTIL_TICK);
    expect(captures.get(ania)?.hash).toBe(captures.get(bjorn)?.hash);
    expect(both.flatMap((each) => [...each.rejections, ...each.errors, ...each.desyncs])).toEqual([]);
  });

  it('comes to rest on one tick in a pause, waits for a lost link, and stops for good once decided', async () => {
    const { host, stage, ania, bjorn, links } = await rankedSession();
    const both = [ania, bjorn];
    await runFor(stage, both, RANKED_COUNTDOWN_MS + SECOND_MS);
    ania.setPaused(true);
    await runFor(stage, both, SECOND_MS);
    const paused = ania.tick ?? 0;
    expect(bjorn.tick).toBe(paused);
    bjorn.setPaused(false);
    await runFor(stage, both, RANKED_COUNTDOWN_MS - SECOND_MS);
    expect(ania.tick).toBe(paused);
    await runFor(stage, both, 2 * SECOND_MS);
    links.get(bjorn)?.close();
    await runFor(stage, both, SECOND_MS);
    const lost = ania.tick ?? 0;
    expect(lost).toBeGreaterThan(paused);
    await runFor(stage, both, SECOND_MS);
    expect(ania.tick).toBe(lost);
    relink(stage, bjorn, RANKED_LINK);
    await runFor(stage, both, RANKED_COUNTDOWN_MS);
    expect(ania.tick).toBe(lost);
    await runFor(stage, both, SECOND_MS);
    expect(bjorn.tick).toBeGreaterThan(lost);

    bjorn.resign();
    await runFor(stage, both, SECOND_MS);
    const decided = ania.tick;
    await runFor(stage, both, SECOND_MS);
    expect([ania.tick, bjorn.tick]).toEqual([decided, decided]);
    expect(ania.sim?.hashState()).toBe(bjorn.sim?.hashState());
    expect(host.outcomes).toEqual([
      [
        host.matches[0]?.matchId,
        {
          winner: 'account-ania',
          reason: 'resigned',
          tick: decided,
          hash: null,
          review: false,
          recorded: true,
        },
      ],
    ]);
    expect(both.flatMap((each) => [...each.rejections, ...each.errors, ...each.desyncs])).toEqual([]);
  });
});
