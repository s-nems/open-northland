import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  onPress,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createSection } from '@open-northland/ui/parts/section';
import type { BuildingOfferModel, BuildingPanelModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';
import { createTitleFold } from './title-fold.js';

/** Design px of a good on an agreement chip (foundation.css `.on-offer`). */
const OFFER_ICON_PX = 18;

/** Trade offers of another player's house: what it lists a visiting trader, with the remaining count of a
 *  player offer. */
export interface OffersSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
}

/**
 * The offers posted at an own storehouse, kept folded: the chip on the Storage title, dotted while an
 * offer is open and refused while the store is shared, unfolds them with a withdraw button each and the
 * button that posts another.
 */
export interface OffersFold {
  /** The chip, for the Storage title's right end. */
  readonly control: HTMLElement;
  /** The folded list, for under the title. */
  readonly list: HTMLElement;
  /** `fresh` is another house: the list folds again. */
  update(model: BuildingPanelModel, fresh: boolean): void;
}

/** The offers the viewer posted at the house. */
export function ownOffers(model: BuildingPanelModel): readonly BuildingOfferModel[] {
  return model.offers.filter((offer) => offer.canWithdraw);
}

function offerKey(offer: BuildingOfferModel): string {
  return `${offer.source}:${offer.id}:${offer.give.amount}.${offer.give.goodType}>${offer.take.amount}.${offer.take.goodType}:${offer.remaining ?? '*'}:${offer.canWithdraw}`;
}

function remainText(offer: BuildingOfferModel): string {
  const hud = messages().hud;
  if (offer.source !== 'player') return '';
  return offer.remaining === null
    ? hud.tradeOfferUnlimited
    : formatMessage(hud.tradeOfferRemaining, { count: offer.remaining });
}

export function createOffersSection(deps: BuildingPanelDeps): OffersSection {
  const title = createSection();
  const rows = createOfferRows(deps);
  const root = element('div', '');
  root.append(title.element, rows.element);
  return {
    element: root,
    update(model): void {
      const visible = model.foreign && model.offers.length > 0;
      setHidden(root, !visible);
      if (!visible) return;
      title.update(messages().hud.buildingPanel.offers);
      rows.update(model.entityId, model.offers);
    },
  };
}

export function createOffersFold(
  deps: BuildingPanelDeps,
  /** The list unfolded, folded or changed its length, so the panel's height changed. */
  onFold: () => void,
): OffersFold {
  const list = element('div', 'on-offer-fold');
  const rows = createOfferRows(deps);
  const add = button('on-button on-offer-add');
  let shown: BuildingPanelModel | null = null;
  let listed = 0;
  onPress(add, () => {
    if (!isDisabled(add) && shown?.tradeOfferPostable === true) deps.windows.tradeOffer?.(shown.entityId);
  });
  list.append(rows.element, add);
  const fold = createTitleFold(list, onFold);
  return {
    control: fold.control,
    list,
    update(model, fresh): void {
      shown = model;
      const copy = messages().hud.buildingPanel;
      const offers = ownOffers(model);
      const present = (model.tradeOfferPostable || model.sharedOut) && deps.windows.tradeOffer !== undefined;
      fold.update(
        present
          ? {
              glyph: GLYPH.scales,
              label: copy.offers,
              tooltip: model.sharedOut ? `${copy.offers}\n${copy.offersRefused}` : copy.offers,
              marked: offers.length > 0,
              refused: model.sharedOut,
            }
          : null,
        fresh,
      );
      if (!present) return;
      write(add, copy.offerNew);
      setDisabled(add, model.ordersRefused !== undefined);
      setTip(add, model.ordersRefused ?? '');
      setHidden(rows.element, offers.length === 0);
      rows.update(model.entityId, offers, model.ordersRefused);
      if (listed === offers.length) return;
      listed = offers.length;
      onFold();
    },
  };
}

/** One row an offer: its goods, what is left of it, and the withdraw button of an own one. */
function createOfferRows(deps: BuildingPanelDeps): {
  readonly element: HTMLElement;
  /** `refused` is why the seat may give no order, which fades the withdraw buttons. */
  update(house: number, offers: readonly BuildingOfferModel[], refused?: string): void;
} {
  const root = element('div', 'on-offers');
  let shape = '';
  return {
    element: root,
    update(house, offers, refused): void {
      const next = `${house}|${refused ?? ''}|${offers.map(offerKey).join('|')}`;
      if (next === shape) return;
      shape = next;
      const copy = messages().hud;
      root.replaceChildren(
        ...offers.map((offer) => {
          const row = element('div', 'on-offer-row');
          const chip = element(
            'span',
            'on-offer',
            `${offer.give.amount}${goodIconMarkup(OFFER_ICON_PX)}${GLYPH.arrow}${offer.take.amount}${goodIconMarkup(OFFER_ICON_PX)}`,
          );
          const [giveFrame, takeFrame] = chip.querySelectorAll('.on-good__frame');
          if (giveFrame instanceof HTMLElement && offer.give.goodId !== undefined)
            deps.icons(giveFrame, offer.give.goodId, OFFER_ICON_PX);
          if (takeFrame instanceof HTMLElement && offer.take.goodId !== undefined)
            deps.icons(takeFrame, offer.take.goodId, OFFER_ICON_PX);
          const words = formatMessage(copy.settlerPanel.agreementTooltip, {
            giveAmount: offer.give.amount,
            give: offer.give.label,
            takeAmount: offer.take.amount,
            take: offer.take.label,
          });
          setTip(chip, words);
          setAttribute(chip, 'aria-label', words);
          row.append(chip);
          if (offer.source === 'player') {
            const rest = element('span', 'on-offer__rest');
            write(rest, remainText(offer));
            row.append(rest);
          }
          if (offer.canWithdraw) {
            const withdraw = button('on-button on-offer-withdraw');
            write(withdraw, copy.buildingPanel.offerWithdraw);
            setAttribute(
              withdraw,
              'aria-label',
              formatMessage(copy.buildingPanel.offerWithdrawLabel, { offer: words }),
            );
            setDisabled(withdraw, refused !== undefined);
            setTip(withdraw, refused ?? '');
            onPress(withdraw, () => {
              if (isDisabled(withdraw)) return;
              deps.actions.withdrawTradeOffer(house, offer.id);
            });
            row.append(withdraw);
          }
          return row;
        }),
      );
    },
  };
}
