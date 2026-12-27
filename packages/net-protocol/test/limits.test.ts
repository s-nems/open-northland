import { MAX_VERSION_LABEL_CHARS } from '@open-northland/data';
import {
  CUSTOM_RULE_CHOICES as LOCKSTEP_CUSTOM_RULE_CHOICES,
  MAP_OPTION_COUNTER as LOCKSTEP_MAP_OPTION_COUNTER,
  PEACE_MINUTES as LOCKSTEP_PEACE_MINUTES,
  POPULATION_LIMIT_RANGE as LOCKSTEP_POPULATION_LIMIT_RANGE,
  RESOURCE_YIELD_FACTORS as LOCKSTEP_RESOURCE_YIELD_FACTORS,
  STORAGE_CAPACITY_FACTORS as LOCKSTEP_STORAGE_CAPACITY_FACTORS,
  MAX_MAP_OPTION_CHOICES,
  MAX_ROSTER_NICK_LENGTH,
} from '@open-northland/lockstep';
import {
  COMMAND_ENVELOPE_VERSION,
  components,
  FOG_MODE,
  parseCommandEnvelope,
  SYNC_DOMAINS as SIM_SYNC_DOMAINS,
  TICKS_PER_SECOND as SIM_TICKS_PER_SECOND,
} from '@open-northland/sim';
import { expect, it } from 'vitest';
import {
  CUSTOM_RULE_CHOICES,
  ENVELOPE_VERSION,
  FOG_MODES,
  MAP_OPTION_COUNTER,
  MAX_COMMAND_DEPTH,
  MAX_MAP_OPTIONS,
  MAX_MAP_VERSION_LABEL_LENGTH,
  MAX_NICK_LENGTH,
  MAX_SEATS,
  PEACE_MINUTES,
  POPULATION_LIMIT_RANGE,
  parseClientMessage,
  RESOURCE_YIELD_FACTORS,
  STORAGE_CAPACITY_FACTORS,
  SYNC_DOMAINS,
  TICKS_PER_SECOND,
} from '../src/index.js';

/** The protocol repeats a few of the sim's numbers and names rather than importing them, so that the
 *  relay never loads the sim; this is where the copies are held to the originals. */
it('carries the same tick rate, seat count, envelope version, digest domains and fog modes as the sim', () => {
  expect(TICKS_PER_SECOND).toBe(SIM_TICKS_PER_SECOND);
  expect(MAX_SEATS).toBe(components.MAX_PLAYERS);
  expect(ENVELOPE_VERSION).toBe(COMMAND_ENVELOPE_VERSION);
  expect([...SYNC_DOMAINS].sort()).toEqual([...SIM_SYNC_DOMAINS].sort());
  expect([...FOG_MODES].sort()).toEqual(Object.values(FOG_MODE).sort());
});

it("carries the lobby descriptor's peace lengths, storage, yield and custom rule choices", () => {
  expect(PEACE_MINUTES).toEqual(LOCKSTEP_PEACE_MINUTES);
  expect(STORAGE_CAPACITY_FACTORS).toEqual(LOCKSTEP_STORAGE_CAPACITY_FACTORS);
  expect(RESOURCE_YIELD_FACTORS).toEqual(LOCKSTEP_RESOURCE_YIELD_FACTORS);
  expect(CUSTOM_RULE_CHOICES).toEqual(LOCKSTEP_CUSTOM_RULE_CHOICES);
  expect(POPULATION_LIMIT_RANGE).toEqual(LOCKSTEP_POPULATION_LIMIT_RANGE);
  expect(MAX_MAP_OPTIONS).toBe(MAX_MAP_OPTION_CHOICES);
  expect(MAP_OPTION_COUNTER).toEqual(LOCKSTEP_MAP_OPTION_COUNTER);
});

it('takes the deepest order of the game with room to spare, and none that nests without end', () => {
  const depth = (value: unknown): number =>
    typeof value !== 'object' || value === null ? 0 : 1 + Math.max(0, ...Object.values(value).map(depth));
  const sent = (envelope: unknown) => parseClientMessage({ kind: 'command', envelope, fromTick: 0 });
  const deepest = parseCommandEnvelope({
    v: COMMAND_ENVELOPE_VERSION,
    origin: 'player',
    player: 0,
    command: {
      kind: 'unitOrdersGroup',
      members: [{ entity: 1, actions: [{ kind: 'setJob', jobType: 2, goods: [3] }] }],
    },
  });
  expect(sent(deepest)).toMatchObject({ envelope: deepest });
  expect(MAX_COMMAND_DEPTH).toBeGreaterThanOrEqual(2 * depth(deepest.command));

  const nested = (lists: number): unknown => ({
    ...deepest,
    command: { kind: 'x', lists: JSON.parse(`${'['.repeat(lists)}${']'.repeat(lists)}`) },
  });
  expect(() => sent(nested(MAX_COMMAND_DEPTH - 1))).not.toThrow();
  for (const lists of [MAX_COMMAND_DEPTH, 200_000])
    expect(() => sent(nested(lists))).toThrow(/nested deeper/);
});

it('caps a nick as the roster of a saved session caps it', () => {
  expect(MAX_NICK_LENGTH).toBe(MAX_ROSTER_NICK_LENGTH);
});

it("caps a room's map version label as the map format caps it", () => {
  expect(MAX_MAP_VERSION_LABEL_LENGTH).toBe(MAX_VERSION_LABEL_CHARS);
});
