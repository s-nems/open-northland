import {
  ANIMAL_AGE_JOBS,
  CAMPAIGN_FILM_SLOTS,
  CHEST_TYPES,
  decodeOriginalGoal,
  decodeOriginalResult,
  HOUSE_LANDSCAPE_OVERLAY_SLOTS,
  INT32_MAX,
  logicSoundName,
  MISSION_GOALS,
  MISSION_RESULTS,
  NAMED_SEAT_PLAYER,
  RESULTS_NOT_RUN,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { type LineScope, lowerFields, lowerGoal, lowerLine, lowerResult } from '../../src/lower/lines.js';
import { type Group, numberedGroup, type Place } from '../../src/script/document.js';
import {
  ActionLine,
  ConditionLine,
  GOAL_IMPORTS,
  GOAL_KINDS,
  HEALTH_SHARE_MAX_PCT,
  HITPOINT_QUANTITIES,
  ignoredFields,
  type LineField,
  type LinePick,
  type LineTableParts,
  linePick,
  lineSchema,
  lineTable,
  RESULT_IMPORTS,
  RESULT_KINDS,
  storedIn,
  type TypedLines,
  WEATHER_DENSITY_STEP,
} from '../../src/script/lines.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  maskNames,
  nameOfBit,
  PERSON_TRAITS,
} from '../../src/script/masks.js';
import { NEUTRAL_TINT_COLOUR, tintColour } from '../../src/tint.js';

type Line<Kind> = Extract<ConditionLine | ActionLine, { kind: Kind }>;

/** A tint colour, the shipped maps' evening dusk. */
const DUSK = '#675e57';
const NO_PARTS = { overrides: {}, names: {}, own: {}, added: {}, picks: {} };
const NOTHING: LineScope = {
  places: new Map(),
  movedPlaces: new Map(),
  groups: new Map(),
  rules: new Map(),
  ruleCopies: new Map(),
  counters: new Map(),
  signals: new Map(),
  tributes: new Map(),
  buttons: new Map(),
  questions: new Map(),
  subMaps: [],
  recordings: [],
  films: [],
  building: () => {
    throw new Error('no line of this scope names a building');
  },
  figure: () => {
    throw new Error('no line of this scope names a figure');
  },
  identity: () => {
    throw new Error('no line of this scope names an identity');
  },
  professionJob: () => {
    throw new Error('no line of this scope names an identity');
  },
  seatTribe: () => undefined,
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
          flag: { field: 'weather', value: 'weather' },
        },
      },
      names: { SetWeather: 'weather' },
    });
    expect(table.fields).toEqual({
      FindPosByHumans: [
        { name: 'people', value: 'people', into: ['humanId'] },
        { name: 'area', value: 'area', into: ['point', 'range'] },
      ],
      weather: [
        { name: 'square', value: 'square', into: ['point', 'range'] },
        { name: 'weather', value: 'weather', into: ['flag'] },
        { name: 'amount', value: 'count', into: ['amount'] },
      ],
    });
    expect(table.picks.weather?.map((pick) => pick.opcode)).toEqual(['SetWeather']);
    expect(table.kinds).toEqual({ FindPosByHumans: 'FindPosByHumans', SetWeather: 'weather' });
  });

  it('stores a tribe and the job after it as one figure, but where the opcode gives the tribe a role of its own', () => {
    const rows = [
      ['SetHuman', 'player', 'tribeName', 'jobName'],
      ['SetAnimal', 'player', 'tribeName', 'jobName'],
      ['CheckHumanJob', 'humanId', 'jobName'],
    ] as const;
    const table = lineTable(rows, {
      ...NO_PARTS,
      overrides: {
        SetAnimal: {
          tribeName: { field: 'species', value: 'tribe' },
          jobName: { field: 'age', value: 'animalAge' },
        },
      },
    });
    expect(table.fields).toEqual({
      SetHuman: [
        { name: 'seat', value: 'seat', into: ['player'] },
        { name: 'figure', value: 'figure', into: ['tribe', 'job'] },
      ],
      SetAnimal: [
        { name: 'seat', value: 'seat', into: ['player'] },
        { name: 'species', value: 'tribe', into: ['tribe'] },
        { name: 'age', value: 'animalAge', into: ['job'] },
      ],
      CheckHumanJob: [
        { name: 'people', value: 'people', into: ['humanId'] },
        { name: 'identity', value: 'identity', into: ['job'] },
      ],
    });
  });

  it("takes a kind of our own by its fields alone, which no row of the original's tables gives", () => {
    const table = lineTable([['None']], {
      ...NO_PARTS,
      own: { Praise: [{ field: 'people', value: 'people', into: 'humanId' }] },
      names: { Praise: 'praisePeople' },
    });
    expect(table.fields).toEqual({
      None: [],
      praisePeople: [{ name: 'people', value: 'people', into: ['humanId'] }],
    });
    expect(table.imports.Praise?.fields).toEqual(table.fields.praisePeople);
    expect(table.kinds).toEqual({ None: 'None', Praise: 'praisePeople' });
  });

  it('stores no field for a parameter the game does not read, and lowers it as the override names', () => {
    const table = lineTable([['Follow', 'humanId', 'flag']], {
      ...NO_PARTS,
      overrides: { Follow: { flag: { lowered: false } } },
    });
    expect(table.fields).toEqual({ Follow: [{ name: 'people', value: 'people', into: ['humanId'] }] });
    const line = { kind: 'Follow', people: 'untaggedPeople' };
    expect(lowerLine(NOTHING, table.fields, table.picks, line, 'line')).toEqual({
      opcode: 'Follow',
      humanId: UNTAGGED_GROUP_NUMBER,
      flag: false,
    });
  });

  it('refuses a table it cannot store: two parameters under one name, half of a pair, a second seat without a role, a name twice', () => {
    expect(() =>
      lineTable([['Twice', 'player', 'otherPlayer']], {
        ...NO_PARTS,
        overrides: { Twice: { otherPlayer: { field: 'seat', value: 'seat' } } },
      }),
    ).toThrow('Twice: two parameters store as seat');
    expect(() => lineTable([['Alone', 'mapId']], NO_PARTS)).toThrow('Alone: mapId stands without its pair');
    expect(() => lineTable([['Pair', 'player', 'otherPlayer']], NO_PARTS)).toThrow(
      'Pair: otherPlayer stands without its pair or its role',
    );
    const own = { None: [{ field: 'people', value: 'people', into: 'humanId' }] } as const;
    expect(() => lineTable([['None']], { ...NO_PARTS, own })).toThrow('two opcodes are named None');
  });

  it('holds every field of the kind, an unfilled one as null, and no other', () => {
    expect(ConditionLine.safeParse({ kind: 'groupInArea', group: null, area: 'a2' }).success).toBe(true);
    expect(ConditionLine.safeParse({ kind: 'groupInArea', area: 'a2' }).success).toBe(false);
    expect(ConditionLine.safeParse({ kind: 'groupInArea', group: 'gp3', area: 'a2', range: 4 }).success).toBe(
      false,
    );
    expect(ConditionLine.safeParse({ kind: 'winMatch', seat: 0 }).success).toBe(false);
  });

  it('holds no line kept as written, and no kind under the name the original spells it by', () => {
    const raw = { kind: 'raw', tokens: ['NumberOfHumansNearPos', '0', '64'] };
    expect(ConditionLine.safeParse(raw).success).toBe(false);
    expect(ActionLine.safeParse(raw).success).toBe(false);
    const gate = { seat: 0, point: 'p1', open: true };
    expect(ActionLine.safeParse({ kind: 'setGateOpen', ...gate }).success).toBe(true);
    expect(ActionLine.safeParse({ kind: '1 Open/0 CloseWallGate', ...gate }).success).toBe(false);
    expect(ActionLine.safeParse({ op: 'setGateOpen', ...gate }).success).toBe(false);
    expect(ActionLine.safeParse({ kind: 'endMapWithFilm', film: 0 }).success).toBe(true);
    expect(ActionLine.safeParse({ kind: 'Mission quit and play video', film: 0 }).success).toBe(false);
    expect(ConditionLine.safeParse({ kind: 'True' }).success).toBe(false);
    expect(ConditionLine.safeParse({ kind: 'always' }).success).toBe(true);
  });

  it('takes a square for the weather, and its kind by name, and refuses an area or a flag', () => {
    const square = { kind: 'setWeather', square: 'sq1', weather: 'snow', density: 5000 };
    expect(ActionLine.safeParse(square).success).toBe(true);
    expect(ActionLine.safeParse({ ...square, square: 'a1' }).success).toBe(false);
    expect(ActionLine.safeParse({ ...square, weather: true }).success).toBe(false);
    expect(
      ActionLine.safeParse({ kind: 'setWeather', area: 'a1', weather: 'snow', density: 5000 }).success,
    ).toBe(false);
  });

  it('types each typed line as its table stores it', () => {
    expectTypeOf<Line<'setWeather'>>().toEqualTypeOf<{
      readonly kind: 'setWeather';
      readonly square: `sq${number}` | null;
      readonly weather: 'rain' | 'snow' | null;
      readonly density: number | null;
    }>();
    expectTypeOf<Line<'teleportSeatFromArea'>>().toEqualTypeOf<{
      readonly kind: 'teleportSeatFromArea';
      readonly seat: number | 'thisSeat' | null;
      readonly area: `a${number}` | null;
      readonly destination: `p${number}` | null;
    }>();
    expectTypeOf<Line<'equipPeople'>>().toEqualTypeOf<{
      readonly kind: 'equipPeople';
      readonly people:
        | `gp${number}`
        | `gv${number}`
        | `gb${number}`
        | `ga${number}`
        | 'untaggedPeople'
        | 'untaggedVehicles'
        | 'untaggedBuildings'
        | 'untaggedAnimals'
        | null;
      readonly good: string | null;
      readonly sharePct?: number | null;
    }>();
    expectTypeOf<Line<'never'>>().toEqualTypeOf<{ readonly kind: 'never'; readonly not?: true }>();
    expectTypeOf<Line<'travelToMap'>['map']>().toEqualTypeOf<
      `s${number}` | { campaign: number; mission: number } | null
    >();
    expectTypeOf<Line<'revealArea'>['area']>().toEqualTypeOf<`a${number}` | 'wholeMap' | null>();
    expectTypeOf<Line<'personCount'>['into']>().toEqualTypeOf<
      `gp${number}` | `gv${number}` | `gb${number}` | `ga${number}` | 'none' | 'keep' | null
    >();
    expectTypeOf<Line<'transferAnimalsInArea'>['limit']>().toEqualTypeOf<number | 'all' | null>();
    expectTypeOf<Line<'setStanceLocked'>>().toEqualTypeOf<{
      readonly kind: 'setStanceLocked';
      readonly a: number | 'thisSeat' | null;
      readonly b: number | 'thisSeat' | null;
      readonly locked: boolean | null;
    }>();
    expectTypeOf<Line<'seatAttacked'>>().toEqualTypeOf<{
      readonly kind: 'seatAttacked';
      readonly victim: number | 'thisSeat' | null;
      readonly attacker: number | 'thisSeat' | null;
      readonly not?: true;
    }>();
  });

  it('takes a named value only where its kind reads it', () => {
    const accepts = (line: object) => ActionLine.safeParse(line).success;
    expect(accepts({ kind: 'clearInfoLine', seat: 'every', infoLine: 4 })).toBe(true);
    expect(accepts({ kind: 'clearInfoLine', seat: 'wild', infoLine: 4 })).toBe(false);
    expect(accepts({ kind: 'winMatch', seat: 'every' })).toBe(false);
    expect(accepts({ kind: 'winMatch', seat: 'wild' })).toBe(false);
    expect(
      accepts({
        kind: 'transferAnimalsInArea',
        from: 0,
        species: 'wolves',
        area: 'a1',
        limit: 2,
        to: 'wild',
      }),
    ).toBe(false);
    expect(accepts({ kind: 'revealArea', seat: 0, area: 'wholeMap' })).toBe(true);
    expect(accepts({ kind: 'healPeopleInArea', area: 'wholeMap' })).toBe(false);
    expect(accepts({ kind: 'setScreenMarker', marker: 1, point: 'clear' })).toBe(true);
    expect(accepts({ kind: 'moveCamera', point: 'clear' })).toBe(false);
    expect(accepts({ kind: 'travelToMap', map: 's1' })).toBe(true);
    expect(accepts({ kind: 'unlockMap', map: 's1' })).toBe(false);
    expect(accepts({ kind: 'unlockMap', map: { campaign: 2, mission: 5 } })).toBe(true);
    const counts = [
      { kind: 'personCount', seat: 0, identity: { profession: 'carrier' }, count: 3 },
      { kind: 'vehicleCount', seat: 0, vehicleType: 'cart', count: 3 },
      { kind: 'buildingCount', seat: 0, houseType: 'hall', count: 3 },
    ];
    for (const count of counts)
      expect(ConditionLine.safeParse({ ...count, into: 'keep' }).success).toBe(true);
    expect(ConditionLine.safeParse({ kind: 'groupGone', group: 'keep' }).success).toBe(false);
    expect(
      ActionLine.safeParse({ kind: 'groupVehiclesOnLand', seat: 0, point: 'p1', into: 'keep' }).success,
    ).toBe(false);
  });

  it('names no group by `none` where a line gives one, and the units never given one where it reads a group', () => {
    const spawn = {
      kind: 'spawnPeople',
      seat: 0,
      figure: { profession: 'carrier' },
      point: 'p1',
      behavior: [],
      count: 1,
    };
    expect(ActionLine.safeParse({ ...spawn, into: 'none' }).success).toBe(true);
    expect(ActionLine.safeParse({ ...spawn, into: 'untaggedPeople' }).success).toBe(false);
    expect(ActionLine.safeParse({ kind: 'removeGroup', group: 'untaggedAnimals' }).success).toBe(true);
    expect(ActionLine.safeParse({ kind: 'removeGroup', group: 'none' }).success).toBe(false);
    expect(ConditionLine.safeParse({ kind: 'groupGone', group: 'untaggedBuildings' }).success).toBe(true);
    const renumber = { kind: 'regroupVehicles', vehicles: 'gv2', into: 'none' };
    expect(ActionLine.safeParse(renumber).success).toBe(true);
    expect(ActionLine.safeParse({ ...renumber, vehicles: 'untaggedVehicles' }).success).toBe(true);
    expect(ActionLine.safeParse({ ...renumber, into: 'untaggedVehicles' }).success).toBe(false);
    const damage = { kind: 'damageBuildingsInArea', seat: 0, area: 'a1', amount: 5 };
    for (const except of ['gb3', 'untaggedBuildings', 'none'])
      expect(ActionLine.safeParse({ ...damage, except }).success).toBe(true);
  });

  it('bounds each number as tightly as the game reads it', () => {
    const population = (amount: number) =>
      ConditionLine.safeParse({ kind: 'inhabitantCount', seat: 0, count: amount }).success;
    // Original behavior: these conditions need one match even when asked for none.
    expect([population(0), population(1)]).toEqual([false, true]);
    const traded = (amount: number) =>
      ConditionLine.safeParse({ kind: 'tradedGoodsAmount', seat: 0, from: 1, amount }).success;
    expect([traded(-1), traded(0)]).toEqual([false, true]);
    const weather = (density: number) =>
      ActionLine.safeParse({ kind: 'setWeather', square: 'sq1', weather: 'rain', density }).success;
    // A density moves in hundredths of the full one, the grain the game's weather action has.
    expect([weather(-100), weather(0), weather(100), weather(150), weather(10000), weather(10100)]).toEqual([
      false,
      true,
      true,
      false,
      true,
      false,
    ]);
    const handover = (limit: unknown) =>
      ActionLine.safeParse({
        kind: 'transferAnimalsInArea',
        from: 'wild',
        species: 'wolves',
        area: 'a1',
        limit,
        to: 0,
      }).success;
    expect([handover(0), handover(1), handover('all')]).toEqual([false, true, true]);
    const chest = (chestContents: unknown) =>
      ActionLine.safeParse({ kind: 'dropChest', chestContents, point: 'anywhere' }).success;
    expect([chest(-1), chest(['lions', 'bit31']), chest(['bit32']), chest(['goods', 'goods'])]).toEqual([
      false,
      true,
      false,
      false,
    ]);
    const shield = (trait: unknown) =>
      ActionLine.safeParse({ kind: 'setBuildingBehavior', buildings: 'gb1', trait, active: true }).success;
    expect([shield('indestructible'), shield('bit31'), shield('bit0'), shield(0)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    const action = (line: object) => ActionLine.safeParse(line).success;
    const film = (value: number) => action({ kind: 'endMapWithFilm', film: value });
    expect([film(0), film(CAMPAIGN_FILM_SLOTS - 1), film(CAMPAIGN_FILM_SLOTS)]).toEqual([true, true, false]);
    const overlay = (value: number) =>
      action({ kind: 'setBuildingOverlay', buildings: 'gb1', overlay: value, shown: true });
    expect([
      overlay(0),
      overlay(HOUSE_LANDSCAPE_OVERLAY_SLOTS - 1),
      overlay(HOUSE_LANDSCAPE_OVERLAY_SLOTS),
    ]).toEqual([true, true, false]);
    const tint = (value: unknown) => action({ kind: 'tintArea', area: 'a1', tint: value, landOnly: false });
    expect([DUSK, NEUTRAL_TINT_COLOUR, DUSK.toUpperCase(), DUSK.slice(1), 0].map(tint)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    const sound = (value: unknown) => action({ kind: 'playSound', sound: value, point: 'p1' });
    expect([sound('horn'), sound('Horn'), sound(60)]).toEqual([true, false, false]);
    const age = (value: unknown) =>
      action({
        kind: 'spawnAnimal',
        seat: 'wild',
        species: 'elk',
        age: value,
        point: 'p1',
        into: 'none',
        behavior: [],
      });
    expect([age('young'), age('adult'), age('adult_animal')]).toEqual([true, true, false]);
  });

  it('bounds hit points counted in percent to a whole pool, and those in points by their own value', () => {
    const lines = {
      damageBuildingsInArea: { seat: 0, area: 'a1', except: 'none' },
      damagePeopleInArea: { seat: 0, area: 'a1' },
      healPeopleInAreaBy: { seat: 0, area: 'a1', beyondFull: false },
      damagePeople: { people: 'gp1' },
      healPeople: { people: 'gp1', beyondFull: true },
      repairBuildings: { buildings: 'gb1' },
      setBuildingHitpoints: { buildings: 'gb1' },
      setVehicleHitpoints: { vehicles: 'gv1' },
    };
    expect(Object.keys(lines).sort()).toEqual(Object.keys(HITPOINT_QUANTITIES).sort());
    for (const [kind, fields] of Object.entries(lines)) {
      const quantity = HITPOINT_QUANTITIES[kind] ?? '';
      const takes = (unit: string, value: number | null) =>
        ActionLine.safeParse({ kind, ...fields, [quantity]: value, unit }).success;
      expect(
        [takes('percent', 0), takes('percent', 1), takes('percent', HEALTH_SHARE_MAX_PCT)],
        kind,
      ).toEqual([false, true, true]);
      expect(
        [takes('percent', HEALTH_SHARE_MAX_PCT + 1), takes('points', 500), takes('percent', null)],
        kind,
      ).toEqual([false, true, true]);
    }
  });
});

describe('a field added to a kind', () => {
  // No kind has one yet: a table of the test's own stands for a later release's.
  const table = lineTable([['ExploreArea', 'player', 'point', 'range']], {
    ...NO_PARTS,
    names: { ExploreArea: 'revealArea' },
    added: { revealArea: [{ field: 'lasting', value: 'flag', into: 'lasting', default: true }] },
  });
  const schema = lineSchema(table.fields, table.picks);
  const before = { kind: 'revealArea', seat: 0, area: 'a1' };

  it('reads a line written before the field as one written with its default', () => {
    expect(schema.parse(before)).toEqual(before);
    expect(schema.parse({ ...before, lasting: true })).toEqual(before);
    expect(JSON.stringify(schema.parse({ lasting: true, ...before }))).toBe(JSON.stringify(before));
  });

  it('stores another value, and null while the author has not filled it', () => {
    expect(schema.parse({ ...before, lasting: false })).toEqual({ ...before, lasting: false });
    expect(schema.parse({ ...before, lasting: null })).toEqual({ ...before, lasting: null });
    expect(schema.safeParse({ ...before, lasting: 1 }).success).toBe(false);
    expect(schema.safeParse({ kind: 'revealArea', area: 'a1' }).success).toBe(false);
  });

  it('lowers the default for a line that leaves the field out', () => {
    const scope: LineScope = {
      ...NOTHING,
      places: new Map([['a1', { id: 'a1', kind: 'area', hx: 3, hy: 4, range: 5 }]]),
    };
    const fields = table.fields.revealArea ?? [];
    // The test's table is not the game's, so the line is read as the fields say.
    const lower = (line: object) => lowerFields(scope, fields, line as ActionLine, 'line', false);
    expect(lower(before)).toEqual({ player: 0, point: { hx: 3, hy: 4 }, range: 5, lasting: true });
    expect(lower({ ...before, lasting: false })).toMatchObject({ lasting: false });
    expect(() => lower({ ...before, lasting: null })).toThrow();
  });

  it('is read by name with its default too', () => {
    const [field] = (table.fields.revealArea ?? []).slice(-1);
    if (field === undefined) throw new Error('the table lost its added field');
    expect(storedIn(before as ActionLine, field)).toBe(true);
    expect(storedIn({ ...before, lasting: false } as ActionLine, field)).toBe(false);
  });
});

describe('a kind that picks the opcode a line runs as', () => {
  // Tables of the test's own hold every way of picking, apart from what the game's kinds pick by.
  const AREA: Place = { id: 'a1', kind: 'area', hx: 3, hy: 4, range: 5 };
  const PEOPLE: Group = { id: 'gp5', kind: 'people' };
  const CARTS: Group = { id: 'gv6', kind: 'vehicles' };
  const SCOPE: LineScope = {
    ...NOTHING,
    places: new Map<string, Place>([
      ['a1', AREA],
      ['a2', { ...AREA, id: 'a2', range: INT32_MAX }],
      ['p1', { id: 'p1', kind: 'point', hx: 3, hy: 4 }],
    ]),
    groups: new Map<string, Group>([
      ['gp5', PEOPLE],
      ['gv6', CARTS],
    ]),
  };
  const TINT_ROWS = [
    ['TintAll', 'player', 'point', 'range'],
    ['TintLand', 'player', 'point', 'range'],
  ] as const;
  const TINT = {
    ...NO_PARTS,
    names: { TintAll: 'tint', TintLand: 'tint' },
    picks: {
      tint: {
        stores: 'TintAll',
        fields: [{ field: 'landOnly', value: 'flag' }],
        picks: [
          { opcode: 'TintAll', values: { landOnly: false } },
          { opcode: 'TintLand', values: { landOnly: true } },
        ],
      },
    },
  } as const;
  const NEAR_ROWS = [
    ['NearPeople', 'humanId', 'otherHumanId', 'range'],
    ['NearVehicle', 'humanId', 'vehicleId', 'range'],
    ['NearVehicles', 'vehicleId', 'otherVehicleId', 'range'],
  ] as const;
  const NEAR = {
    ...NO_PARTS,
    overrides: {
      NearPeople: {
        humanId: { field: 'a', value: 'people' },
        otherHumanId: { field: 'b', value: 'people' },
      },
      NearVehicle: { humanId: { field: 'a', value: 'people' }, vehicleId: { field: 'b', value: 'vehicles' } },
      NearVehicles: {
        vehicleId: { field: 'a', value: 'vehicles' },
        otherVehicleId: { field: 'b', value: 'vehicles' },
      },
    },
    names: { NearPeople: 'near', NearVehicle: 'near', NearVehicles: 'near' },
    picks: { near: { stores: 'NearPeople', swaps: [{ opcode: 'NearVehicle', fields: ['a', 'b'] }] } },
  } as const;

  it('stores the fields of the opcode it names and a field that picks, and runs a line as the pick its values match', () => {
    const table = lineTable(TINT_ROWS, TINT);
    expect(table.fields.tint).toEqual([
      { name: 'seat', value: 'seat', into: ['player'] },
      { name: 'area', value: 'area', into: ['point', 'range'] },
      { name: 'landOnly', value: 'flag', into: [] },
    ]);
    const line = { kind: 'tint', seat: 1, area: 'a1', landOnly: true };
    const lower = (held: object) => lowerLine(SCOPE, table.fields, table.picks, { ...line, ...held }, 'line');
    expect(lower({})).toEqual({ opcode: 'TintLand', player: 1, point: { hx: 3, hy: 4 }, range: 5 });
    expect(lower({ landOnly: false })).toMatchObject({ opcode: 'TintAll' });
    expect(() => lower({ landOnly: null })).toThrow('emptyField at line.landOnly');
    expect(table.kinds).toEqual({ TintAll: 'tint', TintLand: 'tint' });
    expect(table.imports.TintLand?.values).toEqual({ landOnly: true });
  });

  it('tries the picks in order, so one without values takes every line the ones before it leave', () => {
    const rows = [['DropAt', 'point'], ['DropAnywhere']] as const;
    const anywhere = { opcode: 'DropAnywhere', values: { point: 'clear' } };
    const parts = (picks: readonly { readonly opcode: string }[]): LineTableParts => ({
      ...NO_PARTS,
      overrides: { DropAt: { point: { field: 'point', value: 'pointOrClear' } } },
      names: { DropAt: 'drop', DropAnywhere: 'drop' },
      picks: { drop: { stores: 'DropAt', picks } },
    });
    const table = lineTable(rows, parts([anywhere, { opcode: 'DropAt' }]));
    const lower = (point: string) =>
      lowerLine(SCOPE, table.fields, table.picks, { kind: 'drop', point }, 'line');
    expect(lower('clear')).toEqual({ opcode: 'DropAnywhere' });
    expect(lower('p1')).toEqual({ opcode: 'DropAt', point: { hx: 3, hy: 4 }, clear: false });
    expect(() => lineTable(rows, parts([{ opcode: 'DropAt' }, anywhere]))).toThrow(
      'drop: DropAnywhere is never picked',
    );
  });

  it('runs a line as the opcode that reads the kinds of its groups, two of them either way round', () => {
    const table = lineTable(NEAR_ROWS, NEAR);
    const groups = ['people', 'vehicles'];
    expect(table.fields.near).toEqual([
      { name: 'a', value: 'group', into: ['humanId'], groups },
      { name: 'b', value: 'group', into: ['otherHumanId'], groups },
      { name: 'range', value: 'range', into: ['range'] },
    ]);
    const lower = (a: string, b: string) =>
      lowerLine(SCOPE, table.fields, table.picks, { kind: 'near', a, b, range: 3 }, 'line');
    expect(lower('untaggedPeople', 'gp5')).toEqual({
      opcode: 'NearPeople',
      humanId: 0,
      otherHumanId: 5,
      range: 3,
    });
    expect(lower('gp5', 'untaggedVehicles')).toEqual({
      opcode: 'NearVehicle',
      humanId: 5,
      vehicleId: 0,
      range: 3,
    });
    expect(lower('gp5', 'gv6')).toEqual({ opcode: 'NearVehicle', humanId: 5, vehicleId: 6, range: 3 });
    expect(lower('gv6', 'gp5')).toEqual({ opcode: 'NearVehicle', humanId: 5, vehicleId: 6, range: 3 });
    expect(lower('gv6', 'gv6')).toEqual({
      opcode: 'NearVehicles',
      vehicleId: 6,
      otherVehicleId: 6,
      range: 3,
    });
    expect(() => lower('gp9', 'gp5')).toThrow('danglingReference at line.a (gp9)');
    expect(table.imports.NearVehicle?.groupKinds).toEqual({ a: 'people', b: 'vehicles' });
    const kindOf = (id: string) => SCOPE.groups.get(id)?.kind;
    expect(linePick(table.picks.near ?? [], { a: 'gv6', b: 'gp5' }, kindOf)?.fields[0]?.name).toBe('b');
    expect(linePick(table.picks.near ?? [], { a: 'gv6', b: 'gp9' }, kindOf)).toBeUndefined();
  });

  it('sends a group to a point or along a route by the place its line names, reads the ends of a march along a route alone, and peace but for vehicles sent to a point', () => {
    const nodes = [
      { hx: 1, hy: 2 },
      { hx: 5, hy: 6 },
    ];
    const scope: LineScope = {
      ...SCOPE,
      places: new Map<string, Place>([...SCOPE.places, ['rt1', { id: 'rt1', kind: 'route', nodes }]]),
    };
    const send = (fields: object) => ({ kind: 'sendGroup', ...fields }) as ActionLine;
    const lower = (fields: object) => lowerResult(scope, send(fields), 'line');
    const point = { hx: 3, hy: 4 };
    expect(lower({ group: 'gp5', destination: 'p1' })).toEqual({
      opcode: 'SendHuman',
      humanId: 5,
      point,
      peaceful: false,
    });
    expect(lower({ group: 'gp5', destination: 'p1', peaceful: true })).toMatchObject({ peaceful: true });
    // A vehicle sent to a point attacks nothing on the way, peaceful or not.
    expect(lower({ group: 'gv6', destination: 'p1', peaceful: true })).toEqual({
      opcode: 'SendVehicle',
      vehicleId: 6,
      point,
    });
    expect(lower({ group: 'gp5', destination: 'rt1' })).toEqual({
      opcode: 'SendHumanAlongRoute',
      humanId: 5,
      points: nodes,
      reverse: false,
      atEnd: 'stay',
      peaceful: false,
    });
    expect(lower({ group: 'gv6', destination: 'rt1', fromEnd: true, atEnd: 'loop', peaceful: true })).toEqual(
      {
        opcode: 'SendVehicleAlongRoute',
        vehicleId: 6,
        points: nodes,
        reverse: true,
        atEnd: 'loop',
        peaceful: true,
      },
    );
    expect(RESULT_IMPORTS.SendVehicle.placeKinds).toEqual({ destination: 'point' });
    expect(() => lower({ group: 'gp5', destination: null })).toThrow('emptyField at line.destination');
    // A point, and a place nobody chose yet, read neither end: a line leaves both out.
    const refused = (fields: object) => ActionLine.safeParse(send(fields)).error?.issues[0];
    expect(refused({ group: 'gp5', destination: 'p1', atEnd: 'loop' })).toMatchObject({
      path: ['atEnd'],
      message: 'is not read by the opcode this line runs as',
    });
    expect(refused({ group: 'gp5', destination: null, fromEnd: true })?.path).toEqual(['fromEnd']);
    expect(
      ActionLine.parse(send({ group: 'gp5', destination: 'p1', fromEnd: false, atEnd: 'stay' })),
    ).toEqual(send({ group: 'gp5', destination: 'p1' }));
    expect(ignoredFields(send({ group: null, destination: 'p1' }))).toEqual(['fromEnd', 'atEnd']);
    // A place nobody chose yet leaves whether the group goes peacefully, which both kinds read.
    expect(ignoredFields(send({ group: null, destination: null, peaceful: true }))).toEqual([
      'fromEnd',
      'atEnd',
    ]);
    expect(ignoredFields(send({ group: null, destination: 'rt1' }))).toEqual([]);
    expect(ignoredFields({ kind: 'switchOnRule', rule: null })).toEqual([]);
  });

  it('widens the range of an opcode that falls short of the circle its line stores', () => {
    const table = lineTable([['Heal', 'point', 'range']], {
      ...NO_PARTS,
      picks: { Heal: { stores: 'Heal', picks: [{ opcode: 'Heal', ringsShort: 2 }] } },
    });
    const lower = (area: string) =>
      lowerLine(SCOPE, table.fields, table.picks, { kind: 'Heal', area }, 'line');
    expect(lower('a1')).toEqual({ opcode: 'Heal', point: { hx: 3, hy: 4 }, range: 7 });
    expect(lower('a2')).toMatchObject({ range: INT32_MAX });
    expect(table.imports.Heal?.ringsShort).toBe(2);
  });

  it('imports an alias as the opcode it runs alike, under its own parameters, and never lowers to it', () => {
    const rows = [
      ['StampHere', 'player', 'point', 'range', 'humanId'],
      ['StampThere', 'player', 'humanId', 'point', 'range'],
    ] as const;
    const names = { StampHere: 'stamp', StampThere: 'stamp' };
    expect(() => lineTable(rows, { ...NO_PARTS, names })).toThrow(
      'stamp: StampHere, StampThere are one kind, which names the opcode it stores',
    );
    const picks = { stamp: { stores: 'StampHere', aliases: ['StampThere'] } };
    const table = lineTable(rows, { ...NO_PARTS, names, picks });
    expect(table.fields.stamp?.map((field) => field.name)).toEqual(['seat', 'area', 'people']);
    expect(table.picks.stamp?.map((pick) => pick.opcode)).toEqual(['StampHere']);
    expect(table.imports.StampThere?.fields.map((field) => field.into)).toEqual([
      ['player'],
      ['humanId'],
      ['point', 'range'],
    ]);
  });

  it('refuses picks that leave a line to no opcode or read a field other than the kind stores it', () => {
    const tint = (spec: object) => () =>
      lineTable(TINT_ROWS, { ...TINT, picks: { tint: { ...TINT.picks.tint, ...spec } } });
    const both = TINT.picks.tint.picks;
    expect(tint({ picks: both.slice(0, 1) })).toThrow('tint: no opcode runs a line of landOnly true');
    expect(tint({ picks: [{ opcode: 'TintAll' }, both[1]] })).toThrow(
      'tint: TintAll gives a value to landOnly',
    );
    expect(tint({ picks: [{ ...both[0], values: { landOnly: 0 } }, both[1]] })).toThrow(
      'tint: TintAll gives landOnly no value it holds',
    );
    expect(tint({ picks: [{ ...both[0], ringsShort: 0 }, both[1]] })).toThrow(
      'tint: TintAll falls short of the range of no one area',
    );
    expect(tint({ aliases: ['TintLand'] })).toThrow(
      'tint: TintLand is not exactly one of a pick and an alias',
    );
    expect(tint({ stores: 'TintSea' })).toThrow('tint: TintSea is no opcode of the kind');
    const near = (parts: object) => () => lineTable(NEAR_ROWS, { ...NEAR, ...parts });
    expect(near({ picks: { near: { stores: 'NearPeople' } } })).toThrow(
      'near: no opcode runs a line of a "vehicles", b "people"',
    );
    const written = {
      NearVehicle: { ...NEAR.overrides.NearVehicle, humanId: { field: 'a', value: 'newPeople' } },
    };
    expect(near({ overrides: { ...NEAR.overrides, ...written } })).toThrow(
      'near: a is read as no one kind of group',
    );
    const [all, land] = both;
    expect(tint({ picks: [{ ...all, ignores: ['landOnly'] }, land] })).toThrow(
      'tint: TintAll ignores landOnly, no unread field with a default',
    );
    expect(tint({ picks: [{ ...all, places: { area: 'route' } }, land] })).toThrow(
      'tint: TintAll runs for area of a kind of place the field does not hold',
    );
  });

  it('types a kind of several opcodes by the one it stores and the fields that only pick', () => {
    expectTypeOf<TypedLines<typeof TINT_ROWS, typeof TINT>>().toEqualTypeOf<{
      readonly kind: 'tint';
      readonly seat: number | 'thisSeat' | null;
      readonly area: `a${number}` | null;
      readonly landOnly: boolean | null;
    }>();
    expectTypeOf<TypedLines<typeof NEAR_ROWS, typeof NEAR>>().toEqualTypeOf<{
      readonly kind: 'near';
      readonly a:
        | `gp${number}`
        | `gv${number}`
        | `gb${number}`
        | `ga${number}`
        | 'untaggedPeople'
        | 'untaggedVehicles'
        | 'untaggedBuildings'
        | 'untaggedAnimals'
        | null;
      readonly b:
        | `gp${number}`
        | `gv${number}`
        | `gb${number}`
        | `ga${number}`
        | 'untaggedPeople'
        | 'untaggedVehicles'
        | 'untaggedBuildings'
        | 'untaggedAnimals'
        | null;
      readonly range: number | null;
    }>();
  });
});

describe('lowering a typed line', () => {
  /** A token of the original for each kind of parameter, which no reading turns into a sentinel. */
  const TOKEN = '7';
  const SCOPE: LineScope = {
    places: new Map([
      ['p1', { id: 'p1', kind: 'point', hx: 7, hy: 7 }],
      ['a1', { id: 'a1', kind: 'area', hx: 7, hy: 7, range: 7 }],
      ['sq1', { id: 'sq1', kind: 'square', hx: 7, hy: 7, range: 7 }],
    ]),
    movedPlaces: new Map(),
    groups: new Map(
      (['people', 'vehicles', 'buildings', 'animals'] as const).map((kind) => [
        `g-${kind}`,
        numberedGroup(kind, 7),
      ]),
    ),
    ruleCopies: new Map(),
    rules: new Map([
      ['r1', 7],
      ['r2', 9],
    ]),
    counters: new Map([
      ['ct1', 0],
      ['ct4', 1],
    ]),
    signals: new Map([['sg7', { id: 'sg7' }]]),
    tributes: new Map([['tr7', { id: 'tr7' }]]),
    buttons: new Map(),
    questions: new Map(),
    subMaps: [],
    recordings: [],
    films: [],
    building: () => ({
      look: 7,
      typeId: 7,
      tribeId: 7,
      editName: TOKEN,
      level: 7,
      stages: 8,
      mapOnly: false,
    }),
    // A pack that plays every person as the tribe and the job his names spell.
    figure: (figure) =>
      'species' in figure
        ? { tribe: figure.species, job: figure.species }
        : { tribe: figure.tribe ?? '', job: figure.profession },
    identity: (identity) => identity.profession,
    professionJob: (identity) => identity.profession,
    seatTribe: () => undefined,
  };
  const NUMBER = 7;
  /** The look a line of sevens names: what the game reads where the original's line holds a house name. */
  const LOOK = { ref: 'look', houseType: TOKEN, set: TOKEN, variant: TOKEN, stage: NUMBER };
  const VALUES: Readonly<Record<string, unknown>> = {
    seat: 7,
    wildSeat: 7,
    everySeat: 7,
    tribe: TOKEN,
    figure: { tribe: TOKEN, profession: TOKEN },
    identity: { profession: TOKEN },
    animalAge: 'adult',
    vehicleType: TOKEN,
    good: TOKEN,
    houseType: TOKEN,
    building: TOKEN,
    buildingSet: TOKEN,
    buildingVariant: TOKEN,
    landscape: TOKEN,
    point: 'p1',
    pointOrEverywhere: 'p1',
    pointOrClear: 'p1',
    pointOrAnywhere: 'p1',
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
    newVehiclesOrKeep: 'g-vehicles',
    newBuildings: 'g-buildings',
    newBuildingsOrKeep: 'g-buildings',
    newAnimals: 'g-animals',
    buildingsOrNone: 'g-buildings',
    rule: 'r1',
    text: 't7',
    page: 'pg7',
    tribute: 'tr7',
    signal: 'sg7',
    map: { campaign: 7, mission: 7 },
    separateMap: { campaign: 7, mission: 7 },
    stance: 'enemy',
    flag: true,
    weather: 'snow',
    density: NUMBER * WEATHER_DENSITY_STEP,
    personTraits: maskNames(PERSON_TRAITS, NUMBER),
    animalTraits: maskNames(ANIMAL_TRAITS, NUMBER),
    chestContents: maskNames(CHEST_CONTENTS, NUMBER),
    buildingTrait: nameOfBit(BUILDING_TRAITS, NUMBER),
    sound: logicSoundName(NUMBER),
    casualtySince: 'start',
    // A tint lowers to its colour: the colour whose value is the line's number.
    tint: tintColour(NUMBER),
  };
  /** A line of `fields` whose every field holds what the original decodes of a line of sevens. */
  const lineOf = (kind: string, fields: readonly LineField[]) =>
    Object.fromEntries([
      ['kind', kind],
      // A field of ours added to an original's line is left out, as the original never holds it.
      ...fields
        .filter((field) => field.added !== true)
        .map(({ name, value }) => [name, VALUES[value] ?? NUMBER]),
    ]);
  /** The line of kind `kind` a line of sevens is imported as by `pick`: the fields it reads as
   *  {@link lineOf} fills them, the fields that pick its opcode holding their values. */
  const importedOf = (kind: string, pick: LinePick) => ({ ...lineOf(kind, pick.fields), ...pick.values });
  /** What the original decodes of a line of sevens of `row`, a parameter the game does not read as
   *  the pick lowers it, the range widened by the rings the pick of its opcode falls short of it by. */
  const decodedOf = (source: Readonly<Record<string, unknown>>, pick: LinePick) => {
    const decoded = { ...source, ...pick.unreadParams };
    const range = pick.fields.find((field) => field.value === 'area')?.into[1];
    if (pick.ringsShort === undefined || range === undefined) return decoded;
    return { ...decoded, [range]: Number(decoded[range]) + pick.ringsShort };
  };
  /** The job an animal's age stands for, where a line of sevens cannot name it. */
  const AGE_TOKEN: Readonly<Record<string, string>> = { SetAnimal: ANIMAL_AGE_JOBS.adult };
  /** The original's line of the row: sevens, a stance by its name, and a name where one is read. */
  const tokensOf = (row: readonly string[]) => [
    row[0] ?? '',
    ...row.slice(1).flatMap((kind) => {
      if (kind === 'point') return [TOKEN, TOKEN];
      if (kind === 'diplomacyName') return ['enemy'];
      return [(kind === 'jobName' ? AGE_TOKEN[row[0] ?? ''] : undefined) ?? TOKEN];
    }),
  ];
  /** The result a line is imported from and lowered as another of its kind, which the game runs alike. */
  const LOWERED_AS: Readonly<Record<string, string>> = {
    ChangeMissionIdOfHumanInRange: 'ChangeHumanObjectIdInArea',
  };
  /** The results that make people: an original's line names their people, which pins them to it. */
  const MAKES_PEOPLE: ReadonlySet<string> = new Set(['SetHuman', 'SetHumanX', 'SetVehicle']);
  /** A decoded line with its names as written, where the original reads a line of digits as an id. */
  const named = (decoded: object) =>
    JSON.parse(JSON.stringify(decoded).replaceAll('{"ref":"id","id":7}', '{"ref":"name","name":"7"}'));

  it("gives every condition of the original the parameters the original's own line decodes to", () => {
    for (const row of MISSION_GOALS) {
      const kind = GOAL_KINDS[row[0]];
      const pick = GOAL_IMPORTS[row[0]];
      const lowered = lowerGoal(SCOPE, importedOf(kind, pick) as ConditionLine, kind);
      const decoded = decodeOriginalGoal({ key: 'goal', values: tokensOf(row) });
      expect(lowered, row[0]).toEqual(named(decodedOf(decoded, pick)));
    }
  });

  it("gives every action of the original the parameters the original's own line decodes to", () => {
    const notRun: readonly string[] = RESULTS_NOT_RUN;
    for (const row of MISSION_RESULTS) {
      if (notRun.includes(row[0])) continue;
      const kind = RESULT_KINDS[row[0] as keyof typeof RESULT_KINDS];
      const pick = RESULT_IMPORTS[row[0] as keyof typeof RESULT_IMPORTS];
      const lowered = lowerResult(SCOPE, importedOf(kind, pick) as ActionLine, kind);
      const decoded = decodeOriginalResult({ key: 'result', values: tokensOf(row) });
      const expected = named({
        ...decodedOf(decoded, pick),
        opcode: LOWERED_AS[row[0]] ?? row[0],
        ...(MAKES_PEOPLE.has(row[0]) ? { pinned: true } : {}),
        // A sound or page line names no seat, which our seat field lowers as every seat.
        ...(row[0] === 'PlaySound' || row[0] === 'PlayCutscene' ? { player: NAMED_SEAT_PLAYER } : {}),
        // The original's send is never peaceful.
        ...(row[0] === 'SendHuman' ? { peaceful: false } : {}),
      });
      expect(lowered, row[0]).toEqual('houseName' in expected ? { ...expected, houseName: LOOK } : expected);
    }
  });

  it('lowers a chest a line lays as the object line whose size is its contents type', () => {
    const laid = { point: 'p1', object: 'chest wooden', force: true } as const;
    expect(lowerResult(SCOPE, { kind: 'placeChest', ...laid, contents: 'anyHousePaper' }, 'line')).toEqual(
      lowerResult(SCOPE, { kind: 'placeObject', ...laid, size: CHEST_TYPES.anyHousePaper }, 'line'),
    );
  });

  it('lowers our own lines: a counter by its place, a list of rules in run order, not and a tally since activation', () => {
    expect(
      lowerGoal(SCOPE, { kind: 'counterIs', counter: 'ct4', comparison: 'atMost', value: -3 }, 'line'),
    ).toEqual({
      opcode: 'CounterIs',
      counter: 1,
      comparison: 'atMost',
      value: -3,
    });
    expect(
      lowerResult(SCOPE, { kind: 'switchOnRandomRules', rules: ['r2', 'r1'], count: 1 }, 'line'),
    ).toEqual({
      opcode: 'ActivateRandomMissions',
      missionIndexes: [9, 7],
      count: 1,
    });
    const lost = { kind: 'casualtyCount', seat: 0, count: 2, tally: 'soldiersLost' } as const;
    expect(lowerGoal(SCOPE, { ...lost, since: 'activation', not: true }, 'line')).toEqual({
      opcode: 'SoldiersDied',
      player: 0,
      amount: 2,
      sinceActivation: true,
      negated: true,
    });
    // From the start is the original's own tally, lowered as the original's line.
    expect(lowerGoal(SCOPE, { ...lost, since: 'start' }, 'line')).toEqual(lowerGoal(SCOPE, lost, 'line'));
    expect(() =>
      lowerGoal(SCOPE, { kind: 'counterIs', counter: 'ct9', comparison: 'equal', value: 0 }, 'line'),
    ).toThrow('danglingReference');
  });

  it('plays a map film by its place among the map`s films, for a seat or every seat', () => {
    const scope = { ...NOTHING, films: ['00000000000000f1', '00000000000000f2'] };
    expect(
      lowerResult(scope, { kind: 'playVideo', seat: 'every', film: '00000000000000f2' }, 'line'),
    ).toEqual({
      opcode: 'PlayVideo',
      player: NAMED_SEAT_PLAYER,
      film: 1,
    });
    expect(() =>
      lowerResult(scope, { kind: 'playVideo', seat: 0, film: '00000000000000f3' }, 'line'),
    ).toThrow('danglingReference at line.film (00000000000000f3)');
  });

  it('lowers a named form to what the game reads it as', () => {
    const reveal = lowerResult(NOTHING, { kind: 'revealArea', seat: 0, area: 'wholeMap' }, 'line');
    expect(reveal).toEqual({
      opcode: 'ExploreArea',
      player: 0,
      point: { hx: 0, hy: 0 },
      range: 0,
      wholeMap: true,
    });
    const marker = lowerResult(NOTHING, { kind: 'setScreenMarker', marker: 3, point: 'clear' }, 'line');
    expect(marker).toEqual({ opcode: 'SetGuiMarker', objectId: 3, point: { hx: 0, hy: 0 }, clear: true });
    const handover = lowerResult(
      SCOPE,
      {
        kind: 'transferAnimalsInArea',
        from: 'wild',
        species: 'wolves',
        area: 'a1',
        limit: 'all',
        to: 2,
      },
      'line',
    );
    expect(handover).toMatchObject({ player: 20, amount: 0, otherPlayer: 2 });
    expect(lowerGoal(NOTHING, { kind: 'never' }, 'line')).toEqual({ opcode: 'False' });
  });

  it('reveals an area that touches the map edge or has no range as that area, not the whole map', () => {
    const scope: LineScope = {
      ...NOTHING,
      places: new Map([['a1', { id: 'a1', kind: 'area', hx: 0, hy: 12, range: 0 }]]),
    };
    expect(lowerResult(scope, { kind: 'revealArea', seat: 0, area: 'a1' }, 'line')).toMatchObject({
      point: { hx: 0, hy: 12 },
      range: 0,
      wholeMap: false,
    });
  });
});
