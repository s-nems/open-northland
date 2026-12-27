import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { type Counter, createCounter } from '@open-northland/ui/parts/counter';
import { element, setClass, setTip, write } from '@open-northland/ui/parts/dom';
import { type GoodIconPainter, goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createRoundButton, type RoundButton } from '@open-northland/ui/parts/round-button';
import { createSegmented, type Segmented } from '@open-northland/ui/parts/segmented';
import {
  TRADE_LIMIT_MAX,
  type TradeDirection,
  type TradePanelModel,
  type TradeTransferModel,
} from '../../details-panel/model/index.js';
import { counterRefusal } from '../refused-orders.js';
import { DIRECTIONS, KEEP_RANGE, type TransferLine, transferLine, UP_TO_RANGE } from './model.js';
import { TRANSFER_ICON_PX, type TradeFlow } from './route.js';

export interface TransfersDeps {
  readonly icons: GoodIconPainter;
  /** Turn the good to `flow`; none removes the transfer. */
  readonly setFlow: (goodType: number, flow: TradeFlow) => void;
  /** The counters' values: "up to" as shown (∞ above the top), "keep" in units. */
  readonly setLimits: (goodType: number, upTo: number, keep: number) => void;
}

interface LineView {
  readonly item: HTMLLIElement;
  readonly name: HTMLElement;
  readonly strip: Segmented<TradeDirection>;
  readonly upToLabel: HTMLElement;
  readonly keepLabel: HTMLElement;
  readonly upTo: Counter;
  readonly keep: Counter;
  readonly remove: RoundButton;
}

/**
 * Transfers: one line per transfer, the good, a three-way direction strip ("A → B", "⇄", "B → A"; the
 * lit option stays, ✕ removes), and for a one-way transfer the destination's "do N" ceiling and the
 * source's "keep N" reserve, which keep their place, hidden, on a balanced line so the columns
 * line up. Lines are rebuilt only when the set of goods changes; a tick rewrites their words.
 */
export interface TransfersList {
  readonly element: HTMLElement;
  update(trade: TradePanelModel): void;
}

export function createTransfersList(deps: TransfersDeps): TransfersList {
  const root = element('div', 'on-transfers');
  const list = element('ul', 'on-transfers__list');
  const empty = element('p', 'on-transfers__empty');
  root.append(list, empty);
  let shown = '';
  let views = new Map<number, LineView>();
  /** Each line's model as last painted, so a counter press reads the other counter's live value. */
  let lines = new Map<number, TransferLine>();

  const lineView = (transfer: TradeTransferModel): LineView => {
    const goodType = transfer.goodType;
    const item = element('li', 'on-transfer');
    const well = element('span', 'on-good-well', goodIconMarkup(TRANSFER_ICON_PX));
    const frame = well.querySelector('.on-good__frame');
    if (transfer.goodId !== undefined && frame instanceof HTMLElement) {
      deps.icons(frame, transfer.goodId, TRANSFER_ICON_PX);
    }
    const name = element('span', 'on-transfer__name');
    const strip = createSegmented(DIRECTIONS, transfer.label, (direction) =>
      deps.setFlow(goodType, direction),
    );
    strip.element.classList.add('on-transfer__direction');
    const counterRow = (counter: Counter, modifier: string): { row: HTMLElement; label: HTMLElement } => {
      const row = element('span', `on-trade-limit ${modifier}`);
      const label = element('span', 'on-trade-limit__label');
      row.append(label, counter.element);
      return { row, label };
    };
    // Each counter sends both limits: the other one as the line last showed it.
    const upTo = createCounter(UP_TO_RANGE, (next) => {
      const limits = lines.get(goodType)?.limits;
      if (limits != null) deps.setLimits(goodType, next, limits.keep);
    });
    const keep = createCounter(KEEP_RANGE, (next) => {
      const limits = lines.get(goodType)?.limits;
      if (limits != null) deps.setLimits(goodType, limits.upTo, next);
    });
    const upToRow = counterRow(upTo, 'on-trade-limit--up-to');
    const keepRow = counterRow(keep, 'on-trade-limit--keep');
    const remove = createRoundButton('ledger', () => deps.setFlow(goodType, 'none'));
    item.append(well, name, strip.element, upToRow.row, keepRow.row, remove.element);
    return {
      item,
      name,
      strip,
      upToLabel: upToRow.label,
      keepLabel: keepRow.label,
      upTo,
      keep,
      remove,
    };
  };

  const paintLine = (view: LineView, line: TransferLine, refused: string | undefined): void => {
    const copy = messages().hud.tradeWindow;
    write(view.name, line.label);
    setTip(view.name, line.label);
    view.strip.update(line.directions, line.chosen, formatMessage(copy.direction, { good: line.label }));
    view.remove.update({
      face: { glyph: GLYPH.close },
      label: formatMessage(copy.removeLabel, { good: line.label }),
      tooltip: refused ?? copy.remove,
      enabled: refused === undefined,
    });
    setClass(view.item, 'on-transfer--balanced', line.limits === null);
    write(view.upToLabel, copy.upTo);
    write(view.keepLabel, copy.keep);
    if (line.limits === null) return;
    setTip(view.upToLabel, line.limits.upToTooltip);
    setTip(view.keepLabel, line.limits.keepTooltip);
    view.upTo.update({
      value: line.limits.upTo,
      lessLabel: copy.upToLess,
      moreLabel: copy.upToMore,
      lessTooltip: copy.upToLessTooltip,
      moreTooltip: copy.upToMoreTooltip,
      ...counterRefusal(refused),
    });
    view.keep.update({
      value: line.limits.keep,
      lessLabel: copy.keepLess,
      moreLabel: copy.keepMore,
      lessTooltip: copy.keepLessTooltip,
      moreTooltip: formatMessage(copy.keepMoreTooltip, { max: TRADE_LIMIT_MAX }),
      ...counterRefusal(refused),
    });
  };

  return {
    element: root,
    update(trade): void {
      lines = new Map(trade.transfers.map((transfer) => [transfer.goodType, transferLine(trade, transfer)]));
      const key = trade.transfers.map((transfer) => transfer.goodType).join(',');
      if (key !== shown) {
        shown = key;
        views = new Map(trade.transfers.map((transfer) => [transfer.goodType, lineView(transfer)]));
        list.replaceChildren(...[...views.values()].map((view) => view.item));
      }
      write(empty, trade.transfers.length === 0 ? messages().hud.tradeWindow.transfersEmpty : '');
      setClass(root, 'on-transfers--empty', trade.transfers.length === 0);
      for (const [goodType, line] of lines) {
        const view = views.get(goodType);
        if (view !== undefined) paintLine(view, line, trade.ordersRefused);
      }
    },
  };
}
