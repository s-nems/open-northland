import { describe, expect, it } from 'vitest';
import {
  CUSTOM_RULE_CHOICES,
  CUSTOM_RULE_NAMES,
  DAY_NIGHT_MODES,
  type GameSession,
  machineSeatsOf,
  NO_RULE_OVERRIDES,
  orderedSeats,
  PEACE_MINUTES,
  POPULATION_LIMIT_RANGE,
  parseGameSession,
  RESOURCE_YIELD_FACTORS,
  STORAGE_CAPACITY_FACTORS,
  seatColourOf,
  WEATHER_MODES,
} from '../../src/index.js';

/**
 * The descriptor is what a relay broadcasts and a menu builds a world from, so it has to survive a
 * JSON round trip unchanged and refuse anything that would assemble a different world in silence.
 */

function session(over: Partial<GameSession> = {}): GameSession {
  return {
    world: { kind: 'map', mapId: 'magiczny_las' },
    seed: 7,
    seats: [
      { player: 0, mode: 'human', color: 7 },
      { player: 1, mode: 'computer', color: 4 },
      { player: 2, mode: 'idle', color: 9 },
    ],
    localSeat: 0,
    rules: { ...NO_RULE_OVERRIDES, fog: 1, progression: true, weather: 'map' },
    speed: 1,
    ...over,
  };
}

function roundTrip(value: GameSession): GameSession {
  return parseGameSession(JSON.parse(JSON.stringify(value)));
}

describe('game session descriptor', () => {
  it('survives a plain JSON round trip', () => {
    expect(roundTrip(session())).toEqual(session());
    const scene = session({ world: { kind: 'scene', sceneId: 'sandbox' }, seats: [] });
    expect(roundTrip(scene)).toEqual(scene);
    const observer = session({ localSeat: 'observer' });
    expect(roundTrip(observer)).toEqual(observer);
  });

  it('holds the roster to the ascending order world assembly follows', () => {
    const shuffled = [
      { player: 2, mode: 'idle', color: 9 },
      { player: 0, mode: 'human', color: 7 },
    ] as const;
    expect(orderedSeats(shuffled).map((seat) => seat.player)).toEqual([0, 2]);
    expect(() => parseGameSession(session({ seats: shuffled }))).toThrow(/ascending/);
  });

  it('round-trips the fallback map while requiring a scene name', () => {
    const fallback = session({ world: { kind: 'map', mapId: '' } });
    expect(roundTrip(fallback)).toEqual(fallback);
    expect(() => roundTrip(session({ world: { kind: 'scene', sceneId: '' } }))).toThrow(/world.sceneId/);
    for (const mapId of ['map\nname', '\u0000', 'map\u202ename', 'map\uffff']) {
      expect(() => roundTrip(session({ world: { kind: 'map', mapId } }))).toThrow(/world.mapId/);
    }
    // Unassigned as of Unicode 17.
    const newer = session({ world: { kind: 'map', mapId: 'map\u{1faff}' } });
    expect(roundTrip(newer)).toEqual(newer);
  });

  it('preserves a chosen civilization and omits it when the map keeps its own', () => {
    const configured = session({
      seats: [
        { player: 0, mode: 'human', color: 0, tribe: 4 },
        { player: 1, mode: 'computer', color: 1 },
      ],
    });
    expect(roundTrip(configured)).toEqual(configured);
    expect(roundTrip(configured).seats[1]).not.toHaveProperty('tribe');
    for (const tribe of [0, -1, 1.5, '4', null]) {
      expect(() =>
        parseGameSession({ ...session(), seats: [{ player: 0, mode: 'human', color: 0, tribe }] }),
      ).toThrow(/tribe/);
    }
  });

  it('preserves a computer seat’s level and refuses one on any other seat', () => {
    const configured = session({
      seats: [
        { player: 0, mode: 'human', color: 0 },
        { player: 1, mode: 'computer', color: 1, difficulty: 'easy' },
      ],
    });
    expect(roundTrip(configured)).toEqual(configured);
    expect(() =>
      parseGameSession({ ...session(), seats: [{ player: 0, mode: 'human', color: 0, difficulty: 'easy' }] }),
    ).toThrow(/difficulty/);
    expect(() =>
      parseGameSession({
        ...session(),
        seats: [{ player: 0, mode: 'computer', color: 0, difficulty: 'brutal' }],
      }),
    ).toThrow(/difficulty/);
  });

  it('carries a duel of exactly two human seats and refuses any other', () => {
    const human = (player: number) => ({ player, mode: 'human' as const, color: player });
    const guard = { player: 2, mode: 'map-ai' as const, color: 2 };
    const duel = session({ seats: [human(0), human(1), guard], duel: true });
    expect(roundTrip(duel)).toEqual(duel);
    expect(roundTrip(session())).not.toHaveProperty('duel');
    expect(() => parseGameSession({ ...duel, duel: false })).toThrow(/duel/);
    expect(() => parseGameSession({ ...duel, seats: [human(0), guard] })).toThrow(/two human seats/);
    expect(() => parseGameSession({ ...duel, seats: [human(0), human(1), human(2)] })).toThrow(
      /two human seats/,
    );
  });

  it('refuses a payload that would assemble a different world', () => {
    expect(() => parseGameSession(session({ seed: 1.5 }))).toThrow(/seed/);
    expect(() => parseGameSession(session({ speed: 0 }))).toThrow(/speed/);
    expect(() => parseGameSession({ ...session(), world: { kind: 'lobby' } })).toThrow(/world.kind/);
    expect(() => parseGameSession({ ...session(), localSeat: 'spectator' })).toThrow(/localSeat/);
    expect(() => parseGameSession({ ...session(), seats: [{ player: 0, mode: 'robot', color: 0 }] })).toThrow(
      /seat mode/,
    );
    expect(() =>
      parseGameSession({
        ...session(),
        seats: [
          { player: 1, mode: 'computer', color: 0 },
          { player: 1, mode: 'idle', color: 1 },
        ],
      }),
    ).toThrow(/ascending/);
    expect(() =>
      parseGameSession({ ...session(), seats: [{ player: 0, mode: 'human', color: -1 }] }),
    ).toThrow(/negative colour/);
    expect(() => parseGameSession({ ...session(), rules: { fog: 'classic' } })).toThrow(/rules.fog/);
  });

  it('rejects unsafe integers and undefined fog modes', () => {
    expect(() => parseGameSession(session({ seed: 1e30 }))).toThrow(/seed/);
    expect(() =>
      parseGameSession(
        session({
          rules: { ...NO_RULE_OVERRIDES, fog: 9 },
        }),
      ),
    ).toThrow(/rules.fog/);
  });

  it('reads every day and night mode and null, and refuses an unknown or missing one', () => {
    const rules = { fog: null, progression: null, needs: null, weather: null };
    for (const dayNight of [...DAY_NIGHT_MODES, null]) {
      const full = { ...NO_RULE_OVERRIDES, dayNight };
      expect(roundTrip(session({ rules: full })).rules.dayNight).toBe(dayNight);
    }
    expect(() => parseGameSession({ ...session(), rules: { ...rules, dayNight: 'dusk' } })).toThrow(
      /rules.dayNight/,
    );
    expect(() => parseGameSession({ ...session(), rules })).toThrow(/rules.dayNight/);
  });

  it('reads every weather mode and null, and refuses an unknown or missing one', () => {
    for (const weather of [...WEATHER_MODES, null]) {
      const rules = { ...NO_RULE_OVERRIDES, weather };
      expect(roundTrip(session({ rules })).rules.weather).toBe(weather);
    }
    const rules = { fog: null, progression: null, needs: null };
    expect(() => parseGameSession({ ...session(), rules: { ...rules, weather: 'rain' } })).toThrow(
      /rules.weather/,
    );
    expect(() => parseGameSession({ ...session(), rules })).toThrow(/rules.weather/);
  });

  it('reads every peace length and null, and refuses a length the lobby does not offer', () => {
    const { peace: _peace, ...rules } = session().rules;
    for (const peace of [...PEACE_MINUTES, null]) {
      expect(roundTrip(session({ rules: { ...rules, peace } })).rules.peace).toBe(peace);
    }
    expect(() => parseGameSession({ ...session(), rules: { ...rules, peace: 50 } })).toThrow(/rules.peace/);
    expect(() => parseGameSession({ ...session(), rules })).toThrow(/rules.peace/);
  });

  it('reads every storage factor and null, and refuses one the lobby does not offer', () => {
    const { storageCapacity: _storage, ...rules } = session().rules;
    for (const storageCapacity of [...STORAGE_CAPACITY_FACTORS, null]) {
      const read = roundTrip(session({ rules: { ...rules, storageCapacity } }));
      expect(read.rules.storageCapacity).toBe(storageCapacity);
    }
    expect(() => parseGameSession({ ...session(), rules: { ...rules, storageCapacity: 4 } })).toThrow(
      /rules.storageCapacity/,
    );
    expect(() => parseGameSession({ ...session(), rules })).toThrow(/rules.storageCapacity/);
  });

  it.each(['basicYield', 'oreYield'] as const)(
    'reads every %s factor and null, and refuses another',
    (field) => {
      const { [field]: _yield, ...rules } = session().rules;
      for (const factor of [...RESOURCE_YIELD_FACTORS, null]) {
        const read = roundTrip(session({ rules: { ...session().rules, [field]: factor } }));
        expect(read.rules[field]).toBe(factor);
      }
      expect(() => parseGameSession({ ...session(), rules: { ...rules, [field]: 1 } })).toThrow(
        new RegExp(`rules.${field}`),
      );
      expect(() => parseGameSession({ ...session(), rules })).toThrow(new RegExp(`rules.${field}`));
    },
  );

  it('reads every custom rule at its offered values and null, and refuses a value off its steps', () => {
    for (const rule of CUSTOM_RULE_NAMES) {
      const offered =
        rule === 'populationLimit'
          ? [POPULATION_LIMIT_RANGE.least, POPULATION_LIMIT_RANGE.most]
          : rule === 'aiLoot' || rule === 'playerLoot'
            ? [false]
            : CUSTOM_RULE_CHOICES[rule];
      for (const value of [...offered, null]) {
        expect(roundTrip(session({ rules: { ...session().rules, [rule]: value } })).rules[rule]).toBe(value);
      }
      const { [rule]: _rule, ...rules } = session().rules;
      expect(() => parseGameSession({ ...session(), rules })).toThrow(new RegExp(`rules.${rule}`));
    }
    // The standard game is null, never its own number or true; a percent keeps to its steps.
    for (const [rule, value] of [
      ['aiDamage', 100],
      ['playerHitpoints', 105],
      ['needsRate', 310],
      ['buildingCost', 4],
      ['populationLimit', POPULATION_LIMIT_RANGE.least - 1],
      ['aiLoot', true],
      ['playerLoot', true],
    ] as const) {
      expect(() => parseGameSession({ ...session(), rules: { ...session().rules, [rule]: value } })).toThrow(
        new RegExp(`rules.${rule}`),
      );
    }
  });

  it('reads what was picked of the map’s options, and refuses what no map could offer', () => {
    const options = { ct1: 2, sc3: -1 };
    expect(roundTrip(session({ options })).options).toEqual(options);
    const many = Object.fromEntries(Array.from({ length: 17 }, (_, at) => [`ct${at}`, 0]));
    for (const refused of [
      { x1: 2 },
      JSON.parse('{"__proto__":1}'),
      { ct1: 1.5 },
      { ct1: 2 ** 31 },
      many,
      [1],
    ])
      expect(() => parseGameSession({ ...session(), options: refused })).toThrow(/options/);
  });

  it('reads the roster the way the entry consumes it', () => {
    const colourOf = seatColourOf(session());
    expect(colourOf(1)).toBe(4);
    expect(colourOf(5)).toBe(5); // off-roster keeps its slot id
    expect(seatColourOf(session({ seats: [] }))(3)).toBe(3);
    expect(machineSeatsOf(session())).toEqual([1]);
  });
});
