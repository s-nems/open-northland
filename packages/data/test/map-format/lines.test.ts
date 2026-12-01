import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GOAL_FIELDS,
  GoalLine,
  lineSchema,
  lineTable,
  RESULT_FIELDS,
  ResultLine,
  storedIn,
} from '../../src/map-format/lines.js';
import { type LineScope, lowerFields, lowerGoal, lowerResult } from '../../src/map-format/lower/lines.js';
import { decodeOriginalGoal, decodeOriginalResult } from '../../src/missions/decode.js';
import { MISSION_GOALS, MISSION_RESULTS } from '../../src/missions/opcodes.js';

type Line<Op> = Extract<GoalLine | ResultLine, { op: Op }>;

const NO_PARTS = { overrides: {}, names: {}, own: {}, added: {} };
const NOTHING: LineScope = {
  places: new Map(),
  groups: new Map(),
  rules: new Map(),
  signals: new Map(),
  tributes: new Map(),
  subMaps: [],
};

describe('typed-line table', () => {
  it("stores each parameter as its kind's field, a point and the range after it as one, and an opcode's override", () => {
    const rows = [
      ['FindPosByHumans', 'humanId', 'point', 'range'],
      ['SetWeather', 'point', 'range', 'flag', 'amount'],
    ] as const;
    const table = lineTable(rows, {
      ...NO_PARTS,
      overrides: {
        SetWeather: {
          'point+range': { field: 'square', value: 'square' },
          flag: { field: 'snow', value: 'flag' },
        },
      },
      names: { SetWeather: 'Weather' },
    });
    expect(table.fields).toEqual({
      FindPosByHumans: [
        { name: 'people', value: 'people', into: ['humanId'] },
        { name: 'area', value: 'area', into: ['point', 'range'] },
      ],
      Weather: [
        { name: 'square', value: 'square', into: ['point', 'range'] },
        { name: 'snow', value: 'flag', into: ['flag'] },
        { name: 'amount', value: 'count', into: ['amount'] },
      ],
    });
    expect(table.opcodes).toEqual({ FindPosByHumans: 'FindPosByHumans', Weather: 'SetWeather' });
  });

  it("takes a kind of our own by its fields alone, which no row of the original's tables gives", () => {
    const table = lineTable([['None']], {
      ...NO_PARTS,
      own: { Praise: [{ field: 'people', value: 'people', into: 'humanId' }] },
    });
    expect(table.fields).toEqual({
      None: [],
      Praise: [{ name: 'people', value: 'people', into: ['humanId'] }],
    });
    expect(table.opcodes).toEqual({ None: 'None', Praise: 'Praise' });
  });

  it('refuses a table it cannot store: two parameters under one name, half of a pair, a name twice', () => {
    expect(() =>
      lineTable([['Twice', 'player', 'otherPlayer']], {
        ...NO_PARTS,
        overrides: { Twice: { otherPlayer: { field: 'player', value: 'seat' } } },
      }),
    ).toThrow('Twice: two parameters store as player');
    expect(() => lineTable([['Alone', 'mapId']], NO_PARTS)).toThrow('Alone: mapId stands without its pair');
    expect(() => lineTable([['None']], { ...NO_PARTS, own: { None: [] } })).toThrow(
      'two kinds are named None',
    );
  });

  it('holds every field of the kind, an unfilled one as null, and no other', () => {
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', people: null, area: 'a2' }).success).toBe(true);
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', area: 'a2' }).success).toBe(false);
    expect(GoalLine.safeParse({ op: 'FindPosByHumans', people: 'g3', area: 'a2', range: 4 }).success).toBe(
      false,
    );
    expect(GoalLine.safeParse({ op: 'MissionWon', player: 0 }).success).toBe(false);
  });

  it('holds no line kept as written, and no kind under the name the original spells it by', () => {
    const raw = { op: 'raw', tokens: ['NumberOfHumansNearPos', '0', '64'] };
    expect(GoalLine.safeParse(raw).success).toBe(false);
    expect(ResultLine.safeParse(raw).success).toBe(false);
    const gate = { player: 0, point: 'p1', open: true };
    expect(ResultLine.safeParse({ op: 'SetWallGate', ...gate }).success).toBe(true);
    expect(ResultLine.safeParse({ op: '1 Open/0 CloseWallGate', ...gate }).success).toBe(false);
    expect(ResultLine.safeParse({ op: 'PlayVideoAndQuit', film: 0 }).success).toBe(true);
    expect(ResultLine.safeParse({ op: 'Mission quit and play video', film: 0 }).success).toBe(false);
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
    expectTypeOf<Line<'EquipHumans'>>().toEqualTypeOf<{
      readonly op: 'EquipHumans';
      readonly people: `g${number}` | 'untagged' | null;
      readonly good: string | null;
    }>();
    expectTypeOf<Line<'False'>>().toEqualTypeOf<{ readonly op: 'False' }>();
    expectTypeOf<Line<'StartSubMission'>['map']>().toEqualTypeOf<
      `s${number}` | { campaign: number; mission: number } | null
    >();
    expectTypeOf<Line<'ExploreArea'>['area']>().toEqualTypeOf<`a${number}` | 'wholeMap' | null>();
    expectTypeOf<Line<'BuildHumans'>['people']>().toEqualTypeOf<`g${number}` | 'none' | 'keep' | null>();
    expectTypeOf<Line<'ChangeAnimalPlayerIdInArea'>['limit']>().toEqualTypeOf<number | 'all' | null>();
    expectTypeOf<Line<'PlayerAttackedByPlayer'>>().toEqualTypeOf<{
      readonly op: 'PlayerAttackedByPlayer';
      readonly victim: number | 'wild' | null;
      readonly attacker: number | 'wild' | null;
    }>();
  });

  it('takes a named value only where its kind reads it', () => {
    const accepts = (line: object) => ResultLine.safeParse(line).success;
    expect(accepts({ op: 'InfoClear', player: 'every', line: 4 })).toBe(true);
    expect(accepts({ op: 'InfoClear', player: 'wild', line: 4 })).toBe(false);
    expect(accepts({ op: 'MissionWon', player: 'every' })).toBe(false);
    expect(accepts({ op: 'ExploreArea', player: 0, area: 'wholeMap' })).toBe(true);
    expect(accepts({ op: 'HealHumansInArea', area: 'wholeMap' })).toBe(false);
    expect(accepts({ op: 'SetGuiMarker', marker: 1, point: 'clear' })).toBe(true);
    expect(accepts({ op: 'SetCameraPosition', point: 'clear' })).toBe(false);
    expect(accepts({ op: 'StartSubMission', map: 's1' })).toBe(true);
    expect(accepts({ op: 'AllowMap', map: 's1' })).toBe(false);
    expect(accepts({ op: 'AllowMap', map: { campaign: 2, mission: 5 } })).toBe(true);
    expect(
      GoalLine.safeParse({ op: 'BuildHumans', player: 0, job: 'carrier', amount: 3, people: 'keep' }).success,
    ).toBe(true);
    expect(GoalLine.safeParse({ op: 'HumansDied', people: 'keep' }).success).toBe(false);
  });

  it('names no group by `none` where a line gives one, and by `untagged` where it picks by one', () => {
    const spawn = { op: 'SetHuman', player: 0, tribe: 'viking', job: 'carrier', point: 'p1', behaviour: 0 };
    expect(ResultLine.safeParse({ ...spawn, people: 'none' }).success).toBe(true);
    expect(ResultLine.safeParse({ ...spawn, people: 'untagged' }).success).toBe(false);
    expect(ResultLine.safeParse({ op: 'RemoveHumans', people: 'untagged' }).success).toBe(true);
    expect(ResultLine.safeParse({ op: 'RemoveHumans', people: 'none' }).success).toBe(false);
    const renumber = { op: 'ChangeMissionIdOfVehicles', vehicles: 'untagged', toVehicles: 'none' };
    expect(ResultLine.safeParse(renumber).success).toBe(true);
    expect(ResultLine.safeParse({ ...renumber, toVehicles: 'untagged' }).success).toBe(false);
  });

  it('bounds each number as tightly as the game reads it', () => {
    const population = (amount: number) =>
      GoalLine.safeParse({ op: 'Population', player: 0, amount }).success;
    // Original behavior: these conditions need one match even when asked for none.
    expect([population(0), population(1)]).toEqual([false, true]);
    const traded = (amount: number) =>
      GoalLine.safeParse({ op: 'NumberOfGoodsTraded', player: 0, otherPlayer: 1, amount }).success;
    expect([traded(-1), traded(0)]).toEqual([false, true]);
    const weather = (density: number) =>
      ResultLine.safeParse({ op: 'SetWeather', square: 'sq1', snow: false, density }).success;
    expect([weather(-1), weather(0), weather(100), weather(101)]).toEqual([false, true, true, false]);
    const handover = (limit: unknown) =>
      ResultLine.safeParse({
        op: 'ChangeAnimalPlayerIdInArea',
        player: 'wild',
        species: 'wolves',
        area: 'a1',
        limit,
        otherPlayer: 0,
      }).success;
    expect([handover(0), handover(1), handover('all')]).toEqual([false, true, true]);
    const chest = (chestKinds: number) =>
      ResultLine.safeParse({ op: 'SetRandomChestOnRandomPos', chestKinds }).success;
    expect([chest(-1), chest(2 ** 32 - 1)]).toEqual([false, true]);
  });
});

describe('a field added to a kind', () => {
  // No kind has one yet: a table of the test's own stands for a later release's.
  const table = lineTable([['ExploreArea', 'player', 'point', 'range']], {
    ...NO_PARTS,
    added: { ExploreArea: [{ field: 'lasting', value: 'flag', into: 'lasting', default: true }] },
  });
  const schema = lineSchema(table.fields);
  const before = { op: 'ExploreArea', player: 0, area: 'a1' };

  it('reads a line written before the field as one written with its default', () => {
    expect(schema.parse(before)).toEqual(before);
    expect(schema.parse({ ...before, lasting: true })).toEqual(before);
    expect(JSON.stringify(schema.parse({ lasting: true, ...before }))).toBe(JSON.stringify(before));
  });

  it('stores another value, and null while the author has not filled it', () => {
    expect(schema.parse({ ...before, lasting: false })).toEqual({ ...before, lasting: false });
    expect(schema.parse({ ...before, lasting: null })).toEqual({ ...before, lasting: null });
    expect(schema.safeParse({ ...before, lasting: 1 }).success).toBe(false);
    expect(schema.safeParse({ op: 'ExploreArea', area: 'a1' }).success).toBe(false);
  });

  it('lowers the default for a line that leaves the field out', () => {
    const scope: LineScope = {
      ...NOTHING,
      places: new Map([['a1', { id: 'a1', kind: 'area', hx: 3, hy: 4, range: 5 }]]),
    };
    const fields = table.fields.ExploreArea ?? [];
    // The test's table is not the game's, so the line is read as the fields say.
    const lower = (line: object) => lowerFields(scope, fields, line as ResultLine, 'line');
    expect(lower(before)).toEqual({ player: 0, point: { hx: 3, hy: 4 }, range: 5, lasting: true });
    expect(lower({ ...before, lasting: false })).toMatchObject({ lasting: false });
    expect(() => lower({ ...before, lasting: null })).toThrow();
  });

  it('is read by name with its default too', () => {
    const [field] = (table.fields.ExploreArea ?? []).slice(-1);
    if (field === undefined) throw new Error('the table lost its added field');
    expect(storedIn(before as ResultLine, field)).toBe(true);
    expect(storedIn({ ...before, lasting: false } as ResultLine, field)).toBe(false);
  });
});

describe('lowering a typed line', () => {
  /** A token of the original for each kind of parameter, which no reading turns into a sentinel. */
  const TOKEN = '7';
  const SCOPE: LineScope = {
    places: new Map([
      ['p1', { id: 'p1', kind: 'point', hx: 7, hy: 7 }],
      ['a1', { id: 'a1', kind: 'area', hx: 7, hy: 7, range: 7 }],
      ['sq1', { id: 'sq1', kind: 'square', hx: 7, hy: 7, half: 7 }],
    ]),
    groups: new Map(
      (['people', 'vehicles', 'buildings', 'animals'] as const).map((kind) => [
        `g-${kind}`,
        { id: 'g1', kind, number: 7 },
      ]),
    ),
    rules: new Map([['r1', 7]]),
    signals: new Map([['sg1', { slot: 7 }]]),
    tributes: new Map([['tr1', { slot: 7 }]]),
    subMaps: [],
  };
  const VALUES: Readonly<Record<string, unknown>> = {
    seat: 7,
    wildSeat: 7,
    everySeat: 7,
    tribe: TOKEN,
    job: TOKEN,
    vehicleType: TOKEN,
    good: TOKEN,
    houseType: TOKEN,
    house: TOKEN,
    landscape: TOKEN,
    point: 'p1',
    pointOrClear: 'p1',
    area: 'a1',
    areaOrWholeMap: 'a1',
    square: 'sq1',
    people: 'g-people',
    vehicles: 'g-vehicles',
    buildings: 'g-buildings',
    animals: 'g-animals',
    newPeople: 'g-people',
    newPeopleOrKeep: 'g-people',
    newVehicles: 'g-vehicles',
    newBuildings: 'g-buildings',
    newAnimals: 'g-animals',
    rule: 'r1',
    text: 't7',
    page: 'pg7',
    tribute: 'tr1',
    signal: 'sg1',
    map: { campaign: 7, mission: 7 },
    separateMap: { campaign: 7, mission: 7 },
    stance: 'enemy',
    flag: true,
  };
  const NUMBER = 7;
  /** A line of `fields` whose every field holds what the original decodes of a line of sevens. */
  const lineOf = (op: string, fields: readonly { readonly name: string; readonly value: string }[]) =>
    Object.fromEntries([['op', op], ...fields.map(({ name, value }) => [name, VALUES[value] ?? NUMBER])]);
  /** The original's line of the row: sevens, a stance by its name, and a name where one is read. */
  const tokensOf = (row: readonly string[]) => [
    row[0] ?? '',
    ...row
      .slice(1)
      .flatMap((kind) =>
        kind === 'point' ? [TOKEN, TOKEN] : kind === 'diplomacyName' ? ['enemy'] : [TOKEN],
      ),
  ];
  /** A decoded line with its names as written, where the original reads a line of digits as an id. */
  const named = (decoded: object) =>
    JSON.parse(JSON.stringify(decoded).replaceAll('{"ref":"id","id":7}', '{"ref":"name","name":"7"}'));

  it("gives every condition of the original the parameters the original's own line decodes to", () => {
    for (const row of MISSION_GOALS) {
      const [op] = row;
      const lowered = lowerGoal(SCOPE, lineOf(op, GOAL_FIELDS[op]) as GoalLine, op);
      expect(lowered).toEqual(named(decodeOriginalGoal({ key: 'goal', values: tokensOf(row) })));
    }
  });

  it("gives every action of the original the parameters the original's own line decodes to", () => {
    const kinds = new Map(Object.keys(RESULT_FIELDS).map((kind) => [kind, kind]));
    kinds.set('1 Open/0 CloseWallGate', 'SetWallGate').set('Mission quit and play video', 'PlayVideoAndQuit');
    for (const row of MISSION_RESULTS) {
      const op = (kinds.get(row[0]) ?? row[0]) as keyof typeof RESULT_FIELDS;
      const lowered = lowerResult(SCOPE, lineOf(op, RESULT_FIELDS[op]) as ResultLine, op);
      expect(lowered).toEqual(named(decodeOriginalResult({ key: 'result', values: tokensOf(row) })));
    }
  });

  it('lowers a named form to what the game reads it as', () => {
    const reveal = lowerResult(NOTHING, { op: 'ExploreArea', player: 0, area: 'wholeMap' }, 'line');
    expect(reveal).toEqual({
      opcode: 'ExploreArea',
      player: 0,
      point: { hx: 0, hy: 0 },
      range: 0,
      wholeMap: true,
    });
    const marker = lowerResult(NOTHING, { op: 'SetGuiMarker', marker: 3, point: 'clear' }, 'line');
    expect(marker).toEqual({ opcode: 'SetGuiMarker', objectId: 3, point: { hx: 0, hy: 0 }, clear: true });
    const handover = lowerResult(
      SCOPE,
      {
        op: 'ChangeAnimalPlayerIdInArea',
        player: 'wild',
        species: 'wolves',
        area: 'a1',
        limit: 'all',
        otherPlayer: 2,
      },
      'line',
    );
    expect(handover).toMatchObject({ player: 20, amount: 0, otherPlayer: 2 });
    expect(lowerGoal(NOTHING, { op: 'False' }, 'line')).toEqual({ opcode: 'False' });
  });

  it('reveals an area that touches the map edge or has no range as that area, not the whole map', () => {
    const scope: LineScope = {
      ...NOTHING,
      places: new Map([['a1', { id: 'a1', kind: 'area', hx: 0, hy: 12, range: 0 }]]),
    };
    expect(lowerResult(scope, { op: 'ExploreArea', player: 0, area: 'a1' }, 'line')).toMatchObject({
      point: { hx: 0, hy: 12 },
      range: 0,
      wholeMap: false,
    });
  });
});
