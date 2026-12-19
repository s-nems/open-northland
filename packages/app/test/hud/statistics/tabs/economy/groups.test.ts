import { GoodType, WeaponType } from '@open-northland/data';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { goodsGroups } from '../../../../../src/hud/statistics/tabs/economy/groups.js';
import { foodTotal, type GoodRow } from '../../../../../src/hud/statistics/tabs/economy/rows.js';

const sandbox = sandboxContent();
const WOOD = 1;
const STONE = 2;
const IRON = 3;
const WHEAT = 4;
const FLOUR = 5;
const FOOD = 6;
const BREAD = 7;
const BOW = 8;
const SWORD = 9;
const AMULET = 10;
const COIN = 11;
const TOOL = 12;
const POT = 13;
const BOW_REACH = 15;
const SWORD_REACH = 1;
const ARROWS = 1;

const input = (goodType: number) => ({ goodType, amount: 1 });
const onMap = { producedOnMap: true, producedInHouse: false, inputGood: true };
const goods = [
  GoodType.parse({ typeId: WOOD, id: 'wood', classification: onMap }),
  GoodType.parse({ typeId: STONE, id: 'stone', classification: onMap }),
  GoodType.parse({ typeId: IRON, id: 'iron', classification: onMap }),
  GoodType.parse({ typeId: WHEAT, id: 'wheat', classification: onMap }),
  GoodType.parse({ typeId: FLOUR, id: 'flour', productionInputs: [input(WHEAT)] }),
  GoodType.parse({ typeId: FOOD, id: 'food_simple' }),
  GoodType.parse({ typeId: BREAD, id: 'bread', productionInputs: [input(FLOUR)] }),
  GoodType.parse({ typeId: BOW, id: 'bow', equip: { category: 'weapon' } }),
  GoodType.parse({
    typeId: SWORD,
    id: 'sword',
    productionInputs: [input(WOOD), input(IRON)],
    equip: { category: 'weapon' },
  }),
  GoodType.parse({
    typeId: AMULET,
    id: 'amulet',
    productionInputs: [input(IRON)],
    equip: { category: 'misc' },
  }),
  GoodType.parse({ typeId: COIN, id: 'coin', productionInputs: [input(IRON)] }),
  GoodType.parse({
    typeId: TOOL,
    id: 'tool',
    productionInputs: [input(WOOD)],
    equip: { category: 'tool', wears: true, uses: 1 },
  }),
  GoodType.parse({
    typeId: POT,
    id: 'pot',
    productionInputs: [input(STONE)],
    homeQuality: {
      effect: 'cooking',
      deliveryValue: 1,
      minimumHomeLevel: 0,
      capacity: 1,
      fetchBelow: 0,
      useCost: 1,
    },
  }),
];
// Wood builds three houses against the two recipes that use it, stone two against one; iron one against
// the three recipes that use it.
const [first, second, third] = sandbox.buildings;
if (first === undefined || second === undefined || third === undefined) {
  throw new Error('the sandbox has too few buildings');
}
const content = {
  ...sandbox,
  goods,
  weapons: [
    WeaponType.parse({ typeId: 1, id: 'bow', goodType: BOW, munitionType: ARROWS, maxRange: BOW_REACH }),
    WeaponType.parse({ typeId: 2, id: 'sword', goodType: SWORD, maxRange: SWORD_REACH }),
  ],
  buildings: [
    { ...first, construction: [input(WOOD), input(STONE), input(IRON)] },
    { ...second, construction: [input(WOOD), input(STONE)] },
    { ...third, construction: [input(WOOD)] },
  ],
};

describe('goods groups', () => {
  const groups = goodsGroups(content);

  it('groups the goods off the content: what is eaten and made into food, building, raw, arms, the rest', () => {
    const by = (group: string): number[] =>
      goods.filter((good) => groups.groupOf(good.typeId) === group).map((good) => good.typeId);
    expect(by('food')).toEqual([WHEAT, FLOUR, FOOD, BREAD]);
    expect(by('building')).toEqual([WOOD, STONE]);
    expect(by('resources')).toEqual([IRON]);
    expect(by('arms')).toEqual([BOW, SWORD]);
    expect(by('other')).toEqual([AMULET, COIN, TOOL, POT]);
    expect(groups.edible(BREAD)).toBe(true);
    expect(groups.edible(FLOUR)).toBe(false);
  });

  it('stands an eaten good, the shortest-reach weapon and the most used building good for their groups', () => {
    expect(groups.icons).toEqual({
      food: 'food_simple',
      building: 'wood',
      resources: 'iron',
      arms: 'sword',
      other: 'amulet',
    });
  });
});

describe('foodTotal', () => {
  const row = (goodType: number, stock: number, balance: number): GoodRow => ({
    goodType,
    goodId: undefined,
    name: '',
    stock,
    trend: [],
    flow: { produced: Math.max(0, balance), consumed: Math.max(0, -balance), balance },
    lasts: { kind: 'steady' },
    alert: null,
    inactive: false,
  });

  it('sums the eaten goods alone and says how long they last together', () => {
    const edible = (goodType: number): boolean => goodType === FOOD || goodType === BREAD;
    const total = foodTotal([row(FOOD, 30, -4), row(BREAD, 10, 2), row(FLOUR, 99, -9)], edible, 5);
    expect(total.stock).toBe(40);
    expect(total.flow).toEqual({ produced: 2, consumed: 4, balance: -2 });
    expect(total.lasts).toEqual({ kind: 'falls', minutes: 20 });
    expect(total.alert).toBe('low');
    expect(foodTotal([row(FOOD, 30, -4)], edible, 1).lasts).toEqual({ kind: 'early' });
  });
});
