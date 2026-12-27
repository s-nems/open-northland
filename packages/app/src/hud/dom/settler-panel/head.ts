import { formatMessage, messages } from '@open-northland/i18n';
import { SETTLER_NAME_MAX_CHARS } from '@open-northland/world/game/character-names/pet-names';
import type { SettlerPanelModel } from '../../details-panel/model/index.js';
import type { SelectionHeadModel } from '../selection-panel.js';
import type { TradePeers } from './peers.js';

/** The player-facing labels of the hotkeys the head's medallions name in their tooltips. */
export interface SettlerHeadKeys {
  readonly orders: string;
  readonly profession: string;
}

/**
 * The settler's head: the trade as the kicker with its browse over the seat's people of that trade
 * (only for the seat's own, and only when there is someone else of it), the name with the rename pen (not a hero's, not another seat's person),
 * the owner line, and the orders medallion with the ring's hotkey in its tooltip (another seat's person
 * takes no orders). `retrade` shows the change-profession medallion beside it, with the picker's hotkey.
 */
export function settlerHead(
  model: SettlerPanelModel,
  peers: TradePeers,
  keys: SettlerHeadKeys,
  retrade: boolean,
): SelectionHeadModel {
  const copy = messages().hud.settlerPanel;
  const trade = model.profession;
  return {
    kicker: trade,
    browse:
      model.foreign || peers.index < 0 || peers.ids.length < 2
        ? null
        : {
            index: peers.index + 1,
            count: peers.ids.length,
            prevTooltip: formatMessage(copy.prevTooltip, { trade }),
            nextTooltip: formatMessage(copy.nextTooltip, { trade }),
            kickerTooltip: formatMessage(copy.selectTrade, { trade }),
          },
    title: model.name,
    rename:
      model.rename === null
        ? null
        : { tooltip: copy.rename, maxLength: SETTLER_NAME_MAX_CHARS, current: model.rename.given },
    meta: model.meta,
    orders: model.foreign
      ? null
      : { tooltip: formatMessage(copy.ordersTooltip, { key: keys.orders }), refused: model.ordersRefused },
    profession: retrade
      ? {
          tooltip: formatMessage(copy.professionTooltip, { key: keys.profession }),
          refused: model.ordersRefused,
        }
      : null,
    labels: { close: copy.close, prev: copy.prev, next: copy.next },
  };
}
