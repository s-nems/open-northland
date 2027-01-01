import { describe, expect, it } from 'vitest';
import {
  Age,
  Female,
  Health,
  isContinuingMatch,
  MatchRules,
  MissionCampaign,
  matchParticipantBits,
  Owner,
  Position,
  playersOfBits,
  requestCampaignVideo,
  Stance,
  unlockCampaignMap,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  adminCommand,
  exportSaveGame,
  fx,
  parseSaveGame,
  playerCommand,
  restoreSimulation,
  type SimEvent,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { authorizedCommand } from '../../../src/systems/command/authority.js';
import { turnPersonIntoAnimal } from '../../../src/systems/index.js';
import {
  MATCH_DEATH_CHECK_INTERVAL_TICKS,
  MATCH_DEATH_GRACE_TICKS,
} from '../../../src/systems/match/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { settlerAt } from '../../fixtures/settler.js';

const P0 = 0;
const P1 = 1;
const P2 = 2;
/** The first tick the death check can fire on: past the grace minute, on the cadence. */
const FIRST_CHECK_TICK =
  Math.ceil(MATCH_DEATH_GRACE_TICKS / MATCH_DEATH_CHECK_INTERVAL_TICKS) * MATCH_DEATH_CHECK_INTERVAL_TICKS;
/** A trade-less adult: `null` is an adult with no job, never an age class. */
const ADULT = null;
/** The civilian, the profession a woman and a child hold. */
const CIVILIAN = 6;
const HITPOINTS = 100;
/** The fixture's passive animal tribe. */
const WOLF = 9;

function fresh(seed = 1): Simulation {
  return new Simulation({ seed, content: testContent() });
}

interface PersonSpec {
  readonly female?: boolean;
  readonly child?: boolean;
}

/** A living, owned person; an adult man unless the spec says otherwise. */
function personOf(sim: Simulation, owner: number, spec: PersonSpec = {}): Entity {
  const e = settlerAt(sim, { jobType: spec.female === true || spec.child === true ? CIVILIAN : ADULT });
  sim.world.add(e, Owner, { player: owner });
  sim.world.add(e, Health, { hitpoints: HITPOINTS, max: HITPOINTS });
  if (spec.female === true) sim.world.add(e, Female, { female: true });
  if (spec.child === true) sim.world.add(e, Age, { ticks: 0, asOf: null, stage: 'child' });
  return e;
}

/** Step to `tick`, collecting the match events with the tick each fired on. */
function runTo(sim: Simulation, tick: number): { tick: number; event: SimEvent }[] {
  const out: { tick: number; event: SimEvent }[] = [];
  while (sim.tick < tick) {
    sim.step();
    for (const event of sim.events.current()) {
      if (event.kind === 'playerDefeated' || event.kind === 'playerWon') out.push({ tick: sim.tick, event });
    }
  }
  return out;
}

function declare(sim: Simulation, players: readonly number[]): void {
  sim.enqueueSetup({ kind: 'setMatchParticipants', players });
}

describe('matchSystem - death and victory over the declared participants', () => {
  it('does nothing at all while no participants are declared', () => {
    const sim = fresh();
    personOf(sim, P0);
    const events = runTo(sim, FIRST_CHECK_TICK + MATCH_DEATH_CHECK_INTERVAL_TICKS);
    expect(events).toEqual([]);
    expect(sim.matchEnded()).toBe(false);
    expect(sim.world.lowestEntityWith(MatchRules)).toBeNull();
    expect(sim.matchOutcome(P0)).toBe('undecided');
    expect(playersOfBits(matchParticipantBits(sim.world))).toEqual([]);
  });

  it('runs no further check once the match is decided, so a winner stays a winner', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    const winner = personOf(sim, P0);
    const doomed = personOf(sim, P1);
    sim.enqueueSetup({ kind: 'debugKill', target: doomed });
    runTo(sim, FIRST_CHECK_TICK);
    expect(sim.matchOutcome(P0)).toBe('victory');
    expect(sim.matchEnded()).toBe(true);
    sim.enqueue(adminCommand({ kind: 'debugKill', target: winner }));
    expect(runTo(sim, FIRST_CHECK_TICK + 2 * MATCH_DEATH_CHECK_INTERVAL_TICKS)).toEqual([]);
    expect(sim.matchOutcome(P0)).toBe('victory');
    expect(sim.matchEnded()).toBe(true);
  });

  it('kills a seat whose last man died, exactly once, at the first check after the death', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    const doomed = personOf(sim, P1);
    sim.enqueueSetup({ kind: 'debugKill', target: doomed });

    const early = runTo(sim, FIRST_CHECK_TICK - 1);
    expect(early).toEqual([]);
    expect(sim.matchOutcome(P1)).toBe('undecided');

    const decided = runTo(sim, FIRST_CHECK_TICK);
    expect(decided).toEqual([
      { tick: FIRST_CHECK_TICK, event: { kind: 'playerDefeated', player: P1 } },
      { tick: FIRST_CHECK_TICK, event: { kind: 'playerWon', player: P0 } },
    ]);
    expect(sim.matchOutcome(P1)).toBe('defeat');
    expect(sim.matchOutcome(P0)).toBe('victory');
    expect(sim.matchEnded()).toBe(true);

    const later = runTo(sim, FIRST_CHECK_TICK + 3 * MATCH_DEATH_CHECK_INTERVAL_TICKS);
    expect(later).toEqual([]);
  });

  it('counts only adult men: women and children keep nobody alive', () => {
    const sim = fresh();
    declare(sim, [P0, P1, P2]);
    personOf(sim, P0);
    personOf(sim, P1, { female: true });
    personOf(sim, P2, { child: true });
    const decided = runTo(sim, FIRST_CHECK_TICK);
    expect(decided.map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P1 },
      { kind: 'playerDefeated', player: P2 },
      { kind: 'playerWon', player: P0 },
    ]);
  });

  it('keeps a seat alive while its last adult man lives as a scripted animal', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    const man = personOf(sim, P1);
    sim.world.add(man, Position, { x: fx.fromInt(10), y: fx.fromInt(10) });
    expect(turnPersonIntoAnimal(sim.world, ctxOf(sim), man, WOLF)).toBe(true);
    expect(runTo(sim, FIRST_CHECK_TICK)).toEqual([]);
    expect(sim.matchOutcome(P1)).toBe('undecided');
  });

  it('does not count a woman in animal form as an adult man', () => {
    const sim = fresh();
    declare(sim, [P0, P1, P2]);
    personOf(sim, P0);
    personOf(sim, P1);
    const woman = personOf(sim, P2, { female: true });
    sim.world.add(woman, Position, { x: fx.fromInt(10), y: fx.fromInt(10) });
    expect(turnPersonIntoAnimal(sim.world, ctxOf(sim), woman, WOLF)).toBe(true);
    expect(runTo(sim, FIRST_CHECK_TICK).map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
    ]);
    expect(sim.matchOutcome(P2)).toBe('defeat');
  });

  it('a man a non-participant seat owns keeps that seat out of the match entirely', () => {
    const sim = fresh();
    declare(sim, [P0, P2]);
    personOf(sim, P0);
    personOf(sim, P1);
    const decided = runTo(sim, FIRST_CHECK_TICK);
    expect(decided.map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
      { kind: 'playerWon', player: P0 },
    ]);
    expect(sim.matchOutcome(P1)).toBe('undecided');
  });

  it('two standing seats win together only as mutual friends; a neutral pair keeps fighting', () => {
    const friends = fresh();
    declare(friends, [P0, P1, P2]);
    personOf(friends, P0);
    personOf(friends, P1);
    friends.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    friends.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });
    expect(runTo(friends, FIRST_CHECK_TICK).map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
      { kind: 'playerWon', player: P0 },
      { kind: 'playerWon', player: P1 },
    ]);

    const rivals = fresh();
    declare(rivals, [P0, P1, P2]);
    personOf(rivals, P0);
    personOf(rivals, P1);
    rivals.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    rivals.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'neutral' });
    expect(runTo(rivals, FIRST_CHECK_TICK).map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
    ]);
    expect(rivals.matchOutcome(P0)).toBe('undecided');
  });

  it('a later peace between the last standing seats decides the match at the next check', () => {
    const sim = fresh();
    declare(sim, [P0, P1, P2]);
    personOf(sim, P0);
    personOf(sim, P1);
    expect(runTo(sim, FIRST_CHECK_TICK).map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
    ]);
    sim.enqueue(adminCommand({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' }));
    sim.enqueue(adminCommand({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' }));
    const decided = runTo(sim, FIRST_CHECK_TICK + MATCH_DEATH_CHECK_INTERVAL_TICKS);
    expect(decided.map((e) => e.event)).toEqual([
      { kind: 'playerWon', player: P0 },
      { kind: 'playerWon', player: P1 },
    ]);
  });

  it('never hands friends from the start a win nobody had to earn', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    personOf(sim, P1);
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });
    expect(runTo(sim, FIRST_CHECK_TICK + 2 * MATCH_DEATH_CHECK_INTERVAL_TICKS)).toEqual([]);
    expect(sim.matchOutcome(P0)).toBe('undecided');
  });

  it('refuses a dead seat its own orders and lets the standing seat keep commanding', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    const winner = personOf(sim, P0);
    const doomed = personOf(sim, P1);
    sim.enqueueSetup({ kind: 'debugKill', target: doomed });
    const survivorOfP1 = personOf(sim, P1, { female: true });
    runTo(sim, FIRST_CHECK_TICK);
    expect(sim.matchOutcome(P1)).toBe('defeat');

    const deadOrder = playerCommand(P1, { kind: 'setStance', entity: survivorOfP1, mode: 0 });
    const liveOrder = playerCommand(P0, { kind: 'setStance', entity: winner, mode: 0 });
    expect(authorizedCommand(sim.world, deadOrder)).toBeUndefined();
    expect(authorizedCommand(sim.world, liveOrder)).toBe(liveOrder.command);
  });

  it('defeats a seat that surrenders at once, never another seat, and lets the rest win at the next check', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    const quitter = personOf(sim, P1);
    sim.enqueue(playerCommand(P1, { kind: 'surrender', player: P0 }));
    sim.enqueue(playerCommand(P1, { kind: 'surrender', player: P1 }));
    sim.step();
    expect(
      sim.events
        .current()
        .filter((event) => event.kind === 'playerSurrendered' || event.kind === 'playerDefeated'),
    ).toEqual([
      { kind: 'playerSurrendered', player: P1 },
      { kind: 'playerDefeated', player: P1 },
    ]);
    expect(sim.matchOutcome(P0)).toBe('undecided');
    expect(
      authorizedCommand(sim.world, playerCommand(P1, { kind: 'setStance', entity: quitter, mode: 0 })),
    ).toBeUndefined();
    expect(runTo(sim, FIRST_CHECK_TICK).map((e) => e.event)).toEqual([{ kind: 'playerWon', player: P0 }]);
    sim.enqueue(playerCommand(P0, { kind: 'surrender', player: P0 }));
    sim.step();
    expect(sim.events.current()).not.toContainEqual({ kind: 'playerSurrendered', player: P0 });
    expect(sim.matchOutcome(P0)).toBe('victory');
  });

  it('waits for a third seat that still holds a man, then defeats it and lets the friends win', () => {
    const sim = fresh();
    declare(sim, [P0, P1, P2]);
    personOf(sim, P0);
    personOf(sim, P1);
    const holdout = personOf(sim, P2);
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });
    expect(runTo(sim, FIRST_CHECK_TICK)).toEqual([]);
    sim.enqueue(adminCommand({ kind: 'debugKill', target: holdout }));
    expect(runTo(sim, FIRST_CHECK_TICK + MATCH_DEATH_CHECK_INTERVAL_TICKS).map((e) => e.event)).toEqual([
      { kind: 'playerDefeated', player: P2 },
      { kind: 'playerWon', player: P0 },
      { kind: 'playerWon', player: P1 },
    ]);
  });

  it('continues a defeated local seat through its own command path and a saved world', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    const winner = personOf(sim, P0);
    const survivor = personOf(sim, P1, { female: true });
    runTo(sim, FIRST_CHECK_TICK);
    const order = playerCommand(P1, { kind: 'setStance', entity: survivor, mode: 0 });
    sim.enqueue(order);
    sim.step();
    expect(sim.world.tryGet(survivor, Stance)).toBeUndefined();
    expect(sim.seatOrdersRefused(P1)).toBe(true);
    sim.enqueue(adminCommand({ kind: 'continueMatch', player: P1 }));
    sim.enqueue(order);
    sim.step();
    expect(sim.world.get(survivor, Stance).mode).toBe(0);
    expect(sim.seatOrdersRefused(P1)).toBe(false);
    expect(sim.matchOutcome(P1)).toBe('defeat');
    expect(sim.matchOutcome(P0)).toBe('victory');
    expect(
      authorizedCommand(sim.world, playerCommand(P1, { kind: 'setStance', entity: winner, mode: 0 })),
    ).toBeUndefined();
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content: testContent(),
    });
    expect(restored.hashState()).toBe(sim.hashState());
    expect(isContinuingMatch(restored.world, P1)).toBe(true);
    restored.enqueue(playerCommand(P1, { kind: 'setStance', entity: survivor, mode: 1 }));
    restored.step();
    expect(restored.world.get(survivor, Stance).mode).toBe(1);
    expect(restored.matchOutcome(P1)).toBe('defeat');
  });

  it('forgets the closing film of a campaign once the seat plays on', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    runTo(sim, FIRST_CHECK_TICK);
    unlockCampaignMap(sim.world, 1, 2);
    requestCampaignVideo(sim.world, 0);
    sim.enqueue(adminCommand({ kind: 'continueMatch', player: P0 }));
    sim.step();
    const [campaign] = [...sim.world.query(MissionCampaign)].map((e) => sim.world.get(e, MissionCampaign));
    expect(campaign).toEqual({ unlockedMaps: [{ campaignId: 1, mapId: 2 }], video: undefined });
  });

  it('does not grant continuation before a result or through a player envelope', () => {
    const sim = fresh();
    declare(sim, [P0, P1]);
    personOf(sim, P0);
    sim.enqueueSetup({ kind: 'continueMatch', player: P0 });
    sim.step();
    expect(isContinuingMatch(sim.world, P0)).toBe(false);
    runTo(sim, FIRST_CHECK_TICK);
    const forged = {
      v: 1,
      origin: 'player',
      player: P1,
      command: { kind: 'continueMatch', player: P1 },
    } as const;
    expect(
      authorizedCommand(sim.world, forged as unknown as Parameters<typeof authorizedCommand>[1]),
    ).toBeUndefined();
    expect(isContinuingMatch(sim.world, P1)).toBe(false);
  });
});
