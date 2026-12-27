import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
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

/** Design px of a good on an agreement chip (foundation.css `.on-offer`). */
const OFFER_ICON_PX = 18;

/** Trade offers: the offers this house lists a visiting trader, with the remaining count of a player
 *  offer. Each posted offer carries a withdraw button. */
export interface OffersSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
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
  const chips = element('div', 'on-offers');
  const root = element('div', '');
  root.append(title.element, chips);
  let shape = '';
  return {
    element: root,
    update(model): void {
      const visible = model.offers.length > 0;
      setHidden(root, !visible);
      if (!visible) return;
      const copy = messages().hud;
      title.update(copy.buildingPanel.offers);
      const refused = model.ordersRefused;
      const next = `${refused ?? ''}|${model.offers.map(offerKey).join('|')}`;
      if (next === shape) return;
      shape = next;
      chips.replaceChildren(
        ...model.offers.map((offer) => {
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
            withdraw.addEventListener('click', () => {
              if (isDisabled(withdraw)) return;
              deps.actions.withdrawTradeOffer(model.entityId, offer.id);
            });
            row.append(withdraw);
          }
          return row;
        }),
      );
    },
  };
}
