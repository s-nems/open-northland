import { BuildingType as BuildingSchema, type BuildingType } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { economyIndex } from '../../../../../src/hud/statistics/tabs/economy/chain.js';

const WHEAT = 1;
const FLOUR = 2;
const WATER = 3;
const BREAD = 4;
const WOOD = 5;
const FOOD = 6;
const MILL = 20;
const BAKERY = 21;
const WELL = 22;
const WOODCUTTER_HUT = 23;
const WOODCUTTER = 40;
const COLLECTOR = 41;

const building = (fields: Readonly<Record<string, unknown>> & Pick<BuildingType, 'typeId'>): BuildingType =>
  BuildingSchema.parse({ id: `b${fields.typeId}`, kind: 'workplace', ...fields });

const index = economyIndex(
  {
    buildings: [
      building({
        typeId: MILL,
        recipes: [{ inputs: [{ goodType: WHEAT, amount: 1 }], outputs: [{ goodType: FLOUR, amount: 1 }] }],
      }),
      building({
        typeId: BAKERY,
        construction: [{ goodType: WOOD, amount: 4 }],
        recipes: [
          {
            inputs: [
              { goodType: FLOUR, amount: 1 },
              { goodType: WATER, amount: 1 },
            ],
            outputs: [{ goodType: BREAD, amount: 2 }],
          },
        ],
      }),
      building({ typeId: WELL, produces: [WATER], refillsOwnStock: true }),
      building({ typeId: WOODCUTTER_HUT, workers: [{ jobType: WOODCUTTER, count: 1 }] }),
      building({ typeId: 24, kind: 'storage', workers: [{ jobType: COLLECTOR, count: 3 }] }),
    ],
  },
  (jobType) => (jobType === WOODCUTTER || jobType === COLLECTOR ? [WOOD] : []),
  { formOf: (goodType) => (goodType === BREAD ? FOOD : goodType), eaten: (goodType) => goodType === FOOD },
);

describe('economyIndex', () => {
  it('links a good to the goods its recipes spend and the goods it is spent on', () => {
    expect(index.linksOf(FLOUR).inputs).toEqual([WHEAT]);
    expect(index.linksOf(FLOUR).outputs).toEqual([BREAD]);
    expect(index.linksOf(BREAD).inputs).toEqual([FLOUR, WATER]);
  });

  it('names the houses that make a good by recipe, by filling their shelf or as a gathering hut', () => {
    expect(index.linksOf(BREAD).producers).toEqual([BAKERY]);
    expect(index.linksOf(WATER).producers).toEqual([WELL]);
    expect(index.linksOf(WOOD).producers).toEqual([WOODCUTTER_HUT]);
  });

  it('names a gatherer posted at another kind of house by its job, not by the house', () => {
    expect(index.linksOf(WOOD).gatherers).toEqual([COLLECTOR]);
    expect(index.linksOf(BREAD).gatherers).toEqual([]);
  });

  it('names a dish maker among the makers of the food the dish becomes, which people eat', () => {
    expect(index.linksOf(FOOD).producers).toEqual([BAKERY]);
    expect(index.linksOf(BREAD).becomes).toBe(FOOD);
    expect(index.linksOf(FOOD).becomes).toBeNull();
    expect([index.linksOf(FOOD).eaten, index.linksOf(BREAD).eaten]).toEqual([true, false]);
  });

  it('names the houses that spend a good and whether buildings are raised with it', () => {
    expect(index.linksOf(WATER).consumers).toEqual([BAKERY]);
    expect(index.linksOf(WOOD).buildsWith).toBe(true);
    expect(index.linksOf(WHEAT).buildsWith).toBe(false);
  });
});
