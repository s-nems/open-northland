import { describe, expect, it } from 'vitest';
import { isPlayerDead, type MatchGoal, matchRulesView } from '../../../src/components/index.js';
import { exportSaveGame, playerCommand, type Simulation, serializeSaveGame } from '../../../src/index.js';
import {
  MATCH_DEATH_CHECK_INTERVAL_TICKS,
  MATCH_DEATH_GRACE_TICKS,
} from '../../../src/systems/match/index.js';
import type {
  MissionDefinition,
  MissionGoalOp,
  MissionResultOp,
} from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import {
  eventsUntil,
  firingMission,
  LOAD_PASS,
  missionSim,
  PASS_TICKS,
  roundTrip,
  SOLDIER,
  spawn,
} from '../missions/support.js';

/** The duel's seats are not the first two, so nothing reads them off the slot order. */
const ANIA = 1;
const BARTEK = 3;
const GUARD = 0;
const IDLE = 2;
const ABSENT = 4;
/** The seats the map puts in the match; Bartek's is one the map says never dies. */
const MAP_SEATS = [GUARD, ANIA, IDLE];
const VERDICT_ROWS: readonly MatchGoal[] = [{ kind: 'wonByMission' }, { kind: 'lostByMission' }];
const VERDICT_EVENTS = ['playerWon', 'playerDefeated'] as const;
const FIRST_DEATH_CHECK =
  Math.ceil(MATCH_DEATH_GRACE_TICKS / MATCH_DEATH_CHECK_INTERVAL_TICKS) * MATCH_DEATH_CHECK_INTERVAL_TICKS;

function rule(goals: readonly MissionGoalOp[], results: readonly MissionResultOp[]): MissionDefinition {
  return { ...firingMission(results), successfullIf: SUCCESSFUL_IF.all, goals };
}

/** A duel of Ania and Bartek on a map whose script holds `missions`; each of `manned` has a man. */
function duelSim(
  missions: readonly MissionDefinition[],
  manned: readonly number[] = [GUARD, ANIA, BARTEK, IDLE],
  goals = VERDICT_ROWS,
  duel: readonly number[] | undefined = [ANIA, BARTEK],
): Simulation {
  const sim = missionSim(missions);
  for (const player of manned) spawn(sim, { player, job: SOLDIER });
  sim.enqueueSetup({
    kind: 'setMatchParticipants',
    players: MAP_SEATS,
    victory: 'goals',
    goals,
    goalSeats: [BARTEK],
    ...(duel === undefined ? {} : { duel }),
  });
  return sim;
}

function surrender(sim: Simulation, player: number): void {
  sim.enqueue(playerCommand(player, { kind: 'surrender', player }));
}

/** What a client reads of the end: whether it came, the winner, and both outcomes. */
function ending(sim: Simulation) {
  return {
    ended: sim.matchEnded(),
    winner: sim.duelWinner(),
    outcomes: [sim.matchOutcome(ANIA), sim.matchOutcome(BARTEK)],
  };
}

const ANIA_WON = { ended: true, winner: ANIA, outcomes: ['victory', 'defeat'] };
const BARTEK_WON = { ended: true, winner: BARTEK, outcomes: ['defeat', 'victory'] };
const NOBODY_WON = { ended: true, winner: null, outcomes: ['defeat', 'defeat'] };
const OPEN = { ended: false, winner: null, outcomes: ['undecided', 'undecided'] };

describe('duel', () => {
  it('ends on the tick of a surrender, though the script asks for every rival defeated', () => {
    const everyRivalDied = [GUARD, BARTEK, IDLE, ABSENT].map((player) => ({
      opcode: 'PlayerDied' as const,
      player,
    }));
    const sim = duelSim([rule(everyRivalDied, [{ opcode: 'MissionWon', player: ANIA }])]);
    sim.run(LOAD_PASS);
    expect(ending(sim)).toEqual(OPEN);
    surrender(sim, BARTEK);
    sim.step();
    expect(sim.events.current().filter((event) => event.kind.startsWith('player'))).toEqual([
      { kind: 'playerSurrendered', player: BARTEK },
      { kind: 'playerWon', player: ANIA },
      { kind: 'playerDefeated', player: BARTEK },
    ]);
    expect(ending(sim)).toEqual(ANIA_WON);
    expect(sim.matchRanking()).toEqual([
      { player: ANIA, outcome: 'victory' },
      { player: BARTEK, outcome: 'defeat' },
    ]);
  });

  it.each([
    { opcode: 'MissionWon', player: BARTEK, end: BARTEK_WON },
    { opcode: 'MissionFailed', player: BARTEK, end: ANIA_WON },
  ] as const)("decides both seats on the script's $opcode", ({ opcode, player, end }) => {
    const sim = duelSim([firingMission([{ opcode, player }])]);
    sim.run(LOAD_PASS);
    expect(ending(sim)).toEqual(end);
  });

  it('wins for the seat whose opponent has no man left, on a seat the map never lets die too', () => {
    const sim = duelSim([], [ANIA]);
    sim.run(FIRST_DEATH_CHECK - 1);
    expect(ending(sim)).toEqual(OPEN);
    sim.step();
    expect(ending(sim)).toEqual(ANIA_WON);
  });

  it('wins on a counted row of the map', () => {
    const sim = duelSim([], undefined, [{ kind: 'inhabitants', count: 2, soldiers: true }]);
    spawn(sim, { player: BARTEK, job: SOLDIER });
    const [first] = eventsUntil(sim, FIRST_DEATH_CHECK, VERDICT_EVENTS);
    expect(first?.event).toEqual({ kind: 'playerDefeated', player: ANIA });
    expect(ending(sim)).toEqual(BARTEK_WON);
  });

  it.each(['MissionWon', 'MissionFailed'] as const)(
    'has no winner when %s names both seats at once',
    (opcode) => {
      const sim = duelSim([
        firingMission([
          { opcode, player: ANIA },
          { opcode, player: BARTEK },
        ]),
      ]);
      sim.run(LOAD_PASS);
      expect(ending(sim)).toEqual(NOBODY_WON);
    },
  );

  it('has no winner when both seats surrender on one tick, and keeps the first of two on different ticks', () => {
    const together = duelSim([]);
    together.run(LOAD_PASS);
    surrender(together, ANIA);
    surrender(together, BARTEK);
    together.step();
    expect(ending(together)).toEqual(NOBODY_WON);

    const apart = duelSim([]);
    apart.run(LOAD_PASS);
    surrender(apart, ANIA);
    apart.step();
    surrender(apart, BARTEK);
    apart.step();
    expect(ending(apart)).toEqual(BARTEK_WON);
  });

  it('counts no other seat, yet lets a guard die for the script', () => {
    const guardDied = rule(
      [{ opcode: 'PlayerDied', player: GUARD }],
      [{ opcode: 'MissionWon', player: BARTEK }],
    );
    const sim = duelSim([firingMission([{ opcode: 'MissionWon', player: IDLE }]), guardDied], [ANIA, BARTEK]);
    expect(eventsUntil(sim, FIRST_DEATH_CHECK, VERDICT_EVENTS).map(({ event }) => event)).toEqual([
      { kind: 'playerWon', player: IDLE, scripted: true },
      { kind: 'playerWon', player: IDLE, notificationAlreadySent: true },
    ]);
    expect(isPlayerDead(sim.world, GUARD)).toBe(true);
    expect(ending(sim)).toEqual(OPEN);
    expect(matchRulesView(sim.world)).toEqual({
      participants: [ANIA, BARTEK],
      victory: 'goals',
      lastStanding: true,
    });
    sim.run(PASS_TICKS);
    expect(ending(sim)).toEqual(BARTEK_WON);
    expect(sim.matchRanking().map((rank) => rank.player)).toEqual([BARTEK, ANIA]);
  });

  it('is still a duel, and still decided, in a restored save', () => {
    const sim = duelSim([]);
    sim.run(LOAD_PASS);
    const open = roundTrip(sim);
    surrender(open, ANIA);
    open.step();
    expect(ending(open)).toEqual(BARTEK_WON);
    expect(ending(roundTrip(open))).toEqual(BARTEK_WON);
  });

  it('leaves the same match without the flag as it was, in its verdicts and its save', () => {
    const sim = duelSim([firingMission([{ opcode: 'MissionWon', player: ANIA }])], undefined, undefined, []);
    sim.run(FIRST_DEATH_CHECK);
    expect(ending(sim)).toEqual({ ended: false, winner: null, outcomes: ['victory', 'undecided'] });
    expect(serializeSaveGame(exportSaveGame(sim))).not.toContain('duel');
  });
});
