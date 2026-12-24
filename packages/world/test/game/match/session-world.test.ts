import type { MapDiplomacy } from '@open-northland/data';
import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { components, FOG_MODE, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { meadowMap } from '../../../../content/test/support/world-maps.js';
import { sessionWorldOptions } from '../../../src/game/match/session-world.js';
import { buildMapWorld } from '../../../src/game/world/map-world.js';
import { mapScriptWorld } from '../../../src/game/world/mission-script.js';
import { loweredScript } from '../../support/lowered-script.js';

const SESSION: GameSession = {
  world: { kind: 'map', mapId: 'synthetic' },
  seed: 7,
  localSeat: 0,
  speed: 1,
  rules: { ...NO_RULE_OVERRIDES, fog: FOG_MODE.CLASSIC, alliedVision: true },
  seats: [
    { player: 0, mode: 'human', color: 0 },
    { player: 1, mode: 'human', color: 1 },
    { player: 2, mode: 'computer', color: 2 },
    { player: 3, mode: 'idle', color: 3 },
  ],
};

/** Players 0 and 1 allied by the map, both hostile to 2. */
const AUTHORED: readonly MapDiplomacy[] = [
  { from: 0, to: 1, state: 'friend' },
  { from: 1, to: 0, state: 'friend' },
  { from: 0, to: 2, state: 'enemy' },
];

describe('session world options', () => {
  it('counts every roster seat the lobby left on the map, idle ones included, whatever decides', () => {
    const absent: GameSession = {
      ...SESSION,
      seats: [...SESSION.seats, { player: 4, mode: 'absent', color: 4 }],
    };
    expect(sessionWorldOptions(absent, null, {}).absentSeats).toEqual([4]);
    // Without a roster the session's played seats stand in: the humans and the AI, not the idle seat.
    expect(sessionWorldOptions(absent, null, {}).matchParticipants).toEqual([0, 1, 2]);
    const roster = [0, 1, 2, 3, 4, 5];
    const scripted = sessionWorldOptions(absent, null, { victory: 'script', participants: roster });
    expect(scripted.matchParticipants).toEqual([0, 1, 2, 3, 5]);
    const survivors = sessionWorldOptions(absent, null, {
      victory: 'goals',
      goals: [{ kind: 'lastStanding' }],
      participants: roster,
    });
    expect(survivors.matchParticipants).toEqual([0, 1, 2, 3, 5]);
  });

  it.each([
    { map: 'a multiplayer map', rows: { multiplayer: { slotOptions: [], hiddenSlots: [], other: [] } } },
    { map: 'a map without a goal table', rows: {} },
  ])('counts the two people alone in a duel on $map, whatever the map puts in the match', ({ rows }) => {
    const slot = (player: number) => ({ player, type: 'human' as const, tribeId: 1, colorId: player });
    const script = loweredScript({
      players: SESSION.seats.map((seat) => slot(seat.player)),
      misc: [{ section: 'playermisc', key: 'playerneverdies', values: ['1'] }],
      ...rows,
    });
    const world = mapScriptWorld(script, null);
    const rulesOf = (session: GameSession) =>
      buildMapWorld({
        map: meadowMap(2, 2),
        ir: {},
        seed: SESSION.seed,
        content: {},
        playerRoster: script.players,
        script: world,
        ...sessionWorldOptions(session, script, world),
      }).sim.matchRules();
    expect(rulesOf({ ...SESSION, duel: true })).toEqual({
      participants: [0, 1],
      victory: 'goals',
      lastStanding: true,
    });
    expect(rulesOf(SESSION).participants).toEqual([0, 2, 3]);
  });

  it('starts a counter at what was picked of the map’s options', () => {
    const script = {
      ...loweredScript({}),
      counters: [1],
      options: [{ counter: 'ct1', index: 0, values: [1, 4] }],
    };
    expect(sessionWorldOptions({ ...SESSION, options: { ct1: 4 } }, script, {}).counterStarts).toEqual([4]);
    expect('counterStarts' in sessionWorldOptions(SESSION, script, {})).toBe(false);
  });

  it("counts an idle seat as unplayed on a multiplayer map only, where it is a player's seat nobody took", () => {
    const slot = (player: number) => ({ player, type: 'human' as const, tribeId: 1, colorId: player });
    const players = SESSION.seats.map((seat) => slot(seat.player));
    const campaign = loweredScript({ players });
    const multiplayer = loweredScript({
      players,
      multiplayer: {
        slotOptions: players.map(({ player }) => ({ player, allowed: ['human', 'ai', 'none'] })),
        hiddenSlots: [],
        other: [],
      },
    });
    expect(sessionWorldOptions(SESSION, campaign, {}).idleSeats).toEqual([]);
    expect(sessionWorldOptions(SESSION, multiplayer, {}).idleSeats).toEqual([3]);
  });

  it('binds the humans, idle and lobby computer seats in the peace, never a map AI or an absent seat', () => {
    const slot = (player: number, type: 'human' | 'ai') => ({ player, type, tribeId: 1, colorId: player });
    // Seat 5 is the map's own computer player: an AI slot no person may claim.
    const script = loweredScript({
      players: [...SESSION.seats.map((seat) => slot(seat.player, 'human')), slot(5, 'ai')],
    });
    const session: GameSession = {
      ...SESSION,
      seats: [
        ...SESSION.seats,
        { player: 4, mode: 'absent', color: 4 },
        { player: 5, mode: 'computer', color: 5 },
        { player: 6, mode: 'map-ai', color: 6 },
      ],
    };
    expect(sessionWorldOptions(session, script, {}).peaceSeats).toEqual([0, 1, 2, 3]);
  });

  it('opens the session peace among the seats it binds that are on the map, and none without the rule', () => {
    const PEACE_MINUTES = 30;
    const build = (peace: typeof PEACE_MINUTES | null) =>
      buildMapWorld({
        map: meadowMap(2, 2),
        ir: {},
        seed: SESSION.seed,
        content: {},
        machineSeats: [],
        assistantSeats: [],
        ...SESSION.rules,
        peace,
        peaceSeats: [0, 1, 3],
        absentSeats: [3],
      }).sim;
    const sim = build(PEACE_MINUTES);
    expect(sim.peaceHoldsUntilTick()).toBe(PEACE_MINUTES * TICKS_PER_MINUTE);
    expect(sim.atPeace(0, 1)).toBe(true);
    expect(sim.atPeace(0, 3)).toBe(false);
    expect(sim.atPeace(0, 2)).toBe(false);
    const none = build(null);
    expect(none.peaceHoldsUntilTick()).toBeNull();
    expect(none.commands.log.some((entry) => entry.command.kind === 'setPeaceTime')).toBe(false);
  });

  it('joins the map allies into one fog mask under the rule once they have met', () => {
    const { sim } = buildMapWorld({
      map: meadowMap(2, 2),
      ir: {},
      seed: SESSION.seed,
      content: {},
      machineSeats: [],
      assistantSeats: [],
      ...SESSION.rules,
      diplomacy: AUTHORED,
    });
    sim.step();
    expect(components.diplomacyStance(sim.world, 0, 1)).toBe('friend');
    expect(sim.fog?.visionGroupOf(1)).toBe(1);
    components.recordContact(sim.world, 0, 1);
    components.recordContact(sim.world, 1, 0);
    sim.run(5);
    expect(sim.fog?.visionGroupOf(1)).toBe(0);
    expect(sim.fog?.visionGroupOf(2)).toBe(2);
  });
});
