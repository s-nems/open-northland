import { describe, expect, it } from 'vitest';
import { createHumanPaletteIdentity } from '../../../../src/data/palettes/human-palettes.js';
import type { DrawItem } from '../../../../src/data/scene/index.js';
import {
  humanLayerRow,
  humanPaletteIdentity,
} from '../../../../src/gpu/sprite-pool/layers/human-palette-row.js';
import type { SettlerCharacterSet, SpriteSheet } from '../../../../src/gpu/textures/sprite-sheet.js';
import { syntheticHumanLut } from '../../../support/human-palettes.js';

const CHAIN_MAIL = 35;
const CHAIN_TIER = 3;
const HERO_JOB = 43;
const OWNER = 2;
const SOLDIER_JOB = 31;
const UNARMORED_TIER = 0;

const look = { body: 'body', head: 'head', random: ['roll'] };
const item: DrawItem = {
  kind: 'settler',
  ref: 9,
  x: 0,
  y: 0,
  depth: 0,
  player: OWNER,
  jobType: HERO_JOB,
  armorGood: CHAIN_MAIL,
};

function sheetWith(characters: SettlerCharacterSet): SpriteSheet {
  return {
    source: {} as SpriteSheet['source'],
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 0, building: 0, resource: 0 },
    characters,
    palette: syntheticHumanLut(new Map([[CHAIN_MAIL, CHAIN_TIER]]), undefined, new Set([SOLDIER_JOB])),
  };
}

const plain = { byJob: {}, default: { palette: look } } as unknown as SettlerCharacterSet;
const heroes = {
  byJob: {},
  fixedByJob: { [HERO_JOB]: { palette: look } },
  default: { palette: look },
} as unknown as SettlerCharacterSet;

describe('a settler palette identity', () => {
  it('reads the look, owner, sex, stable seed and worn armor tier off the item', () => {
    const out = createHumanPaletteIdentity(look);
    expect(humanPaletteIdentity(sheetWith(plain), { ...item, female: true }, out)).toBe(true);
    expect(out).toMatchObject({ look, player: OWNER, female: true, seed: item.ref, armorTier: CHAIN_TIER });
  });

  it('reads the carried good only while the settler carries it', () => {
    const WHEAT = 4;
    const out = createHumanPaletteIdentity(look);
    humanPaletteIdentity(sheetWith(plain), { ...item, carrying: true, carryGood: WHEAT }, out);
    expect(out.carried).toBe(WHEAT);
    humanPaletteIdentity(sheetWith(plain), { ...item, carrying: false, carryGood: WHEAT }, out);
    expect(out.carried).toBeUndefined();
  });

  it('keeps a fixed hero character out of the armor recipes despite its mechanical armor', () => {
    const out = createHumanPaletteIdentity(look);
    humanPaletteIdentity(sheetWith(heroes), item, out);
    expect(out.armorTier).toBeUndefined();
  });

  it("gives a heroine's fixed look the men's player recipe so its body takes the team colour", () => {
    const out = createHumanPaletteIdentity(look);
    humanPaletteIdentity(sheetWith(heroes), { ...item, jobType: HERO_JOB, female: true }, out);
    expect(out.female).toBe(false);
    humanPaletteIdentity(sheetWith(plain), { ...item, female: true }, out);
    expect(out.female).toBe(true);
  });

  it('gives a soldier wearing no armor tier 0 and a civilian wearing none no armor recipe', () => {
    const out = createHumanPaletteIdentity(look);
    const { armorGood: _armor, jobType: _job, ...bare } = item;
    humanPaletteIdentity(sheetWith(plain), { ...bare, jobType: SOLDIER_JOB }, out);
    expect(out.armorTier).toBe(UNARMORED_TIER);
    humanPaletteIdentity(sheetWith(plain), { ...bare, jobType: SOLDIER_JOB, armorGood: CHAIN_MAIL }, out);
    expect(out.armorTier).toBe(CHAIN_TIER);
    humanPaletteIdentity(sheetWith(plain), bare, out);
    expect(out.armorTier).toBeUndefined();
  });

  it("reads the held weapon's material ramp off the look by job", () => {
    const SPEAR_JOB = 32;
    const armed = { ...look, weapon: { bands: [14], rampByJob: { [SPEAR_JOB]: 'hair brown' } } };
    const spearmen = { byJob: {}, default: { palette: armed } } as unknown as SettlerCharacterSet;
    const out = createHumanPaletteIdentity(armed);
    humanPaletteIdentity(sheetWith(spearmen), { ...item, jobType: SPEAR_JOB }, out);
    expect(out.weaponRamp).toBe('hair brown');
    humanPaletteIdentity(sheetWith(spearmen), { ...item, jobType: SOLDIER_JOB }, out);
    expect(out.weaponRamp).toBeUndefined();
  });
});

describe('a driven cart palette identity', () => {
  const HANDCART = 1;
  const TRADER = 25;
  const VIKING = 1;
  const RIDER = 40;
  const CART = 41;
  const traderLook = { body: 'trader', head: 'trader', random: [] };
  const trader = {
    palette: traderLook,
    binding: { idle: 0, cartDrive: { [HANDCART]: { idle: 3, moving: { start: 3, dirs: 8, stride: 1 } } } },
  };
  const sheet: SpriteSheet = {
    ...sheetWith({
      byJob: { [TRADER]: trader },
      default: { palette: look },
    } as unknown as SettlerCharacterSet),
    cartDrive: {
      commanderJobs: new Set([TRADER]),
      lookJob: TRADER,
      cartRecipeByVehicleType: { [HANDCART]: 'handcart' },
    },
  };
  const cart: DrawItem = {
    kind: 'vehicle',
    ref: CART,
    x: 0,
    y: 0,
    depth: 0,
    typeId: HANDCART,
    player: OWNER,
    driver: { ref: RIDER, jobType: TRADER, tribe: VIKING, female: true },
  };

  it("rolls from the rider's own seed and sex, in the trader look, with the cart recipe on top", () => {
    const out = createHumanPaletteIdentity(look);
    expect(humanPaletteIdentity(sheet, cart, out)).toBe(true);
    expect(out).toMatchObject({
      look: traderLook,
      player: OWNER,
      female: true,
      seed: RIDER,
      cart: 'handcart',
      armorTier: undefined,
    });
  });
});

describe('humanLayerRow', () => {
  it("sends a head overlay to the row under its human's body row", () => {
    expect(humanLayerRow({ head: true }, 6)).toBe(7);
    expect(humanLayerRow({}, 6)).toBe(6);
  });
});
