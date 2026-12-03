import type { PeopleIndex, Seat, SubMapId } from '@open-northland/data';
import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import type { ActionLine, RuleId, TextId, TributeId } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { type Reward, rewardLines } from './rewards.js';
import { type Trigger, triggerLines } from './trigger.js';
import {
  type FolderChoice,
  type RecipeEdit,
  type RecipeRule,
  type RecipeText,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/** A good the price asks for, and how many of it. */
export interface PriceGood {
  readonly good: string;
  readonly amount: number;
}

/** A tribute offered for a reward: who pays and in whose row of the payer's diplomacy window it
 *  stands, its description, its price and the reward, and whether it opens again
 *  after each payment. */
export interface TributeOffer {
  readonly buyer: Seat;
  readonly seller: Seat;
  readonly text: RecipeText;
  readonly price: readonly PriceGood[];
  readonly reward: Reward;
  readonly repeat: boolean;
}

/** What „Trybut: zapłać i dostań” asks: the offer, and when the tribute appears. */
export interface TributeReward extends TributeOffer {
  readonly trigger: Trigger;
}

/** The names the recipe writes in the author's language: its folder's, the opening rule's, the paid
 *  rule's and the new tribute's. */
interface TributeNames {
  readonly folder: FolderChoice;
  readonly opening: string;
  readonly paid: string;
  readonly tribute: string;
}

/** Refuses a price the format cannot ask: none, more goods than a tribute holds, or a good twice. */
function checkPrice(price: readonly PriceGood[]): void {
  if (price.length === 0 || price.length > MISSION_TRIBUTE_GOODS)
    throw new RangeError(`rules: a tribute asks for 1 to ${MISSION_TRIBUTE_GOODS} goods`);
  if (new Set(price.map((each) => each.good)).size < price.length)
    throw new RangeError('rules: a tribute asks for each good once');
}

/**
 * The lines that open the tribute of `offer` with its whole price in one go, so it is never paid empty,
 * and switch on rule `paid`, which waits for the payment and gives the reward; an offer that opens again
 * asks the same price anew after the reward and switches `paid` on again. Null once the map ran out of room.
 */
export function tributeOffer(
  writer: RecipeWriter,
  offer: TributeOffer,
  paid: RuleId,
  names: { readonly paid: string; readonly tribute: string },
  people: PeopleIndex,
): { readonly opened: readonly ActionLine[]; readonly rule: RecipeRule } | null {
  checkPrice(offer.price);
  const tribute = writer.tribute(names.tribute);
  const text = writer.text(offer.text);
  const reward = rewardLines(writer, offer.buyer, offer.reward, people);
  if (tribute === null || text === null || reward === null) return null;
  const opened: ActionLine[] = [...openingLines(tribute, text, offer), { kind: 'switchOnRule', rule: paid }];
  return {
    opened,
    // An offer that opens again switches its own rule on as its last line, as the opening rule does:
    // „Powtarzaj” would hold the reward back by the editor's pause after each payment.
    rule: {
      id: paid,
      label: names.paid,
      active: false,
      conditions: [{ kind: 'tributePaid', tribute }],
      actions: offer.repeat ? [...reward, ...opened] : reward,
    },
  };
}

/** „Trybut: zapłać i dostań”: a rule on at start opens the tribute once the trigger holds, and a second
 *  rule rewards its payment (`tributeOffer`). */
export function tributeReward(
  map: MapContent,
  subMap: SubMapId | null,
  values: TributeReward,
  names: TributeNames,
  people: PeopleIndex,
): RecipeEdit {
  checkPrice(values.price);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const [opening, paid] = writer.ruleIds(2) ?? [];
    const offer = paid === undefined ? null : tributeOffer(writer, values, paid, names, people);
    if (conditions === null || offer === null || opening === undefined) return [];
    return [
      { id: opening, label: names.opening, active: true, conditions, actions: offer.opened },
      offer.rule,
    ];
  });
}

/** The lines that open the tribute and ask each good of its price. */
function openingLines(tribute: TributeId, text: TextId, offer: TributeOffer): ActionLine[] {
  return [
    { kind: 'openTribute', tribute, from: offer.buyer, to: offer.seller, text },
    ...offer.price.map(
      ({ good, amount }): ActionLine => ({ kind: 'addTributeGoods', tribute, good, amount }),
    ),
  ];
}
