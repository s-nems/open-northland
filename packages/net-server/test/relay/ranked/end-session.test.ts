import type { GameSession } from '@open-northland/lockstep';
import { RANKED_COUNTDOWN_MS } from '@open-northland/net-protocol';
import { components, type DuelCause, fx, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  MATCH_DEATH_CHECK_INTERVAL_TICKS,
  MATCH_DEATH_GRACE_TICKS,
} from '../../../../sim/src/systems/match/index.js';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { firingMission, LOAD_PASS } from '../../../../sim/test/systems/missions/support.js';
import { rankedSession, startMatch } from '../../support/ranked-session.js';
import { runFor } from '../../support/session-run.js';

/** Two clients, each with a sim of its own, play a ranked match to its end in the world. */

const FIRST_DEATH_CHECK =
  Math.ceil(MATCH_DEATH_GRACE_TICKS / MATCH_DEATH_CHECK_INTERVAL_TICKS) * MATCH_DEATH_CHECK_INTERVAL_TICKS;
const END_TICK: Readonly<Record<DuelCause, number>> = { map: LOAD_PASS, defeat: FIRST_DEATH_CHECK };
const SECOND_MS = 1000;

function spawnMan(sim: Simulation, player: number): void {
  const man = sim.world.create();
  const need = fx.fromInt(0);
  const needs = { hunger: need, fatigue: need, piety: need, enjoyment: need };
  components.addPerson(sim.world, man, { tribe: 1, jobType: null, ...needs });
  sim.world.add(man, components.Owner, { player });
  sim.world.add(man, components.Health, { hitpoints: 100, max: 100 });
}

/** A world whose first tick decides the duel for the first or the second of its two players: by the map's
 *  script, or because the other one has no man. */
function decidingWorld(winnerAt: 0 | 1, by: DuelCause) {
  return async (session: GameSession): Promise<Simulation> => {
    const duel = session.seats.flatMap(({ mode, player }) => (mode === 'human' ? [player] : []));
    const winner = duel[winnerAt];
    if (winner === undefined) throw new Error('a duel has two players');
    const missions = by === 'map' ? [firingMission([{ opcode: 'MissionWon', player: winner }])] : [];
    const sim = new Simulation({ seed: session.seed, content: testContent(), missions: { missions } });
    for (const player of by === 'map' ? duel : [winner]) spawnMan(sim, player);
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    sim.enqueueSetup({
      kind: 'setMatchParticipants',
      players: duel,
      victory: 'goals',
      goals: [{ kind: 'wonByMission' }],
      duel,
    });
    sim.run(END_TICK[by] - 1);
    return sim;
  };
}

describe('a ranked match decided in the world', () => {
  it.each([
    { winnerAt: 0, by: 'map', winner: 'Ania' },
    { winnerAt: 1, by: 'defeat', winner: 'Bjorn' },
  ] as const)('is won by $winner by $by, with both worlds stopped at the end', async (end) => {
    const { host, stage, ania, bjorn } = await rankedSession([], decidingWorld(end.winnerAt, end.by));
    const both = [ania, bjorn];
    await runFor(stage, both, RANKED_COUNTDOWN_MS + 2 * SECOND_MS);
    const tick = END_TICK[end.by];
    const matchId = host.matches[0]?.matchId;
    for (const each of both) {
      expect(each.ranked.decided).toEqual({ matchId, winner: end.winner, reason: end.by });
      expect([each.tick, each.endedTick, each.paused]).toEqual([tick, tick, false]);
      // The relay went on until it heard of the end; those frames are never played.
      expect(each.bufferedTicks).toBeGreaterThan(0);
    }
    expect(host.outcomes).toEqual([
      [
        matchId,
        {
          winner: `account-${end.winner.toLowerCase()}`,
          reason: end.by,
          tick,
          hash: ania.sim?.hashState(),
          review: false,
          exit: null,
          recorded: true,
        },
      ],
    ]);
    expect(bjorn.sim?.hashState()).toBe(ania.sim?.hashState());
    expect(both.flatMap((each) => [...each.rejections, ...each.errors, ...each.desyncs])).toEqual([]);
  });

  it('is followed by another in a new room once both ask for it', async () => {
    const { host, stage, ania, bjorn } = await rankedSession([], decidingWorld(0, 'map'));
    const both = [ania, bjorn];
    await runFor(stage, both, RANKED_COUNTDOWN_MS + 2 * SECOND_MS);
    for (const each of both) each.askRematch(host.ticket(each.nick));
    await runFor(stage, both, SECOND_MS);
    for (const each of both) {
      expect(each.room).toMatchObject({ state: 'lobby', ranked: { phase: 'open' } });
      expect([each.sim, each.session]).toEqual([null, null]);
      expect(each.ranked.decided?.winner).toBe('Ania');
    }
    await startMatch(stage, ania, bjorn);
    expect(ania.ranked.decided).toBeNull();
    await runFor(stage, both, RANKED_COUNTDOWN_MS + 2 * SECOND_MS);
    expect(host.outcomes.map(([, { winner }]) => winner)).toEqual(['account-ania', 'account-ania']);
    expect(both.flatMap((each) => [...each.rejections, ...each.errors, ...each.desyncs])).toEqual([]);
  });
});
