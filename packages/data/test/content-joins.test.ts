import { describe, expect, it } from 'vitest';
import type { OriginalSpellings } from '../src/content-joins.js';
import { type AuthoredJoinRows, contentJoins, currentName } from '../src/content-joins.js';

const BYZANTINE = 3;
const DRAGON = 42;
const SOLDIER_UNARMED = 31;
const SOLDIER_SPEAR_WOODEN = 32;
const SOLDIER_SWORD_SHORT = 34;
const SOLDIER_SWORD_LONG = 35;
const SOLDIER_SABER_SHORT = 36;
const SOLDIER_AXE_BIG = 39;
const HERO_SWORD_BJARNI = 44;
const HERO_AXE = 46;

const JOBS = [
  { typeId: SOLDIER_UNARMED, id: 'soldier_unarmed', name: 'soldier_unarmed' },
  { typeId: SOLDIER_SPEAR_WOODEN, id: 'soldier_spear_wooden', name: 'soldier_spear_wooden' },
  { typeId: SOLDIER_SWORD_SHORT, id: 'soldier_sword_short', name: 'soldier_sword_short' },
  { typeId: SOLDIER_SWORD_LONG, id: 'soldier_sword_long', name: 'soldier_sword_long' },
  { typeId: HERO_SWORD_BJARNI, id: 'hero_sword_bjarni', name: 'hero_sword_BJARNI' },
];

/** A pack without the retired trades and with the dragon tribe. */
const PACK: AuthoredJoinRows = {
  jobs: JOBS,
  tribes: [
    { typeId: BYZANTINE, id: 'byzantine' },
    { typeId: DRAGON, id: 'dragon' },
  ],
};

/** A pack that still carries the retired trades and has no dragon tribe. */
const OLD_PACK: AuthoredJoinRows = {
  jobs: [
    ...JOBS,
    { typeId: SOLDIER_SABER_SHORT, id: 'soldier_saber_short', name: 'soldier_saber_short' },
    { typeId: HERO_AXE, id: 'hero_axe', name: 'hero_axe_???' },
  ],
  tribes: [{ typeId: BYZANTINE, id: 'byzantine' }],
};

describe('contentJoins legacy units', () => {
  it('places a Byzantine wooden spearman as the dragon, and leaves him be in a pack without one', () => {
    expect(contentJoins(PACK).unit(BYZANTINE, SOLDIER_SPEAR_WOODEN)).toEqual({
      tribe: DRAGON,
      job: SOLDIER_UNARMED,
    });
    expect(contentJoins(PACK).unit(BYZANTINE, SOLDIER_SWORD_SHORT)).toEqual({
      tribe: BYZANTINE,
      job: SOLDIER_SWORD_SHORT,
    });
    expect(contentJoins(OLD_PACK).unit(BYZANTINE, SOLDIER_SPEAR_WOODEN)).toEqual({
      tribe: BYZANTINE,
      job: SOLDIER_SPEAR_WOODEN,
    });
  });

  it('joins a retired trade by name in any spelling and by id as its replacement', () => {
    const joins = contentJoins(PACK);
    expect(joins.job('SOLDIER_SABER_SHORT')).toBe(SOLDIER_SWORD_SHORT);
    expect(joins.job('soldier_axe_big')).toBe(SOLDIER_SWORD_LONG);
    expect(joins.job('hero_axe_???')).toBe(HERO_SWORD_BJARNI);
    expect(joins.jobId(SOLDIER_AXE_BIG)).toBe(SOLDIER_SWORD_LONG);
    expect(joins.jobId(HERO_AXE)).toBe(HERO_SWORD_BJARNI);
    expect(joins.jobId(SOLDIER_SPEAR_WOODEN)).toBe(SOLDIER_SPEAR_WOODEN);
  });

  it('keeps a retired trade the pack still defines', () => {
    const joins = contentJoins(OLD_PACK);
    expect(joins.job('soldier_saber_short')).toBe(SOLDIER_SABER_SHORT);
    expect(joins.job('hero_axe_???')).toBe(HERO_AXE);
    expect(joins.jobId(SOLDIER_SABER_SHORT)).toBe(SOLDIER_SABER_SHORT);
  });
});

const SWORD_SHORT = 41;
const CART_CREW = 50;
const DEER = 12;
const MANSION = 27;
/** A good of its own a pack might still spell as the old spelling does. */
const OLD_SPELLING_GOOD = 99;

/** Old spellings a conversion of an original passes the joins. */
const OLD_SPELLINGS: OriginalSpellings = {
  goods: { sword_shord: 'sword_short' },
  jobs: { vehicle_cart: 'vehicle_handcart' },
  tribes: { deers: 'deer' },
  houses: { 'byzantine manson': 'byzantine mansion' },
};

/** A pack spelling the records the old spellings name as the pack does now. */
const RENAMED_PACK: AuthoredJoinRows = {
  goods: [{ typeId: SWORD_SHORT, id: 'sword_short', name: 'sword_short' }],
  jobs: [{ typeId: CART_CREW, id: 'vehicle_handcart', name: 'vehicle_handcart' }],
  tribes: [
    { typeId: BYZANTINE, id: 'byzantine' },
    { typeId: DEER, id: 'deer', name: 'deer' },
  ],
  animals: [{ tribeType: DEER, hitpointsAdult: 1 }],
  buildingBobs: [{ editName: 'byzantine mansion', level: 0, typeId: MANSION, tribeId: BYZANTINE }],
};

describe('currentName', () => {
  it('leaves a name its table does not rename, even one every object answers to', () => {
    expect(currentName(OLD_SPELLINGS, 'goods', 'sword_shord')).toBe('sword_short');
    expect(currentName(OLD_SPELLINGS, 'goods', 'constructor')).toBe('constructor');
  });
});

describe('contentJoins old spellings', () => {
  it('joins an old spelling it is given as the record, in any case', () => {
    const joins = contentJoins(RENAMED_PACK, OLD_SPELLINGS);
    expect(joins.good('SWORD_SHORD')).toBe(SWORD_SHORT);
    expect(joins.job('vehicle_cart')).toBe(CART_CREW);
    expect(joins.tribe('deers')).toBe(DEER);
    expect(joins.animal('Deers')).toBe(DEER);
    expect(joins.buildingBob('Byzantine Manson', 0)).toEqual(joins.buildingBob('byzantine mansion', 0));
    expect(joins.buildingType('byzantine manson')).toBe(MANSION);
  });

  it("follows an original's spelling through a later rename of the name it leads to", () => {
    const BLADE = 7;
    const joins = contentJoins(
      { goods: [{ typeId: BLADE, id: 'blade', name: 'blade' }] },
      { goods: { sword_shord: 'sword_short' } },
      { goods: { sword_short: 'blade' } },
    );
    expect(joins.good('sword_shord')).toBe(BLADE);
    expect(joins.good('sword_short')).toBe(BLADE);
  });

  it('joins no old spelling it is not given, as for a map of the format', () => {
    const joins = contentJoins(RENAMED_PACK);
    expect(joins.good('sword_shord')).toBeUndefined();
    expect(joins.tribe('deers')).toBeUndefined();
    expect(joins.buildingBob('byzantine manson', 0)).toBeUndefined();
  });

  it('keeps an old spelling the pack still defines as its own record', () => {
    const joins = contentJoins(
      {
        goods: [
          ...(RENAMED_PACK.goods ?? []),
          { typeId: OLD_SPELLING_GOOD, id: 'sword_shord', name: 'sword_shord' },
        ],
      },
      OLD_SPELLINGS,
    );
    expect(joins.good('sword_shord')).toBe(OLD_SPELLING_GOOD);
  });
});

describe('contentJoins house names', () => {
  const CATHEDRAL = 1;
  const HARBOUR = 40;
  const STOCK = 41;
  const house = (editName: string, level: number, typeId: number) => ({
    editName,
    level,
    typeId,
    tribeId: BYZANTINE,
  });

  it('joins a house name in any case at its level, but not one with a stray trailing space', () => {
    const joins = contentJoins({ buildingBobs: [house('byzantine stock', 0, STOCK)] });
    expect(joins.buildingBob('BYZANTINE Stock', 0)?.typeId).toBe(STOCK);
    expect(joins.buildingBob('byzantine stock ', 0)).toBeUndefined();
    expect(joins.buildingBob('byzantine stock', 1)).toBeUndefined();
  });

  it('joins a legacy house name as the defined house it stands for, at its own level', () => {
    const joins = contentJoins({
      buildingBobs: [
        house('byzantine cathedral', 0, CATHEDRAL),
        house('byzantine harbour01', 2, HARBOUR),
        house('byzantine stock', 0, STOCK),
      ],
    });
    expect(joins.buildingBob('Byzantine headquarters house', 0)?.typeId).toBe(CATHEDRAL);
    expect(joins.buildingBob('byzantine stock', 2)?.typeId).toBe(HARBOUR);
    // `byzantine mansion`, the armory's house, is absent from these rows.
    expect(joins.buildingBob('byzantine armory', 0)).toBeUndefined();
    // A table that defines the name itself wins over the legacy mapping.
    expect(joins.buildingBob('byzantine stock', 0)?.typeId).toBe(STOCK);
  });
});
