import type { Seat } from '@open-northland/data';
import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import {
  blankResult,
  type PriceGood,
  slotPick,
  type TributeOffer,
  tributeReward,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { type AmountRow, amountRows } from './fields/amounts.js';
import { choiceField, type FormControl, type RecipeContext, textField } from './fields/form.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { formHeading } from './outcome.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** Editor design value: a good the price asks for starts at fifty. */
const DEFAULT_PRICE = 50;
const ONCE = 'once';
const ALWAYS = 'always';

/** What the author set for a tribute offered for a reward, kept for the session. */
export interface OfferDraft {
  text: string;
  price: AmountRow[];
  reward: RewardDraft;
  repeat: boolean;
}

export const blankOffer = (): OfferDraft => ({ text: '', price: [], reward: blankReward(), repeat: false });

/** The offer fields of a form, and the offer they make of the draft. */
export interface OfferFields extends FormControl {
  missing(): readonly string[];
  /** The offer the draft holds, its payer and payee aside; null while a part is missing. */
  offer(): Omit<TributeOffer, 'buyer' | 'seller'> | null;
  places(): readonly PlaceMark[];
}

/**
 * A tribute offered for a reward: its description in the payer's diplomacy window, its price, the
 * reward and whether it opens again after each payment, for `buyer` paying `seller`.
 */
export function offerFields(
  ctx: RecipeContext,
  options: {
    readonly recipe: string;
    readonly draft: () => OfferDraft;
    readonly buyer: () => Seat | null;
    readonly seller: () => Seat | null;
  },
): OfferFields {
  const own = ctx.words.rules.recipes;
  const said = own.tribute;
  const { draft } = options;
  const most = slotPick({ list: 'actions', line: blankResult('addTributeGoods') }, 'amount');
  if (most.kind !== 'number') throw new Error('rules: a tribute good asks for a number');
  // A good asked none of lets the player pay without it; one good stays required.
  const bounds = { min: most.min, max: most.max };
  const text = textField(
    ctx,
    'recipe.tribute.text',
    formatMessage(said.text, { language: ctx.languageTag }),
    () => draft().text,
    (typed) => {
      draft().text = typed;
    },
  );
  const goods = amountRows(ctx, {
    key: 'recipe.tribute.price',
    caption: formatMessage(said.price, { count: MISSION_TRIBUTE_GOODS }),
    add: said.addGood,
    remove: said.removeGood,
    amount: said.amount,
    choices: () => ctx.choices.tributeGoods,
    rows: () => draft().price,
    bounds,
    fresh: DEFAULT_PRICE,
    most: MISSION_TRIBUTE_GOODS,
  });
  const reward = rewardFields(ctx, {
    recipe: options.recipe,
    draft: () => draft().reward,
    player: options.buyer,
    other: options.seller,
  });
  const repeat = choiceField(
    ctx,
    'recipe.tribute.repeat',
    said.repeat,
    () => [
      { id: ONCE, label: said.once },
      { id: ALWAYS, label: said.always },
    ],
    () => (draft().repeat ? ALWAYS : ONCE),
    (id) => {
      draft().repeat = id === ALWAYS;
    },
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(text.element, goods.element, formHeading(own.reward.title), reward.element, repeat.element);
  return {
    element: root,
    show() {
      for (const control of [text, goods, reward, repeat]) control.show();
    },
    missing: () => [
      ...(draft().text.trim() === '' ? [said.parts.text] : []),
      ...(draft().price.length === 0 ? [said.parts.price] : []),
      ...reward.missing(),
    ],
    offer() {
      const given = reward.reward(tribeOf(ctx, options.buyer()));
      if (given === null) return null;
      const { text: typed, price, repeat: again } = draft();
      return {
        text: typed,
        price: price.map(({ slug, amount }): PriceGood => ({ good: slug, amount })),
        reward: given,
        repeat: again,
      };
    },
    places: () => reward.places(),
  };
}

interface Draft extends OfferDraft {
  buyer: Seat | null;
  seller: Seat | null;
  trigger: TriggerDraft;
}

/** „Trybut: zapłać i dostań”: who pays whom, when the tribute appears, its text and price, the reward
 *  and whether it opens again. */
export function createTributeForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.tribute;
  const blank = (): Draft => ({ ...blankOffer(), buyer: null, seller: null, trigger: blankTrigger('met') });
  let draft = blank();
  const buyer = (): Seat | null => {
    const seat = draft.buyer ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const seller = (): Seat | null => {
    const seat = draft.seller ?? computerSeat(ctx.scope, buyer());
    return seated(ctx.scope, seat) ? seat : null;
  };
  const buyerField = seatField(ctx, 'recipe.tribute.buyer', said.buyer, buyer, (seat) => {
    draft.buyer = seat;
  });
  const sellerField = seatField(ctx, 'recipe.tribute.seller', said.seller, seller, (seat) => {
    draft.seller = seat;
  });
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const trigger = triggerFields(ctx, {
    key: 'recipe.tribute.trigger',
    recipe: own.names.tribute,
    draft: () => draft.trigger,
    seats: { player: buyer, other: seller },
    label: said.when,
  });
  const offer = offerFields(ctx, { recipe: own.names.tribute, draft: () => draft, buyer, seller });
  const seats = element('div', 'editor-form__grid');
  seats.append(buyerField.element, sellerField.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(seats, noteLine(said.sellerHint), sameSeat, trigger.element, offer.element);
  const apart = (): boolean => buyer() === null || buyer() !== seller();

  return {
    players: true,
    element: root,
    show() {
      for (const control of [buyerField, sellerField, trigger, offer]) control.show();
      setHidden(sameSeat, apart());
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const missing: string[] = [];
      if (buyer() === null) missing.push(said.parts.buyer);
      if (seller() === null || !apart()) missing.push(said.parts.seller);
      missing.push(...trigger.missing(), ...offer.missing());
      return missing;
    },
    write() {
      const payer = buyer();
      const payee = seller();
      const offered = offer.offer();
      const when = trigger.trigger();
      if (payer === null || payee === null || offered === null || when === null)
        throw new Error('rules: the tribute recipe misses a field');
      return tributeReward(
        ctx.model,
        ctx.scope.subMap,
        { ...offered, buyer: payer, seller: payee, trigger: when },
        { folder: own.names.tribute, opening: said.opening, paid: said.paid, tribute: said.tributeName },
        ctx.reading.names.people,
      );
    },
    places: () => [...trigger.places(), ...offer.places()],
    reset() {
      draft = blank();
    },
  };
}
