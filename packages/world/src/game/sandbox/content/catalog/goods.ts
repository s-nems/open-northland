import {
  CLAY_HARVEST_ATOMIC,
  CULTIVATE_ATOMIC,
  GOLD_HARVEST_ATOMIC,
  HARVEST_ATOMIC,
  HARVEST_CADAVER_ATOMIC,
  IRON_HARVEST_ATOMIC,
  MUSHROOM_HARVEST_ATOMIC,
  PLANT_ATOMIC,
  STONE_HARVEST_ATOMIC,
  WHEAT_HARVEST_ATOMIC,
} from '@open-northland/content/catalog/atomics';
import { FARMING_BALANCE_BY_ID } from '@open-northland/content/catalog/farming';
import { GATHERING_BALANCE_BY_ID } from '@open-northland/content/catalog/gathering';
import { EXTENDED_GOODS, PRODUCE_ATOMIC_BY_GOOD_ID } from '@open-northland/content/catalog/goods';
import { EQUIP_CLASS_BY_TYPE } from '@open-northland/content/catalog/ids/economy/goods';
import {
  BUILDING_CATAPULT_YARD,
  BUILDING_HANDCART_YARD,
  BUILDING_OXCART_YARD,
  BUILDING_SHIP_SMALL_YARD,
  GOOD_CATAPULT,
  GOOD_COIN,
  GOOD_GOLD,
  GOOD_HANDCART,
  GOOD_IRON,
  GOOD_MUD,
  GOOD_MUSHROOM,
  GOOD_NONE,
  GOOD_OXCART,
  GOOD_PLANK,
  GOOD_SHIP_SMALL,
  GOOD_STONE,
  GOOD_WHEAT,
  GOOD_WOOD,
} from '@open-northland/content/catalog/ids/index';
import { resourceLandscapeType } from '../../landscape.js';

/** The goods a cadaver yields, the extracted rows that carry the cadaver harvest atomic. */
const CADAVER_GOOD_IDS: readonly string[] = ['leather', 'meat'];

/** The vehicle good to yard pairing of `logicdefines.inc` (`GOOD_TYPE_VEHICLE_*` / `HOUSE_TYPE_VEHICLE_*`),
 *  for the vehicles the sandbox builds. */
const VEHICLE_HOUSE_BY_GOOD: ReadonlyMap<number, number> = new Map([
  [GOOD_HANDCART, BUILDING_HANDCART_YARD],
  [GOOD_OXCART, BUILDING_OXCART_YARD],
  [GOOD_SHIP_SMALL, BUILDING_SHIP_SMALL_YARD],
  [GOOD_CATAPULT, BUILDING_CATAPULT_YARD],
]);

export function buildSandboxGoods(): readonly object[] {
  return [
    { typeId: GOOD_NONE, id: 'none' },
    {
      typeId: GOOD_WOOD,
      id: 'wood',
      weight: 1,
      atomics: { harvest: HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.wood, harvest: resourceLandscapeType(GOOD_WOOD) },
    },
    { typeId: GOOD_PLANK, id: 'plank', weight: 1 },
    { typeId: GOOD_COIN, id: 'coin' },
    {
      typeId: GOOD_STONE,
      id: 'stone',
      weight: 1,
      atomics: { harvest: STONE_HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.stone, harvest: resourceLandscapeType(GOOD_STONE) },
    },
    {
      typeId: GOOD_MUD,
      id: 'mud',
      weight: 1,
      atomics: { harvest: CLAY_HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.mud, harvest: resourceLandscapeType(GOOD_MUD) },
    },
    {
      typeId: GOOD_IRON,
      id: 'iron',
      weight: 1,
      atomics: { harvest: IRON_HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.iron, harvest: resourceLandscapeType(GOOD_IRON) },
    },
    {
      typeId: GOOD_GOLD,
      id: 'gold',
      weight: 1,
      atomics: { harvest: GOLD_HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.gold, harvest: resourceLandscapeType(GOOD_GOLD) },
    },
    {
      typeId: GOOD_MUSHROOM,
      id: 'mushroom',
      weight: 1,
      atomics: { harvest: MUSHROOM_HARVEST_ATOMIC },
      gathering: { ...GATHERING_BALANCE_BY_ID.mushroom, harvest: resourceLandscapeType(GOOD_MUSHROOM) },
    },
    ...EXTENDED_GOODS.map((good) => {
      const equip = EQUIP_CLASS_BY_TYPE.get(good.typeId);
      const carcassGood = CADAVER_GOOD_IDS.includes(good.id);
      const produce = PRODUCE_ATOMIC_BY_GOOD_ID[good.id];
      const vehicleHouse = VEHICLE_HOUSE_BY_GOOD.get(good.typeId);
      const atomics = {
        ...(carcassGood ? { harvest: HARVEST_CADAVER_ATOMIC } : {}),
        ...(good.typeId === GOOD_WHEAT
          ? { harvest: WHEAT_HARVEST_ATOMIC, cultivate: CULTIVATE_ATOMIC, plant: PLANT_ATOMIC }
          : {}),
        ...(produce !== undefined ? { produce } : {}),
      };
      return {
        typeId: good.typeId,
        id: good.id,
        name: good.name,
        weight: 1,
        ...(equip !== undefined ? { equip } : {}),
        ...(good.homeQuality !== undefined ? { homeQuality: good.homeQuality } : {}),
        ...(Object.keys(atomics).length > 0 ? { atomics } : {}),
        ...(good.typeId === GOOD_WHEAT ? { farming: FARMING_BALANCE_BY_ID.wheat } : {}),
        ...(vehicleHouse !== undefined ? { vehicleHouse } : {}),
      };
    }),
  ];
}
