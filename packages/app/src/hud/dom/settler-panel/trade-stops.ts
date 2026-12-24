import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  onPress,
  setAttribute,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { createRoundButton, type RoundButton } from '@open-northland/ui/parts/round-button';
import {
  TRADE_ROUTE_HOUSES,
  type TradePanelModel,
  type TraderSubject,
  type TradeStopModel,
} from '../../details-panel/model/index.js';
import { type CardLink, createCardLink } from '../hover-card.js';
import { stopBadge } from '../trade-window/route.js';
import type { SettlerPanelDeps } from './actions.js';
import { seatButton } from './work.js';

interface SlotRow {
  readonly item: HTMLLIElement;
  /** The house as a link, or the attach link on a free slot. */
  readonly link: HTMLButtonElement;
  /** The "osada" toggle of an own storehouse stop: load out of its whole settlement. */
  readonly settlement: HTMLButtonElement;
  readonly heading: HTMLElement;
  readonly detach: RoundButton;
  readonly card: CardLink;
}

/** What a slot row shows: a stop, or the attach link on a free slot. The pick fills the first free
 *  slot whichever free row armed it, so both read the same. */
type SlotState = { readonly kind: 'stop'; readonly stop: TradeStopModel } | { readonly kind: 'attach' };

export function slotState(trade: TradePanelModel, slot: number): SlotState {
  const stop = trade.stops.find((candidate) => candidate.slot === slot);
  return stop === undefined ? { kind: 'attach' } : { kind: 'stop', stop };
}

/** The settlement toggle's state on a stop: offered on an own storehouse, refused while the other stop
 *  stands for a settlement this one shares a house with. A flag held aside reads `mixed`: set, but the
 *  stop counts its storehouse alone, so it is drawn unlit. */
export function settlementToggle(stop: TradeStopModel): {
  readonly shown: boolean;
  readonly enabled: boolean;
  readonly pressed: 'true' | 'false' | 'mixed';
} {
  const pressed = stop.settlementSuspended ? 'mixed' : stop.settlement ? 'true' : 'false';
  return { shown: stop.settles, enabled: stop.settlement || !stop.sharesSettlement, pressed };
}

/** One row per route slot, both always present so the section never changes height with the route:
 *  the A/B badge, the house as a link (a foreign house in amber) with an own storehouse's "osada"
 *  toggle, the heading arrow and the detach. */
export interface TradeStops {
  readonly element: HTMLElement;
  update(trade: TradePanelModel): void;
}

export function createTradeStops(deps: SettlerPanelDeps, current: () => TraderSubject | null): TradeStops {
  const { actions } = deps;
  const id = (): number => current()?.entityId ?? -1;
  const liveSlot = (slot: number): SlotState | null => {
    const trade = current()?.trade;
    return trade == null ? null : slotState(trade, slot);
  };
  const list = element('ul', 'on-stops');

  const slotRow = (slot: number): SlotRow => {
    const item = element('li', 'on-stop');
    const badge = element('span', 'on-stop__badge', stopBadge(slot));
    const link = button('on-ledger__link on-stop__name');
    const settlement = button('on-stop__settlement');
    onPress(settlement, () => {
      const state = liveSlot(slot);
      if (state?.kind === 'stop' && !isDisabled(settlement)) {
        actions.setTradeSettlement(id(), state.stop.house, !state.stop.settlement);
      }
    });
    const house = element('span', 'on-stop__house');
    house.append(link, settlement);
    const heading = element('span', 'on-stop__heading', GLYPH.arrow);
    const detach = createRoundButton('ledger', () => {
      const state = liveSlot(slot);
      if (state?.kind === 'stop') actions.detachTradeHouse(id(), state.stop.house);
    });
    link.addEventListener('click', () => {
      const state = liveSlot(slot);
      if (state?.kind === 'stop') actions.show(state.stop.house);
      else if (state?.kind === 'attach' && !isDisabled(link)) actions.attachTradeHouse(id());
    });
    const card = createCardLink(deps.hoverCard, deps.buildingHover);
    const hover = (event: MouseEvent): void => {
      const state = liveSlot(slot);
      card.hover(state?.kind === 'stop' ? state.stop.house : null, event);
    };
    link.addEventListener('mouseenter', hover);
    link.addEventListener('mousemove', hover);
    link.addEventListener('mouseleave', () => card.hover(null, null));
    item.append(badge, house, heading, detach.element);
    return { item, link, settlement, heading, detach, card };
  };
  const rows = Array.from({ length: TRADE_ROUTE_HOUSES }, (_unused, slot) => slotRow(slot));
  list.replaceChildren(...rows.map((row) => row.item));

  return {
    element: list,
    update(trade): void {
      const copy = messages().hud;
      const panel = copy.settlerPanel;
      const refused = trade.ordersRefused;
      rows.forEach((row, slot) => {
        const state = slotState(trade, slot);
        row.card.update(state.kind === 'stop' ? state.stop.house : null);
        setClass(row.item, 'on-stop--empty', state.kind !== 'stop');
        setClass(row.item, 'on-stop--foreign', state.kind === 'stop' && state.stop.foreign);
        setClass(row.item, 'on-stop--heading', state.kind === 'stop' && state.stop.heading);
        setClass(row.link, 'on-ledger--missing', state.kind === 'attach');
        setDisabled(row.link, state.kind === 'attach' && refused !== undefined);
        setTip(row.heading, panel.tradeHeading);
        const toggle = state.kind === 'stop' ? settlementToggle(state.stop) : null;
        setHidden(row.settlement, toggle?.shown !== true);
        if (state.kind === 'stop' && toggle?.shown === true) {
          write(row.settlement, panel.tradeSettlement);
          setAttribute(row.settlement, 'aria-pressed', toggle.pressed);
          setClass(row.settlement, 'on-stop__settlement--held', toggle.pressed === 'mixed');
          setDisabled(row.settlement, !toggle.enabled || refused !== undefined);
          setTip(
            row.settlement,
            refused !== undefined
              ? refused
              : !toggle.enabled
                ? panel.tradeSettlementShared
                : state.stop.settlementSuspended
                  ? panel.tradeSettlementSuspended
                  : state.stop.settlement
                    ? panel.tradeSettlementOn
                    : panel.tradeSettlementOff,
          );
        }
        switch (state.kind) {
          case 'stop':
            write(row.link, state.stop.label);
            // The hover card is the house's reference; a tooltip would only cover it.
            setTip(row.link, '');
            row.detach.update(
              seatButton(refused ?? true, GLYPH.close, copy.tradeDetachHouse, copy.tradeDetachHouse),
            );
            return;
          case 'attach':
            write(row.link, panel.tradeAddStop);
            setTip(row.link, refused ?? copy.tradeAttachHouseHint);
            row.detach.update(null);
            return;
        }
      });
    },
  };
}
