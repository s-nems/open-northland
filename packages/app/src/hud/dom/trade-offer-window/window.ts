import { TRADE_OFFER_MAX_AMOUNT, TRADE_OFFER_MAX_COUNT, TRADE_OFFER_MAX_OPEN } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH, STOCK_TAB_GLYPHS } from '@open-northland/ui/icons';
import { stockAmount } from '@open-northland/ui/parts/amount';
import { type Counter, createCounter } from '@open-northland/ui/parts/counter';
import { button, element, setClass, setHidden, write } from '@open-northland/ui/parts/dom';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import { createStockBrowser, type StockBrowserRow } from '@open-northland/ui/parts/stock-browser';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import { centralWindowPlacer, createHudWindow } from '@open-northland/ui/window';
import type { BuildingPanelModel, StockRow } from '../../details-panel/model/index.js';
import { stockTabLabels } from '../../good-categories.js';
import type { SettlerPanelActions } from '../settler-panel/actions.js';
import { draftProblem, emptyDraft, type TradeOfferDraft } from './model.js';

const TRADE_OFFER_WINDOW_W = 720;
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

interface CounterRow {
  readonly root: HTMLElement;
  readonly label: HTMLElement;
  readonly hint: HTMLElement;
  readonly counter: Counter;
}

type OfferSide = 'give' | 'take';

interface OfferColumn {
  readonly root: HTMLElement;
  readonly title: HTMLElement;
  readonly browser: ReturnType<typeof createStockBrowser>;
}

function counterRow(
  range: { readonly min: number; readonly max: number; readonly unlimited?: number },
  onChange: (next: number) => void,
): CounterRow {
  const root = element('div', 'on-ledger on-ledger--ctl on-trade-offer-count');
  const label = element('span', 'on-trade-offer-count__label');
  const hint = element('span', 'on-trade-offer-count__hint');
  const counter = createCounter(range, onChange);
  root.append(label, hint, counter.element);
  return { root, label, hint, counter };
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

  const giveCounter = counterRow(AMOUNT_RANGE, (next) => {
    draft = { ...draft, giveAmount: next };
    paint();
  });
  const takeCounter = counterRow(AMOUNT_RANGE, (next) => {
    draft = { ...draft, takeAmount: next };
    paint();
  });
  const countCounter = counterRow(COUNT_RANGE, (next) => {
    draft = { ...draft, countValue: next };
    paint();
  });
  const detailsTitle = element('div', 'on-section on-trade-transfers__title', '<span></span>');
  const detailsTitleText = detailsTitle.firstElementChild;
  if (!(detailsTitleText instanceof HTMLElement)) throw new Error('trade offer: details title');
  write(detailsTitleText, windowCopy.kicker);
  const status = element('p', 'on-trade-offer-status');
  status.setAttribute('role', 'status');
  const footer = element('div', 'on-trade-offer-footer');
  const cancel = button('on-button');
  const submit = button('on-button on-button--accent');
  footer.append(cancel, submit);
  const details = element('div', 'on-trade-transfers on-trade-offer-details');
  details.append(detailsTitle, giveCounter.root, takeCounter.root, countCounter.root, status, footer);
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

  function selectedLabel(rows: readonly StockRow[], good: number | null): string {
    return rows.find((row) => row.goodType === good)?.label ?? '';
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
    write(giveCounter.label, windowCopy.giveAmount);
    write(takeCounter.label, windowCopy.takeAmount);
    write(countCounter.label, windowCopy.count);
    write(giveCounter.hint, selectedLabel(shown.stock, draft.giveGood));
    write(takeCounter.hint, selectedLabel(shown.stock, draft.takeGood));
    write(countCounter.hint, windowCopy.countHint);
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
      if (model === null || model.entityId !== house || !model.tradeOfferPostable) return;
      deps.onOpen?.();
      deps.centralWindows?.close();
      houseId = house;
      shown = model;
      draft = emptyDraft();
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
      if (model === null || model.entityId !== houseId || !model.tradeOfferPostable) {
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
