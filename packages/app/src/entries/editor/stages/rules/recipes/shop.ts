import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
import { blankResult, type PriceGood, shop, slotPick } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { noteLine } from '../listing.js';
import {
  type AmountRow,
  amountRows,
  choiceField,
  computerSeat,
  humanSeat,
  type RecipeContext,
  seated,
  seatField,
  textField,
} from './fields.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import type { RecipeView } from './view.js';

/** Editor design value: a good the price asks for starts at fifty. */
const DEFAULT_PRICE = 50;
/** A good the price asks none of asks nothing (RULES.md section 3 "Amount 0"). */
const LEAST_PRICE = 1;
const ONCE = 'once';
const ALWAYS = 'always';

interface Draft {
  buyer: Seat | null;
  seller: Seat | null;
  text: string;
  price: AmountRow[] | null;
  reward: RewardDraft;
  repeat: boolean;
}

/** „Sklep: trybut za nagrodę” (RULES.md section 5, recipe 5): who pays whom, the tribute's text and
 *  price, the reward and whether the shop opens again. */
export function createShopForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.shop;
  const most = slotPick({ list: 'actions', line: blankResult('AddTributeGoods') }, 'amount');
  const bounds = { min: LEAST_PRICE, max: most.kind === 'number' ? most.max : LEAST_PRICE };
  const blank = (): Draft => ({
    buyer: null,
    seller: null,
    text: '',
    price: null,
    reward: blankReward(),
    repeat: false,
  });
  let draft = blank();
  const buyer = (): Seat | null => {
    const seat = draft.buyer ?? humanSeat(ctx.model);
    return seated(ctx.model, seat) ? seat : null;
  };
  const seller = (): Seat | null => {
    const seat = draft.seller ?? computerSeat(ctx.model, buyer());
    return seated(ctx.model, seat) ? seat : null;
  };
  /** The price: the first good a payer can pay a tribute with, until the author sets it. */
  const price = (): AmountRow[] => {
    if (draft.price === null) {
      const first = ctx.choices.tributeGoods[0]?.slug;
      draft.price = first === undefined ? [] : [{ slug: first, amount: DEFAULT_PRICE }];
    }
    return draft.price;
  };
  const buyerField = seatField(ctx, 'recipe.shop.buyer', said.buyer, buyer, (seat) => {
    draft.buyer = seat;
  });
  const sellerField = seatField(ctx, 'recipe.shop.seller', said.seller, seller, (seat) => {
    draft.seller = seat;
  });
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const text = textField(
    ctx,
    'recipe.shop.text',
    formatMessage(said.text, { language: ctx.languageTag }),
    () => draft.text,
    (typed) => {
      draft.text = typed;
    },
  );
  const goods = amountRows(ctx, {
    key: 'recipe.shop.price',
    caption: formatMessage(said.price, { count: MISSION_TRIBUTE_GOODS }),
    add: said.addGood,
    remove: said.removeGood,
    amount: said.amount,
    choices: () => ctx.choices.tributeGoods,
    rows: price,
    bounds,
    fresh: DEFAULT_PRICE,
    most: MISSION_TRIBUTE_GOODS,
  });
  const reward = rewardFields(ctx, own.names.shop, () => draft.reward);
  const repeat = choiceField(
    ctx,
    'recipe.shop.repeat',
    said.repeat,
    () => [
      { id: ONCE, label: said.once },
      { id: ALWAYS, label: said.always },
    ],
    () => (draft.repeat ? ALWAYS : ONCE),
    (id) => {
      draft.repeat = id === ALWAYS;
    },
  );
  const seats = element('div', 'editor-addon__grid');
  seats.append(buyerField.element, sellerField.element);
  const rewardTitle = element('h4', 'on-section');
  write(rewardTitle, own.reward.title);
  const root = element('div', 'editor-recipe__fields');
  root.append(
    seats,
    noteLine(said.sellerHint),
    sameSeat,
    text.element,
    goods.element,
    rewardTitle,
    reward.element,
    repeat.element,
  );
  const apart = (): boolean => buyer() === null || buyer() !== seller();

  return {
    players: true,
    element: root,
    show() {
      for (const control of [buyerField, sellerField, text, goods, reward, repeat]) control.show();
      setHidden(sameSeat, apart());
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const missing: string[] = [];
      if (buyer() === null) missing.push(said.parts.buyer);
      if (seller() === null || !apart()) missing.push(said.parts.seller);
      if (draft.text.trim() === '') missing.push(said.parts.text);
      if (price().length === 0) missing.push(said.parts.price);
      missing.push(...reward.missing());
      return missing;
    },
    write() {
      const payer = buyer();
      const shopSeat = seller();
      const given = reward.reward(tribeOf(ctx, payer));
      if (payer === null || shopSeat === null || given === null)
        throw new Error('rules: the shop recipe misses a field');
      return shop(
        ctx.model,
        {
          buyer: payer,
          seller: shopSeat,
          text: draft.text,
          price: price().map(({ slug, amount }): PriceGood => ({ good: slug, amount })),
          reward: given,
          repeat: draft.repeat,
        },
        { folder: own.names.shop, opening: said.opening, paid: said.paid, tribute: said.tribute },
      );
    },
    places: () => reward.places(),
    reset() {
      draft = blank();
    },
  };
}
