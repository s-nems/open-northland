import { describe, expect, it } from 'vitest';
import { type BuildingLookRows, buildingLooks, defaultLook, variantLook } from '../src/building-looks.js';

const VIKING = 1;
const FRANK = 2;
const HOME_0 = 2;
const HOME_1 = 3;
const HEADQUARTERS = 16;
const TEMPLE = 30;
const WALL = 56;
/** The frank church's row in {@link ROWS}' `buildingLooks`. */
const CHURCH_LOOK = 6;
const CHURCH_FLAG = { x: 4, y: -20 };

function bob(tribeId: number, editName: string, level: number, typeId: number, paletteName = 'house01') {
  return { tribeId, editName, level, typeId, bmd: `${editName}.bmd`, paletteName, bobId: level };
}

const ROWS: BuildingLookRows = {
  buildings: [
    { typeId: HOME_0, id: 'home_level_00' },
    { typeId: HOME_1, id: 'home_level_01' },
    { typeId: HEADQUARTERS, id: 'headquarters' },
    { typeId: TEMPLE, id: 'work_temple' },
    { typeId: WALL, id: 'defence_wall' },
  ],
  tribes: [
    { typeId: VIKING, buildingSet: 'viking' },
    { typeId: FRANK, buildingSet: 'frank' },
  ],
  buildingSets: [{ id: 'viking', nation: VIKING }, { id: 'frank', nation: FRANK }, { id: 'walls' }],
  buildingLooks: [
    { set: 'viking', typeId: HOME_0, record: { tribeId: VIKING, editName: 'viking home' }, stageLevels: [0] },
    { set: 'viking', typeId: HOME_1, record: { tribeId: VIKING, editName: 'viking home' }, stageLevels: [1] },
    {
      set: 'viking',
      typeId: HEADQUARTERS,
      variant: 'ship',
      record: { tribeId: VIKING, editName: 'viking headquarters' },
      stageLevels: [0],
    },
    {
      set: 'viking',
      typeId: HEADQUARTERS,
      variant: 'hall',
      record: { tribeId: VIKING, editName: 'viking hall' },
      stageLevels: [0],
    },
    {
      set: 'frank',
      typeId: HEADQUARTERS,
      variant: 'palace',
      record: { tribeId: FRANK, editName: 'frank palace' },
      stageLevels: [0],
      mapOnly: true,
    },
    {
      set: 'frank',
      typeId: HEADQUARTERS,
      variant: 'castle',
      record: { tribeId: FRANK, editName: 'frank castle' },
      stageLevels: [0],
    },
    {
      set: 'frank',
      typeId: TEMPLE,
      record: { tribeId: FRANK, editName: 'frank church' },
      stageLevels: [0, 1],
    },
    { set: 'walls', typeId: WALL, record: { tribeId: VIKING, editName: 'Mur h' }, stageLevels: [0] },
  ],
  buildingBobs: [
    bob(VIKING, 'viking home', 0, HOME_0),
    bob(VIKING, 'viking home', 1, HOME_1),
    bob(VIKING, 'viking headquarters', 0, HEADQUARTERS),
    bob(VIKING, 'viking hall', 0, HEADQUARTERS),
    bob(FRANK, 'frank palace', 0, HEADQUARTERS),
    bob(FRANK, 'frank castle', 0, HEADQUARTERS),
    bob(FRANK, 'frank church', 0, TEMPLE),
    bob(FRANK, 'frank church', 1, TEMPLE),
    bob(FRANK, 'frank church', 1, TEMPLE, 'house02'),
    bob(VIKING, 'Mur h', 0, WALL),
  ],
  buildingFlagPoints: [
    { tribeId: FRANK, editName: 'frank church', typeId: TEMPLE, level: 1, ...CHURCH_FLAG },
  ],
};

describe('building looks', () => {
  const looks = buildingLooks(ROWS);

  it("resolves an identity to its record, its stage's record level, the bodies and the set's nation", () => {
    expect(looks.resolve({ houseType: 'work_temple', set: 'frank', stage: 1 })).toEqual({
      look: CHURCH_LOOK,
      typeId: TEMPLE,
      tribeId: FRANK,
      editName: 'frank church',
      level: 1,
      stages: 2,
      nation: FRANK,
      mapOnly: false,
      graphics: [
        {
          editName: 'frank church',
          level: 1,
          bmd: 'frank church.bmd',
          paletteName: 'house01',
          bobId: 1,
          flagPoint: CHURCH_FLAG,
        },
        {
          editName: 'frank church',
          level: 1,
          bmd: 'frank church.bmd',
          paletteName: 'house02',
          bobId: 1,
          flagPoint: CHURCH_FLAG,
        },
      ],
    });
    expect(looks.resolve({ houseType: 'home_level_01', set: 'viking' })).toMatchObject({
      editName: 'viking home',
      level: 1,
      stages: 1,
    });
    const wall = looks.resolve({ houseType: 'defence_wall', set: 'walls' });
    expect(wall).toMatchObject({ typeId: WALL, tribeId: VIKING, editName: 'Mur h', level: 0 });
    expect(wall).not.toHaveProperty('nation');
    expect(looks.resolve({ houseType: 'headquarters', set: 'frank', variant: 'palace' })).toMatchObject({
      editName: 'frank palace',
      mapOnly: true,
    });
  });

  it('names why an identity misses, never falling back to another look', () => {
    expect(
      [
        { houseType: 'work_castle', set: 'viking' },
        { houseType: 'headquarters', set: 'atlantis' },
        { houseType: 'defence_wall', set: 'viking' },
        { houseType: 'headquarters', set: 'viking' },
        { houseType: 'headquarters', set: 'viking', variant: 'tent' },
        { houseType: 'home_level_00', set: 'viking', variant: 'ship' },
        { houseType: 'work_temple', set: 'frank', stage: 2 },
        { houseType: 'home_level_00', set: 'viking', stage: 1 },
      ].map((identity) => looks.resolve(identity)),
    ).toEqual([
      ...[
        'unknownHouseType',
        'unknownSet',
        'typeNotInSet',
        'variantRequired',
        'unknownVariant',
        'unknownVariant',
      ].map((miss) => ({ miss })),
      // The frank church has two stages.
      { miss: 'stageOutOfRange', stages: 2 },
      { miss: 'stageOnUnstagedLook' },
    ]);
  });

  it('turns a house record at a level into the canonical identity that resolves back to it', () => {
    expect(looks.ofRecord(VIKING, 'viking home', 1)).toEqual({ houseType: 'home_level_01', set: 'viking' });
    expect(looks.ofRecord(VIKING, 'viking hall', 0)).toEqual({
      houseType: 'headquarters',
      set: 'viking',
      variant: 'hall',
    });
    expect(looks.ofRecord(FRANK, 'frank church', 1)).toEqual({
      houseType: 'work_temple',
      set: 'frank',
      stage: 1,
    });
    expect(looks.ofRecord(VIKING, 'Mur h', 0)).toEqual({ houseType: 'defence_wall', set: 'walls' });
    // Names match as written: the original's case folding belongs to the importer's name join.
    expect(looks.ofRecord(VIKING, 'mur h', 0)).toBeUndefined();
    expect(looks.ofRecord(FRANK, 'Mur h', 0)).toBeUndefined();
    expect(looks.ofRecord(VIKING, 'viking home', 2)).toBeUndefined();
  });

  it("lists sets and looks in pack order, each tribe's set and the look a nation builds", () => {
    expect(looks.sets).toEqual([
      { id: 'viking', nation: VIKING },
      { id: 'frank', nation: FRANK },
      { id: 'walls' },
    ]);
    expect(looks.looksOf('frank').map((look) => [look.houseType, look.variant, look.mapOnly])).toEqual([
      ['headquarters', 'palace', true],
      ['headquarters', 'castle', false],
      ['work_temple', undefined, false],
    ]);
    // Each look knows its row in the lane.
    expect(looks.looksOf('frank').map((look) => ROWS.buildingLooks?.[look.index]?.record.editName)).toEqual([
      'frank palace',
      'frank castle',
      'frank church',
    ]);
    expect(looks.looksOf('atlantis')).toEqual([]);
    expect(looks.buildDefault('frank', HEADQUARTERS)?.variant).toBe('castle');
    expect(looks.buildDefault('viking', HEADQUARTERS)?.variant).toBe('ship');
    expect(looks.buildDefault('viking', WALL)).toBeUndefined();
    expect([looks.setOfTribe(VIKING), looks.setOfTribe(FRANK), looks.setOfTribe(WALL)]).toEqual([
      'viking',
      'frank',
      undefined,
    ]);
  });

  it("takes a pair's first look that is not map-only as its default", () => {
    expect(defaultLook([{ mapOnly: true, id: 'a' }, { id: 'b' }, { id: 'c' }])?.id).toBe('b');
    expect(defaultLook([{ mapOnly: true }])).toBeUndefined();
  });

  it('keeps a named variant where the pair has it, map-only or not, else takes the default look', () => {
    const pair = [
      { mapOnly: true, variant: 'stone' },
      { variant: 'timber' },
      { mapOnly: true, variant: 'patrician' },
    ];
    expect(variantLook(pair, 'patrician')).toBe(pair[2]);
    expect(variantLook(pair, 'gabled')).toBe(pair[1]);
    expect(variantLook(pair, undefined)).toBe(pair[1]);
  });
});
