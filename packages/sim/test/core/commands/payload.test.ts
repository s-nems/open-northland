import {
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { SCRIPTED_LOOK_MAX_RECIPES, SCRIPTED_LOOK_RECIPE_MAX_CHARS } from '../../../src/components/index.js';
import { parseCommandEnvelope } from '../../../src/index.js';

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
