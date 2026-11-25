import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GoalLine,
  lineFields,
  ResultLine,
  type TypedGoal,
  type TypedResult,
} from '../../src/map-format/lines.js';

type Line<Op> = Extract<TypedGoal | TypedResult, { op: Op }>;

describe('typed-line table', () => {
  it("stores each parameter as its kind's field, a point and the range after it as one, and an opcode's override", () => {
    const rows = [
      ['FindPosByHumans', 'humanId', 'point', 'range'],
      ['SetWeather', 'point', 'range', 'flag', 'amount'],
    ] as const;
    const fields = lineFields(rows, {
      SetWeather: {
        'point+range': { field: 'square', value: 'square' },
        flag: { field: 'snow', value: 'flag' },
      },
    });
    expect(fields).toEqual({
      FindPosByHumans: [
        { name: 'people', value: 'people', params: ['humanId'] },
        { name: 'area', value: 'area', params: ['point', 'range'] },
      ],
      SetWeather: [
        { name: 'square', value: 'square', params: ['point', 'range'] },
        { name: 'snow', value: 'flag', params: ['flag'] },
        { name: 'amount', value: 'integer', params: ['amount'] },
      ],
    });
  });

  it('refuses a row it cannot store: two parameters under one name, or half of a pair', () => {
    expect(() =>
      lineFields([['Twice', 'player', 'otherPlayer']], {
        Twice: { otherPlayer: { field: 'player', value: 'seat' } },
      }),
    ).toThrow('Twice: two parameters store as player');
    expect(() => lineFields([['Alone', 'mapId']], {})).toThrow('Alone: mapId stands without its pair');
  });

  it('holds every field of the opcode, an unfilled one as null, and no other', () => {
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', people: null, area: 'a2' }).success).toBe(true);
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', area: 'a2' }).success).toBe(false);
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', people: 'g3', area: 'a2', range: 4 }).success).toBe(
      false,
    );
    expect(GoalLine.safeParse({ op: 'MissionWon', player: 0 }).success).toBe(false);
    expect(GoalLine.safeParse({ op: 'raw', tokens: ['NumberOfHumansNearPos', '0', '64'] }).success).toBe(
      true,
    );
    expect(GoalLine.safeParse({ op: 'raw', tokens: [] }).success).toBe(false);
  });

  it('takes a square for SetWeather and refuses an area', () => {
    const square = { op: 'SetWeather', square: 'sq1', snow: true, density: 50 };
    expect(ResultLine.safeParse(square).success).toBe(true);
    expect(ResultLine.safeParse({ ...square, square: 'a1' }).success).toBe(false);
    expect(ResultLine.safeParse({ op: 'SetWeather', area: 'a1', snow: true, density: 50 }).success).toBe(
      false,
    );
  });

  it('types each typed line as its table stores it', () => {
    expectTypeOf<Line<'SetWeather'>>().toEqualTypeOf<{
      readonly op: 'SetWeather';
      readonly square: `sq${number}` | null;
      readonly snow: boolean | null;
      readonly density: number | null;
    }>();
    expectTypeOf<Line<'MoveUnitsInArea'>>().toEqualTypeOf<{
      readonly op: 'MoveUnitsInArea';
      readonly player: number | 'wild' | null;
      readonly area: `a${number}` | null;
      readonly destination: `p${number}` | null;
    }>();
    expectTypeOf<Line<'StartSubMission'>['map']>().toEqualTypeOf<
      `s${number}` | { campaign: number; mission: number } | null
    >();
    expectTypeOf<Line<'ExploreArea'>['area']>().toEqualTypeOf<`a${number}` | 'wholeMap' | null>();
    expectTypeOf<Line<'BuildHumans'>['people']>().toEqualTypeOf<`g${number}` | 'untagged' | 'keep' | null>();
  });

  it('takes a named value only where its opcode reads it', () => {
    const accepts = (line: object) => ResultLine.safeParse(line).success;
    expect(accepts({ op: 'InfoClear', player: 'every', line: 4 })).toBe(true);
    expect(accepts({ op: 'InfoClear', player: 'wild', line: 4 })).toBe(false);
    expect(accepts({ op: 'MissionWon', player: 'every' })).toBe(false);
    expect(accepts({ op: 'ExploreArea', player: 0, area: 'wholeMap' })).toBe(true);
    expect(accepts({ op: 'HealHumansInArea', area: 'wholeMap' })).toBe(false);
    expect(accepts({ op: 'StartSubMission', map: 's1' })).toBe(true);
    expect(accepts({ op: 'AllowMap', map: 's1' })).toBe(false);
    expect(accepts({ op: 'AllowMap', map: { campaign: 2, mission: 5 } })).toBe(true);
    expect(
      GoalLine.safeParse({ op: 'BuildHumans', player: 0, job: 'carrier', amount: 3, people: 'keep' }).success,
    ).toBe(true);
    expect(GoalLine.safeParse({ op: 'HumansDied', people: 'keep' }).success).toBe(false);
  });
});
