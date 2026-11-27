import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import type { ResultLine, Seat, SubMapId, TextId, TributeId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Reward, rewardLines } from './rewards.js';
import { type RecipeEdit, writeRecipe } from './writer.js';

/** A good the price asks for, and how many of it. */
export interface PriceGood {
  readonly good: string;
  readonly amount: number;
}

/** What „Sklep: trybut za nagrodę” asks (RULES.md section 5, recipe 5). */
export interface Shop {
  /** The seat that pays, and the seat whose row of the payer's diplomacy window lists the tribute. */
  readonly buyer: Seat;
  readonly seller: Seat;
  /** The tribute's description in the payer's diplomacy window, in the map's language. */
  readonly text: string;
  readonly price: readonly PriceGood[];
  readonly reward: Reward;
  /** The shop opens again after each payment. */
  readonly repeat: boolean;
}

/** The names the recipe writes in the author's language: its folder's, the opening rule's, the paid
 *  rule's and the new tribute's. */
export interface ShopNames {
  readonly folder: string;
  readonly opening: string;
  readonly paid: string;
  readonly tribute: string;
}

/**
 * „Sklep”: a rule on at start opens the tribute and asks its price in one go, so it is never paid
 * empty, then switches on the rule that waits for the payment and gives the reward; a shop that opens
 * again asks the same price anew after the reward and repeats.
 */
export function shop(map: MapContent, subMap: SubMapId | null, values: Shop, names: ShopNames): RecipeEdit {
  const { price } = values;
  if (price.length === 0 || price.length > MISSION_TRIBUTE_GOODS)
    throw new RangeError(`rules: a shop asks for 1 to ${MISSION_TRIBUTE_GOODS} goods`);
  if (new Set(price.map((each) => each.good)).size < price.length)
    throw new RangeError('rules: a shop asks for each good once');
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const tribute = writer.tribute(names.tribute);
    const text = writer.text(values.text);
    const reward = rewardLines(writer, values.buyer, values.reward);
    const [opening, paid] = writer.ruleIds(2) ?? [];
    if (tribute === null || text === null || reward === null || opening === undefined || paid === undefined)
      return [];
    const opened = openingLines(tribute, text, values);
    return [
      {
        id: opening,
        label: names.opening,
        active: true,
        conditions: [],
        actions: [...opened, { op: 'ActivateMission', rule: paid }],
      },
      {
        id: paid,
        label: names.paid,
        active: false,
        conditions: [{ op: 'PayTribute', tribute }],
        actions: values.repeat ? [...reward, ...opened] : reward,
        ...(values.repeat ? { repeat: true } : {}),
      },
    ];
  });
}

/** The lines that open the tribute and ask each good of its price. */
function openingLines(tribute: TributeId, text: TextId, values: Shop): ResultLine[] {
  return [
    { op: 'CreateTribute', tribute, player: values.buyer, otherPlayer: values.seller, text },
    ...values.price.map(({ good, amount }): ResultLine => ({ op: 'AddTributeGoods', tribute, good, amount })),
  ];
}
