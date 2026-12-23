import { BuildingType, DEFAULT_RECIPE_TICKS, GoodType, TribeRecord } from '@open-northland/data';
import { extractGoods, parseIniSections } from '@open-northland/formats/ini';
import { describe, expect, it } from 'vitest';
import { GOODTYPES_INI } from '../../../../../packages/formats/test/fixtures/ini-sources.js';
import { fillBuildingRecipes, pairVehicleGoods } from '../../../src/stages/ir/building-recipes.js';

describe('fillBuildingRecipes', () => {
  // The goods table carries the input side: guildmark (27) <- productionInputGoods 22 24; dusktonic (31)
  // <- productionInputGoods 20 20 24 24 22 (= 2×good20 + 2×good24 + 1×good22). thornreed (22)/glimmerdew
  // (20) are raw (no inputs). So a workplace producing guildmark should get a guildmark recipe with
  // inputs {thornreed,palegrain}; one producing a raw good an empty-input recipe (still a producer).
  const GOODS = extractGoods(parseIniSections(GOODTYPES_INI), { file: 'goodtypes.ini' });
  const src = { file: 'houses.ini', block: 'logichousetype', layer: 'mod' as const };
  const building = (typeId: number, id: string, produces: number[]) =>
    BuildingType.parse({ typeId, id, kind: 'workplace', produces, source: src });

  it('preserves the repeated-input quantity through the join (dusktonic: 2×20, 2×24, 1×22)', () => {
    const [lab] = fillBuildingRecipes([building(14, 'lab', [31])], GOODS, []);
    expect(lab?.recipes[0]?.inputs).toEqual([
      { goodType: 20, amount: 2 },
      { goodType: 22, amount: 1 },
      { goodType: 24, amount: 2 },
    ]);
    expect(lab?.recipes[0]?.outputs).toEqual([{ goodType: 31, amount: 1 }]);
  });

  it('emits one recipe PER produced good, each with only its own inputs, in produces order', () => {
    const [multi] = fillBuildingRecipes([building(15, 'multi', [27, 31])], GOODS, []);
    expect(multi?.recipes).toEqual([
      {
        inputs: [
          { goodType: 22, amount: 1 },
          { goodType: 24, amount: 1 },
        ],
        outputs: [{ goodType: 27, amount: 1 }],
        ticks: DEFAULT_RECIPE_TICKS,
      },
      {
        inputs: [
          { goodType: 20, amount: 2 },
          { goodType: 22, amount: 1 },
          { goodType: 24, amount: 2 },
        ],
        outputs: [{ goodType: 31, amount: 1 }],
        ticks: DEFAULT_RECIPE_TICKS,
      },
    ]);
  });

  it('gives a producer of a raw good an empty-input recipe (still a producer)', () => {
    const [cutter] = fillBuildingRecipes([building(16, 'cutter', [22])], GOODS, []);
    expect(cutter?.recipes).toEqual([
      { inputs: [], outputs: [{ goodType: 22, amount: 1 }], ticks: DEFAULT_RECIPE_TICKS },
    ]);
  });

  it('gives no recipe to a house that refills its own stock', () => {
    const well = BuildingType.parse({ ...building(10, 'well', [22]), refillsOwnStock: true });
    const [filled] = fillBuildingRecipes([well], GOODS, []);
    expect(filled?.recipes).toEqual([]);
  });

  it('drops only the field-farmed output when a workplace also makes a manufactured good', () => {
    // produces [24, 27]: palegrain (24) is field-grown and excluded; guildmark (27) stays, so the
    // recipe list is guildmark alone - with its own inputs thornreed (22) + palegrain (24), a field
    // good being a valid recipe *input* even though it is never a synthesized *output*.
    const [mixed] = fillBuildingRecipes([building(17, 'mixed', [24, 27])], GOODS, []);
    expect(mixed?.recipes).toHaveLength(1);
    expect(mixed?.recipes[0]?.outputs).toEqual([{ goodType: 27, amount: 1 }]);
    expect(mixed?.recipes[0]?.inputs).toEqual([
      { goodType: 22, amount: 1 },
      { goodType: 24, amount: 1 },
    ]);
  });

  it('keeps only the products a worker job enables, as the animal farm keeps only its breeding', () => {
    const BREEDER = 16;
    const tribe = TribeRecord.parse({
      typeId: 1,
      id: 'viking',
      jobEnables: [{ jobType: BREEDER, kind: 'good', targetId: 27 }],
    });
    const farm = BuildingType.parse({
      typeId: 17,
      id: 'farm',
      kind: 'workplace',
      produces: [31, 27],
      workers: [{ jobType: BREEDER, count: 2 }],
      source: src,
    });
    const [filled] = fillBuildingRecipes([farm], GOODS, [tribe]);
    expect(filled?.recipes.flatMap((r) => r.outputs.map((o) => o.goodType))).toEqual([27]);
  });
});

describe('pairVehicleGoods', () => {
  const src = { file: 'houses.ini', block: 'logichousetype', layer: 'mod' as const };
  // The real ids: the catapult good (63) pairs with the catapult house (46) through the shared
  // `VEHICLE_CATAPULT` define suffix, the handcart good (59) with house 42.
  const good = (typeId: number, id: string) => GoodType.parse({ typeId, id });
  const catapultYard = BuildingType.parse({
    typeId: 46,
    id: 'catapult',
    kind: 'vehicle',
    vehicleType: 5,
    source: src,
  });

  it('stamps the vehicle house onto the good the define pairs with a vehicle house in the set', () => {
    const goods = [good(5, 'wood'), good(59, 'handcart'), good(63, 'catapult')];
    const paired = pairVehicleGoods(goods, [catapultYard]);
    expect(paired.map((g) => g.vehicleHouse)).toEqual([undefined, undefined, 46]);
    expect(paired[0]).toBe(goods[0]); // an unpaired good keeps its identity
  });
});
