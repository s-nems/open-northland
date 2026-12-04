import {
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { SCRIPTED_LOOK_MAX_RECIPES, SCRIPTED_LOOK_RECIPE_MAX_CHARS } from '../../../src/components/index.js';
import { type Command, parseCommandEnvelope } from '../../../src/index.js';

/**
 * The per-kind field contract the parser holds an untrusted payload to. Without it a hand-edited log
 * or another player's envelope reaches a handler with a string where a coordinate belongs, and the
 * handler writes state no later read can find.
 */

const SEAT = 2;
const UNIT = 7;

/** One trusted envelope around `command`, the shape an imported log carries. */
function imported(command: Record<string, unknown>): unknown {
  return { v: 2, origin: 'setup', command };
}

function parse(command: Record<string, unknown>): unknown {
  return parseCommandEnvelope(imported(command));
}

describe('command payload contracts', () => {
  it('preserves an optional selected stock good and rejects malformed good ids', () => {
    const command = { kind: 'debugFillStockpile', target: UNIT, goodType: 1 };
    expect(parse(command)).toEqual(imported(command));
    for (const goodType of [1.5, NaN, Infinity, '1']) {
      expect(() => parse({ ...command, goodType })).toThrow(/command.goodType/);
    }
  });

  it('accepts an admin health percentage and rejects malformed values or player authority', () => {
    const command = { kind: 'debugSetHealth', target: UNIT, percent: 1 };
    const envelope = { v: 2, origin: 'admin', command };
    expect(parseCommandEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
    for (const percent of [1.5, NaN, Infinity, '1']) {
      expect(() => parse({ ...command, percent })).toThrow(/command.percent/);
    }
    expect(() => parseCommandEnvelope({ ...envelope, origin: 'player', player: SEAT })).toThrow(
      /may not issue 'debugSetHealth'/,
    );
  });
  it('preserves a finite deposit and a felling marker through the serialized command boundary', () => {
    const command: Extract<Command, { kind: 'placeResource' }> = {
      kind: 'placeResource',
      good: 1,
      x: 4,
      y: 6,
      remaining: 20,
      harvestAtomic: 1,
      deposit: { levels: 3 },
    };
    expect(parseCommandEnvelope(JSON.parse(JSON.stringify(imported({ ...command }))))).toEqual(
      imported({ ...command }),
    );
    expect(() => parse({ ...command, deposit: {} })).toThrow(/deposit: missing field 'levels'/);
    expect(() => parse({ ...command, deposit: { levels: 3, strikesPerUnit: 4 } })).toThrow(
      /deposit: unknown field/,
    );
    const { deposit: _deposit, ...bare } = command;
    const felled = { ...bare, felling: true };
    expect(parse(felled)).toEqual(imported(felled));
    expect(() => parse({ ...command, felling: { chopsLeft: 3 } })).toThrow(/felling/);
  });

  it.each([
    { kind: 'cancelTraining', entity: UNIT },
    { kind: 'explore', entity: UNIT },
    { kind: 'orderNeed', entity: UNIT, need: 'piety' },
    { kind: 'setRegeneration', entity: UNIT, enabled: false },
    { kind: 'unassignBuilder', entity: UNIT },
  ])('round-trips a player $kind order and rejects its malformed entity', (command) => {
    const envelope = { v: 2, origin: 'player', player: SEAT, command };
    expect(parseCommandEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
    expect(() => parseCommandEnvelope({ ...envelope, command: { ...command, entity: 1.5 } })).toThrow(
      /command.entity/,
    );
  });

  it.each([
    { kind: 'assignHouseGroup', members: [{ entity: UNIT }, { entity: UNIT + 1 }], house: UNIT + 2 },
    {
      kind: 'assignWorkerGroup',
      members: [
        { entity: UNIT, jobPriority: [3] },
        { entity: UNIT + 1, jobPriority: [] },
      ],
      building: UNIT + 2,
    },
  ])('round-trips a player $kind order and rejects a malformed member', (command) => {
    const envelope = { v: 2, origin: 'player', player: SEAT, command };
    expect(parseCommandEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
    const [first, ...rest] = command.members;
    const malformed = (member: Record<string, unknown>): unknown => ({
      ...envelope,
      command: { ...command, members: [member, ...rest] },
    });
    expect(() => parseCommandEnvelope(malformed({ ...first, entity: 1.5 }))).toThrow(/members.*entity/);
    expect(() => parseCommandEnvelope(malformed({ ...first, extra: true }))).toThrow(/unknown field/);
    expect(() => parseCommandEnvelope({ ...envelope, command: { ...command, members: UNIT } })).toThrow(
      /command.members/,
    );
  });

  it('refuses a worker group member without its job list', () => {
    expect(() =>
      parse({ kind: 'assignWorkerGroup', members: [{ entity: UNIT }], building: UNIT + 1 }),
    ).toThrow(/missing field 'jobPriority'/);
  });

  it('rejects invalid need orders and regeneration toggles', () => {
    expect(() => parse({ kind: 'orderNeed', entity: UNIT, need: 'unknown' })).toThrow(/command.need/);
    expect(() => parse({ kind: 'setRegeneration', entity: UNIT, enabled: 1 })).toThrow(/command.enabled/);
  });

  it('rejects malformed school, tribute, stance and mission-toggle orders', () => {
    const learn = { kind: 'learn', entity: UNIT, house: UNIT + 1, target: 'job', typeId: 2 };
    expect(parse(learn)).toEqual(imported(learn));
    expect(() => parse({ ...learn, target: 'house' })).toThrow(/command.target/);
    expect(() => parse({ ...learn, typeId: 2.5 })).toThrow(/command.typeId/);
    expect(() => parse({ ...learn, house: 'school' })).toThrow(/command.house/);
    const pay = { kind: 'payTribute', player: SEAT, slot: 3 };
    expect(parse(pay)).toEqual(imported(pay));
    expect(() => parse({ ...pay, slot: 0.5 })).toThrow(/command.slot/);
    expect(() => parse({ kind: 'payTribute', player: SEAT })).toThrow(/missing field 'slot'/);
    const declare = { kind: 'declareDiplomacy', player: SEAT, other: SEAT + 1, state: 'enemy' };
    expect(parse(declare)).toEqual(imported(declare));
    expect(() => parse({ ...declare, state: 'ally' })).toThrow(/command.state/);
    expect(() => parse({ kind: 'setMissionsEnabled', enabled: 'yes' })).toThrow(/command.enabled/);
  });

  it('accepts a payload carrying every optional field of its kind', () => {
    const spawn = {
      kind: 'spawnSettler',
      jobType: 3,
      x: 4,
      y: 6,
      tribe: 1,
      hitpoints: 40,
      scalePct: 150,
      armorClass: 2,
      weaponTypeId: 11,
      equipment: { boots: { goodType: 30 }, tool: null, misc: [{ goodType: 31, degreeOfUsePct: 50 }] },
      moveSpeed: 8,
      owner: 0,
      experience: [[2, 120]],
      gatherGood: 5,
      home: { x: 8, y: 8 },
      workplace: { x: 10, y: 10 },
      paletteRecipes: ['golden weapons', 'red hero shirt'],
    };
    expect(parse(spawn)).toEqual({ v: 2, origin: 'setup', command: spawn });
  });

  it("holds a spawn's palette recipes to a bounded list of bounded names", () => {
    const spawn = { kind: 'spawnSettler', jobType: 3, x: 4, y: 6, tribe: 1 };
    const tooMany = Array.from({ length: SCRIPTED_LOOK_MAX_RECIPES + 1 }, () => 'ghost');
    expect(() => parse({ ...spawn, paletteRecipes: tooMany })).toThrow(/command.paletteRecipes/);
    const tooLong = ['x'.repeat(SCRIPTED_LOOK_RECIPE_MAX_CHARS + 1)];
    expect(() => parse({ ...spawn, paletteRecipes: tooLong })).toThrow(/command.paletteRecipes/);
    expect(() => parse({ ...spawn, paletteRecipes: [7] })).toThrow(/command.paletteRecipes/);
  });

  it("holds a spawn's own hit points and drawn size to the bounds a map may give them", () => {
    const spawn = { kind: 'spawnSettler', jobType: 3, x: 4, y: 6, tribe: 1 };
    for (const hitpoints of [PLACED_HITPOINTS_MIN - 1, PLACED_HITPOINTS_MAX + 1, 2.5])
      expect(() => parse({ ...spawn, hitpoints })).toThrow(/command.hitpoints/);
    for (const scalePct of [PLACED_SCALE_MIN_PCT - 1, PLACED_SCALE_MAX_PCT + 1, 120.5])
      expect(() => parse({ ...spawn, scalePct })).toThrow(/command.scalePct/);
    const bounds = { hitpoints: PLACED_HITPOINTS_MAX, scalePct: PLACED_SCALE_MIN_PCT };
    expect(parse({ ...spawn, ...bounds })).toEqual(imported({ ...spawn, ...bounds }));
  });

  it('refuses a string where a coordinate belongs', () => {
    expect(() => parse({ kind: 'moveUnit', entity: UNIT, x: '3', y: 0 })).toThrow(
      'envelope.command.x: expected an integer, got "3"',
    );
  });

  it('refuses a fractional entity reference', () => {
    expect(() => parse({ kind: 'marry', entity: 1.5 })).toThrow(
      'envelope.command.entity: expected an integer, got 1.5',
    );
  });

  it('refuses a non-finite number', () => {
    expect(() => parse({ kind: 'dropGood', good: 1, x: 0, y: 0, amount: Number.NaN })).toThrow(
      /command\.amount: expected an integer/,
    );
    expect(() => parse({ kind: 'dropGood', good: 1, x: 0, y: 0, amount: Number.POSITIVE_INFINITY })).toThrow(
      /command\.amount: expected an integer/,
    );
  });

  it('refuses integers that cannot be represented exactly', () => {
    expect(() => parse({ kind: 'moveUnit', entity: UNIT, x: 1e30, y: 0 })).toThrow(
      /command\.x: expected an integer/,
    );
  });

  it('refuses an array whose elements are not all of the declared type', () => {
    expect(() => parse({ kind: 'setProductionGoods', entity: UNIT, goods: [1, '2'] })).toThrow(
      'envelope.command.goods[1]: expected an integer, got "2"',
    );
    expect(() => parse({ kind: 'setProductionGoods', entity: UNIT, goods: 1 })).toThrow(
      /command\.goods: expected an array/,
    );
  });

  it('holds a production counter order to whole numbers', () => {
    const command = { kind: 'setProductionCount', entity: UNIT, goodType: 3, count: 4 };
    expect(parse(command)).toEqual(imported(command));
    expect(() => parse({ ...command, count: 1.5 })).toThrow(/command\.count: expected an integer/);
  });

  it('holds the limits of a trade import mark to non-negative whole numbers', () => {
    const command = {
      kind: 'setTradeImportLimits',
      entity: UNIT,
      house: UNIT + 1,
      good: 1,
      upTo: 20,
      keep: 0,
    };
    expect(parse(command)).toEqual(imported(command));
    expect(() => parse({ ...command, upTo: -1 })).toThrow(/command\.upTo: expected a non-negative integer/);
    expect(() => parse({ ...command, keep: -1 })).toThrow(/command\.keep: expected a non-negative integer/);
    expect(() => parse({ ...command, keep: 1.5 })).toThrow(/command\.keep/);
  });

  it('holds the limits of a trade agreement to non-negative whole numbers', () => {
    const command = { kind: 'setTradeAgreementLimits', entity: UNIT, giveKeep: 2, takeUpTo: 0 };
    expect(parse(command)).toEqual(imported(command));
    expect(() => parse({ ...command, giveKeep: -1 })).toThrow(
      /command\.giveKeep: expected a non-negative integer/,
    );
    expect(() => parse({ ...command, takeUpTo: 1.5 })).toThrow(/command\.takeUpTo/);
  });

  it('holds a command string to a bounded plain string', () => {
    const spawn = { kind: 'spawnSettler', jobType: 3, x: 4, y: 6, tribe: 1 };
    const named = (name: unknown) => ({ ...spawn, paletteRecipes: [name] });
    expect(() => parse(named(7))).toThrow(/expected a string, got 7/);
    expect(() => parse(named('x'.repeat(SCRIPTED_LOOK_RECIPE_MAX_CHARS + 1)))).toThrow(
      `expected at most ${SCRIPTED_LOOK_RECIPE_MAX_CHARS} characters`,
    );
    expect(() => parse(named('Rag\nnar'))).toThrow('expected no control characters');
    expect(parse(named('ż'.repeat(SCRIPTED_LOOK_RECIPE_MAX_CHARS)))).toBeDefined();
  });

  it('names a placed house by its look and an authored stage', () => {
    const command = { kind: 'placeBuilding', look: 4, x: 0, y: 0, stage: 2 };
    expect(parse(command)).toEqual(imported(command));
    expect(() => parse({ ...command, look: 1.5 })).toThrow(/command\.look/);
    expect(() => parse({ ...command, stage: -1 })).toThrow(/command\.stage/);
    expect(() => parse({ ...command, tribe: 1 })).toThrow("unknown field 'tribe'");
  });

  it('refuses a value outside a fixed set', () => {
    expect(() => parse({ kind: 'makeChild', entity: UNIT, child: 'other' })).toThrow(
      'envelope.command.child: expected one of female, male, got "other"',
    );
    expect(() => parse({ kind: 'setDiplomacy', from: 0, to: 1, state: 'ally' })).toThrow(
      /command\.state: expected one of friend, neutral, enemy/,
    );
  });

  it('names the path into a nested payload record', () => {
    expect(() => parse({ kind: 'spawnSettler', jobType: 0, x: 0, y: 0, tribe: 1, home: { x: 4 } })).toThrow(
      "envelope.command.home: missing field 'y'",
    );
    expect(() =>
      parse({ kind: 'spawnSettler', jobType: 0, x: 0, y: 0, tribe: 1, experience: [[1]] }),
    ).toThrow(/command\.experience\[0\]: expected 2 entries/);
  });

  it('refuses a missing required field and accepts an absent optional one', () => {
    expect(() => parse({ kind: 'moveUnit', entity: UNIT, x: 0 })).toThrow(
      "envelope.command: missing field 'y'",
    );
    expect(parse({ kind: 'spawnAnimalHerd', tribe: 4, x: 1, y: 2 })).toBeDefined();
  });

  it('refuses a field the kind does not declare', () => {
    // The authority gate reads `owner` and `player` with `in`, so a payload may not smuggle in a name
    // of its own.
    expect(() => parse({ kind: 'marry', entity: UNIT, owner: SEAT })).toThrow(
      "envelope.command: unknown field 'owner'",
    );
    expect(() => parse({ kind: 'marry', entity: UNIT, player: SEAT })).toThrow(
      "envelope.command: unknown field 'player'",
    );
  });

  it('accepts an explicit null only where the kind allows one', () => {
    expect(parse({ kind: 'setGatherGood', entity: UNIT, goodType: null })).toBeDefined();
    expect(() => parse({ kind: 'setGatherGood', entity: UNIT, goodType: 'wood' })).toThrow(
      /command\.goodType: expected an integer/,
    );
    expect(() => parse({ kind: 'setJob', entity: UNIT, jobType: null })).toThrow(
      /command\.jobType: expected an integer/,
    );
  });
});
