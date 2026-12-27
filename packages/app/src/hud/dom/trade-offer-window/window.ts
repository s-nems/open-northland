import { TRADE_OFFER_MAX_AMOUNT, TRADE_OFFER_MAX_COUNT, TRADE_OFFER_MAX_OPEN } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH, STOCK_TAB_GLYPHS } from '@open-northland/ui/icons';
import { stockAmount } from '@open-northland/ui/parts/amount';
import { type Counter, createCounter } from '@open-northland/ui/parts/counter';
import {
  button,
  element,
  setAttribute,
  setClass,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { type GoodIconPainter, goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createStockBrowser, type StockBrowserRow } from '@open-northland/ui/parts/stock-browser';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import { centralWindowPlacer, createHudWindow } from '@open-northland/ui/window';
import type { BuildingPanelModel, StockRow } from '../../details-panel/model/index.js';
import { stockTabLabels } from '../../good-categories.js';
import type { SettlerPanelActions } from '../settler-panel/actions.js';
import { draftProblem, emptyDraft, type TradeOfferDraft } from './model.js';

const TRADE_OFFER_WINDOW_W = 720;
const OFFER_GOOD_PX = 34;
const AMOUNT_RANGE = { min: 1, max: TRADE_OFFER_MAX_AMOUNT } as const;
const COUNT_UNLIMITED = TRADE_OFFER_MAX_COUNT + 1;
const COUNT_RANGE = { min: 1, max: TRADE_OFFER_MAX_COUNT, unlimited: COUNT_UNLIMITED } as const;

export interface TradeOfferCentralWindows {
  isOpen(): boolean;
  close(): void;
}

export interface TradeOfferWindowDeps {
  readonly plane: HTMLElement;
  readonly icons: GoodIconPainter;
  readonly tooltip: TipChip;
  readonly actions: Pick<SettlerPanelActions, 'postTradeOffer'>;
  readonly model: () => BuildingPanelModel | null;
  readonly centralWindows?: TradeOfferCentralWindows;
  readonly onOpen?: () => void;
}

/** The offer window for one own finished storehouse: pick two different goods, their amounts and how
 *  often the exchange may happen (or unlimited), then post the offer. */
export interface TradeOfferWindow {
  isOpen(): boolean;
  open(house: number): void;
  dismiss(): void;
  close(): void;
  update(model: BuildingPanelModel | null): void;
  refresh(): void;
  claims(clientX: number, clientY: number): boolean;
  invalidate(): void;
  dispose(): void;
}

interface DraftCounter {
  readonly root: HTMLElement;
  readonly counter: Counter;
}

type OfferSide = 'give' | 'take';

interface OfferColumn {
  readonly root: HTMLElement;
  readonly title: HTMLElement;
  readonly browser: ReturnType<typeof createStockBrowser>;
}

interface OfferSideView {
  readonly root: HTMLElement;
  readonly frame: HTMLElement;
  readonly label: HTMLElement;
  readonly good: HTMLElement;
}

/** Whether the house may carry a new offer and the seat may still give the order. */
function mayPost(model: BuildingPanelModel): boolean {
  return model.tradeOfferPostable && model.ordersRefused === undefined;
}

function draftCounter(
  range: { readonly min: number; readonly max: number; readonly unlimited?: number },
  onChange: (next: number) => void,
): DraftCounter {
  const root = element('div', 'on-trade-offer-count');
  const counter = createCounter(range, onChange);
  root.append(counter.element);
  return { root, counter };
}

export function createTradeOfferWindow(deps: TradeOfferWindowDeps): TradeOfferWindow {
  const copy = messages().hud;
  const windowCopy = copy.tradeOfferWindow;
  const hudWindow = createHudWindow(deps.plane, {
    title: windowCopy.title,
    kicker: windowCopy.kicker,
    subtitle: windowCopy.subtitle,
    closeLabel: copy.shell.close,
    width: TRADE_OFFER_WINDOW_W,
  });
  hudWindow.element.classList.add('on-window--trade-offer');
  hudWindow.body.classList.add('on-window__body--column');
  const placeWindow = centralWindowPlacer(hudWindow, deps.plane, TRADE_OFFER_WINDOW_W);
  const tips = attachTipLayer(hudWindow.element, deps.tooltip);

  let houseId: number | null = null;
  let shown: BuildingPanelModel | null = null;
  let draft: TradeOfferDraft = emptyDraft();
  let finiteCount = 1;

  const pickGood = (side: OfferSide, goodType: number): void => {
    draft = side === 'give' ? { ...draft, giveGood: goodType } : { ...draft, takeGood: goodType };
    paint();
  };

  const makeColumn = (side: OfferSide, title: string): OfferColumn => {
    const root = element(
      'section',
      `on-trade-house on-trade-offer-column${side === 'take' ? ' on-trade-house--mirrored' : ''}`,
    );
    const head = element('div', 'on-trade-house__head');
    const badge = element('span', 'on-trade-offer-badge', side === 'give' ? GLYPH.arrow : GLYPH.arrowLeft);
    const beside = element('div', 'on-trade-house__beside');
    const heading = element('h3', 'on-trade-offer-column__title');
    const browser = createStockBrowser(deps.icons, (goodType) => pickGood(side, goodType), {
      tabs: {
        glyphs: STOCK_TAB_GLYPHS,
        groupLabel: copy.tradeWindow.tabs,
        labels: stockTabLabels,
      },
      actionSide: side === 'give' ? 'end' : 'start',
    });
    if (browser.tabs === null) throw new Error('trade offer: stock tabs');
    beside.append(heading, browser.tabs);
    head.append(badge, beside);
    const sheet = element('div', 'on-parchment on-trade-house__stock');
    sheet.append(browser.element);
    root.append(head, sheet);
    write(heading, title);
    return { root, title: heading, browser };
  };

  const giveColumn = makeColumn('give', windowCopy.give);
  const takeColumn = makeColumn('take', windowCopy.take);
  const columns = element('div', 'on-trade-houses on-trade-offer-houses');
  columns.append(giveColumn.root, takeColumn.root);

  const giveCounter = draftCounter(AMOUNT_RANGE, (next) => {
    draft = { ...draft, giveAmount: next };
    paint();
  });
  const takeCounter = draftCounter(AMOUNT_RANGE, (next) => {
    draft = { ...draft, takeAmount: next };
    paint();
  });
  const countCounter = draftCounter(COUNT_RANGE, (next) => {
    if (next < COUNT_UNLIMITED) finiteCount = next;
    draft = { ...draft, countValue: next };
    paint();
  });
  const makeSide = (side: OfferSide, counter: DraftCounter): OfferSideView => {
    const root = element('div', `on-trade-offer-side on-trade-offer-side--${side}`);
    const tile = element('span', 'on-trade-offer-good');
    tile.innerHTML = goodIconMarkup(OFFER_GOOD_PX);
    const frame = tile.querySelector('.on-good__frame');
    if (!(frame instanceof HTMLElement)) throw new Error('trade offer: good frame');
    const text = element('span', 'on-trade-offer-pick');
    const label = element('span', 'on-trade-offer-pick__kind');
    const good = element('span', 'on-trade-offer-pick__good');
    text.append(label, good);
    if (side === 'give') root.append(tile, text, counter.root);
    else root.append(counter.root, text, tile);
    return { root, frame, label, good };
  };
  const giveSide = makeSide('give', giveCounter);
  const takeSide = makeSide('take', takeCounter);
  const swap = element('span', 'on-trade-offer-swap', GLYPH.swap);
  const summary = element('div', 'on-trade-offer-summary');
  summary.append(giveSide.root, swap, takeSide.root);
  const countLabel = element('span', 'on-trade-offer-exchanges__label');
  const unlimited = button('on-trade-offer-unlimited', GLYPH.infinity);
  unlimited.addEventListener('click', () => {
    const next = draft.countValue >= COUNT_UNLIMITED ? finiteCount : COUNT_UNLIMITED;
    if (next === draft.countValue) return;
    draft = { ...draft, countValue: next };
    paint();
  });
  const exchanges = element('div', 'on-trade-offer-exchanges');
  exchanges.append(countLabel, countCounter.root, unlimited);
  const status = element('p', 'on-trade-offer-status');
  status.setAttribute('role', 'status');
  const footer = element('div', 'on-trade-offer-footer');
  const cancel = button('on-button');
  const submit = button('on-button on-button--accent');
  footer.append(cancel, submit);
  const ledger = element('div', 'on-trade-offer-ledger');
  ledger.append(exchanges, status, footer);
  const details = element('div', 'on-trade-offer-details');
  details.append(summary, ledger);
  hudWindow.body.append(columns, details);
  cancel.addEventListener('click', () => hudWindow.dismiss());
  submit.addEventListener('click', () => {
    if (shown === null || houseId === null || draftProblem(shown, draft, TRADE_OFFER_MAX_OPEN) !== null)
      return;
    const giveGood = draft.giveGood;
    const takeGood = draft.takeGood;
    if (giveGood === null || takeGood === null) return;
    deps.actions.postTradeOffer(houseId, {
      giveGood,
      giveAmount: draft.giveAmount,
      takeGood,
      takeAmount: draft.takeAmount,
      count: draft.countValue >= COUNT_UNLIMITED ? 0 : draft.countValue,
    });
    hudWindow.close();
    tips.hide();
  });

  const rowsFor = (side: OfferSide, rows: readonly StockRow[]): StockBrowserRow[] => {
    const title = side === 'give' ? windowCopy.give : windowCopy.take;
    return rows.map((row) => {
      const selected = side === 'give' ? draft.giveGood === row.goodType : draft.takeGood === row.goodType;
      const actionLabel = `${title}: ${row.label}`;
      return {
        goodType: row.goodType,
        ...(row.goodId !== undefined ? { goodId: row.goodId } : {}),
        label: row.label,
        category: row.category,
        marked: selected,
        amount: row.amount,
        capacity: row.capacity ?? 0,
        tooltip: formatMessage(windowCopy.inStock, { count: stockAmount(row.amount) }),
        action: {
          glyph: selected ? GLYPH.check : side === 'give' ? GLYPH.arrow : GLYPH.arrowLeft,
          label: actionLabel,
          tooltip: actionLabel,
          pressed: selected,
          enabled: true,
        },
      };
    });
  };

  function selectedRow(rows: readonly StockRow[], good: number | null): StockRow | undefined {
    return good === null ? undefined : rows.find((row) => row.goodType === good);
  }

  function paintGood(frame: HTMLElement, row: StockRow | undefined): void {
    if (row?.goodId !== undefined) deps.icons(frame, row.goodId, OFFER_GOOD_PX);
    else frame.style.cssText = '';
  }

  function paint(): void {
    if (shown === null || houseId === null) return;
    const title = formatMessage(windowCopy.title, { house: shown.title });
    hudWindow.element.setAttribute('aria-label', title);
    const titleNode = hudWindow.element.querySelector('.on-window__title');
    if (titleNode !== null) titleNode.textContent = title;
    write(giveColumn.title, windowCopy.give);
    write(takeColumn.title, windowCopy.take);
    const empty = copy.tradeWindow.stockEmpty;
    giveColumn.browser.update({
      label: windowCopy.give,
      rows: rowsFor('give', shown.stock),
      empty,
    });
    takeColumn.browser.update({
      label: windowCopy.take,
      rows: rowsFor('take', shown.stock),
      empty,
    });
    const giveRow = selectedRow(shown.stock, draft.giveGood);
    const takeRow = selectedRow(shown.stock, draft.takeGood);
    write(giveSide.label, windowCopy.give);
    write(takeSide.label, windowCopy.take);
    write(giveSide.good, giveRow?.label ?? '—');
    write(takeSide.good, takeRow?.label ?? '—');
    paintGood(giveSide.frame, giveRow);
    paintGood(takeSide.frame, takeRow);
    write(countLabel, windowCopy.count);
    const counterCopy = copy.tradeWindow;
    giveCounter.counter.update({
      value: draft.giveAmount,
      lessLabel: windowCopy.amountLess,
      moreLabel: windowCopy.amountMore,
      lessTooltip: windowCopy.amountLessTooltip,
      moreTooltip: windowCopy.amountMoreTooltip,
    });
    takeCounter.counter.update({
      value: draft.takeAmount,
      lessLabel: windowCopy.amountLess,
      moreLabel: windowCopy.amountMore,
      lessTooltip: windowCopy.amountLessTooltip,
      moreTooltip: windowCopy.amountMoreTooltip,
    });
    countCounter.counter.update({
      value: draft.countValue,
      lessLabel: windowCopy.amountLess,
      moreLabel: windowCopy.amountMore,
      lessTooltip: windowCopy.countLessTooltip,
      moreTooltip: counterCopy.upToMoreTooltip,
    });
    const unlimitedOn = draft.countValue >= COUNT_UNLIMITED;
    setClass(unlimited, 'on-trade-offer-unlimited--on', unlimitedOn);
    setAttribute(unlimited, 'aria-pressed', String(unlimitedOn));
    setAttribute(unlimited, 'aria-label', copy.tradeOfferUnlimited);
    setTip(unlimited, windowCopy.countHint);
    const problem = draftProblem(shown, draft, TRADE_OFFER_MAX_OPEN);
    setHidden(status, problem === null);
    write(status, problem === null ? '' : problemText(problem));
    submit.disabled = problem !== null;
    write(submit, windowCopy.submit);
    write(cancel, windowCopy.cancel);
    setClass(submit, 'on-button--accent', true);
  }

  function problemText(problem: ReturnType<typeof draftProblem>): string {
    switch (problem) {
      case 'needsGoods':
        return windowCopy.needsGoods;
      case 'sameGood':
        return windowCopy.sameGood;
      case 'needsStock':
        return windowCopy.needsStock;
      case 'limitReached':
        return formatMessage(windowCopy.limitReached, { max: TRADE_OFFER_MAX_OPEN });
      case null:
        return '';
    }
  }

  const close = (): void => {
    tips.hide();
    hudWindow.close();
  };
  hudWindow.onDismiss(() => tips.hide());

  return {
    isOpen: () => hudWindow.isOpen(),
    open(house): void {
      const model = deps.model();
      if (model === null || model.entityId !== house || !mayPost(model)) return;
      deps.onOpen?.();
      deps.centralWindows?.close();
      houseId = house;
      shown = model;
      draft = emptyDraft();
      finiteCount = 1;
      giveColumn.browser.reset();
      takeColumn.browser.reset();
      hudWindow.open();
      placeWindow();
      paint();
    },
    dismiss: () => hudWindow.dismiss(),
    close,
    update(model): void {
      if (!hudWindow.isOpen()) return;
      if (model === null || model.entityId !== houseId || !mayPost(model)) {
        close();
        return;
      }
      shown = model;
      paint();
    },
    refresh(): void {
      if (!hudWindow.isOpen()) return;
      if (deps.centralWindows?.isOpen() === true) {
        close();
        return;
      }
      if (placeWindow()) paint();
      tips.refresh();
    },
    claims(clientX, clientY): boolean {
      if (!hudWindow.isOpen()) return false;
      const hit = document.elementFromPoint(clientX, clientY);
      return hit !== null && hudWindow.element.contains(hit);
    },
    invalidate(): void {
      if (hudWindow.isOpen()) placeWindow();
    },
    dispose(): void {
      tips.dispose();
      hudWindow.dispose();
    },
  };
}
