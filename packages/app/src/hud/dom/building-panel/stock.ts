import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH, STOCK_TAB_GLYPHS } from '@open-northland/ui/icons';
import { stockAmount } from '@open-northland/ui/parts/amount';
import { createCategoryTabs } from '@open-northland/ui/parts/category-tabs';
import { element, removeAttribute, setAttribute, setClass, setHidden } from '@open-northland/ui/parts/dom';
import { meterFill } from '@open-northland/ui/parts/meter-row';
import { createRoundButton } from '@open-northland/ui/parts/round-button';
import { createSection } from '@open-northland/ui/parts/section';
import {
  keptRanking,
  OVERVIEW_TAB,
  stockStripGlyphs,
  stockTabRows,
} from '@open-northland/ui/parts/stock-browser';
import type { BuildingPanelModel, StockRow } from '../../details-panel/model/index.js';
import { stockTabLabels } from '../../good-categories.js';
import type { BuildingPanelDeps } from './actions.js';
import { createGoodLine, type GoodLine, syncLines, withEffect } from './good-line.js';
import { createMinimumRow } from './minimum.js';
import type { PickedGood } from './picked-good-row.js';
import { createPriorityRow } from './priority.js';
import { createSharingFold } from './sharing.js';

/** Design px of one stock line (foundation.css `.on-cargo-row`), and the lines a list squeezed to fit
 *  the plane still shows. */
const STOCK_LINE_PX = 25;
const STOCK_LINES_LEAST = 3;

/** Storage: every good the house stores, what it holds against its shelf with the shelf's fill on the
 *  rule, empty shelves faded, an input the workers wait for in amber and a product's full shelf in red.
 *  A store opens on its largest stocks and lists the rest by category under icon tabs; a workshop's
 *  inputs stand under "Uses" and its products under "Makes". Past eight lines the list scrolls in place.
 *  Under the list a storehouse sets the owner's storage minimum of the good picked on it, and a
 *  self-filling house that of its own good; a store with porters marks the picked good as priority. A
 *  storehouse with allies to share it with carries the sharing chip on its title. */
export interface StockSection {
  readonly element: HTMLElement;
  /** `fresh` is another house: the tab opens anew. */
  update(model: BuildingPanelModel, fresh: boolean): void;
  /** Shorten the list by `overflow` design px, down to a few lines; it scrolls in place. */
  fit(overflow: number): void;
  unfit(): void;
}

export function createStockSection(
  deps: BuildingPanelDeps,
  /** A fold of the section opened or closed, so the panel fits anew. */
  onLayout: () => void,
): StockSection {
  const sharing = createSharingFold(deps, onLayout);
  const offer = createRoundButton('ledger', () => {
    if (shown?.tradeOfferPostable === true) deps.windows.tradeOffer?.(shown.entityId);
  });
  const controls = element('span', 'on-section__group');
  controls.append(offer.element, sharing.control);
  const title = createSection(controls);
  let tab = 0;
  let shown: BuildingPanelModel | null = null;
  const tabs = createCategoryTabs(
    stockStripGlyphs(STOCK_TAB_GLYPHS),
    messages().hud.buildingPanel.stockTabs,
    (index) => {
      tab = index;
      if (shown !== null) paint(shown);
    },
  );
  const list = element('ul', 'on-manifest on-manifest--lines');
  const empty = element('p', 'on-building-empty on-ledger--muted');
  const paintFold = (): void => {
    const below = list.scrollTop + list.clientHeight < list.scrollHeight - 1;
    setClass(list, 'on-manifest--more', below);
  };
  list.addEventListener('scroll', paintFold, { passive: true });
  // Under tabs the shelves keep one height, so another tab never resizes the window.
  const shelves = element('div', 'on-building-stock__shelves');
  shelves.append(list, empty);
  const minimum = createMinimumRow(deps);
  const priority = createPriorityRow(deps);
  const root = element('div', 'on-building-stock');
  root.append(title.element, sharing.list, tabs.element, shelves, minimum.element, priority.element);
  /** The good a storehouse's minimum line and a store's priority line set, picked on the list. */
  let picked: number | null = null;
  const minimumPickable = (model: BuildingPanelModel): boolean =>
    model.storageMinimum !== null && model.storageMinimum.good === null;
  const pickable = (model: BuildingPanelModel): boolean =>
    minimumPickable(model) || model.storePriority !== null;
  let tabbed = false;
  const lines = new Map<string, GoodLine>();
  // The overview's ranking, kept while the same goods lead so no line moves under the cursor.
  let ranked: readonly StockRow[] = [];

  const overview = (stock: readonly StockRow[]): StockRow[] => {
    ranked = keptRanking(ranked, stockTabRows(stock, OVERVIEW_TAB));
    return [...ranked];
  };

  const paint = (model: BuildingPanelModel): void => {
    const copy = messages().hud.buildingPanel;
    tabbed = model.stockLayout === 'tabs';
    setHidden(tabs.element, !tabbed);
    setClass(root, 'on-building-stock--tabbed', tabbed);
    if (tabbed) {
      const labels = stockTabLabels();
      tabs.update(
        [
          {
            label: messages().hud.stockOverview,
            empty: !model.stock.some((row) => row.amount > 0),
            marked: false,
          },
          ...labels.map((label, index) => ({
            label,
            empty: !model.stock.some((row) => row.category === index),
            marked: model.stock.some((row) => row.category === index && row.amount > 0),
            // A category with no shelf here could never list anything (the barracks keep no food).
            hidden: !model.stock.some((row) => row.category === index),
          })),
        ],
        tab,
      );
    }
    const rows = !tabbed
      ? model.stock
      : tab === OVERVIEW_TAB
        ? overview(model.stock)
        : stockTabRows(model.stock, tab);
    setHidden(empty, rows.length > 0);
    empty.textContent = tabbed && tab === OVERVIEW_TAB ? messages().hud.stockOverviewEmpty : copy.stockEmpty;
    // The overview has its own order, so another tab is another list even over the same goods.
    const kept = syncLines(
      list,
      lines,
      rows.map((row) => `${tab}:${row.goodType}`),
      makeLine,
    );
    const picking = pickable(model);
    // A storehouse's shelf reads the minimum its line sets; a well's own shelf is no storehouse.
    const minimums = minimumPickable(model) ? model.storageMinimum?.minimums : undefined;
    const priorities = model.storePriority?.goods ?? [];
    const split = model.stockLayout === 'split';
    rows.forEach((row, index) => {
      const line = kept[index];
      if (line === undefined) return;
      const product = row.product === true;
      const runStarts = index === 0 || (rows[index - 1]?.product === true) !== product;
      const caption = !split || !runStarts ? null : product ? copy.stockMakes : copy.stockUses;
      setClass(line.element, 'on-cargo-row--caption', caption !== null);
      if (caption === null) removeAttribute(line.element, 'data-caption');
      else setAttribute(line.element, 'data-caption', caption);
      const capacity = row.capacity ?? 0;
      const words = formatMessage(copy.stockRow, {
        good: row.label,
        amount: stockAmount(row.amount),
        capacity: stockAmount(capacity),
      });
      setAttribute(line.element, 'data-good', String(row.goodType));
      setClass(line.element, 'on-cargo-row--pickable', picking);
      setClass(line.element, 'on-cargo-row--picked', picking && row.goodType === picked);
      const held = minimums?.[row.goodType] ?? 0;
      const prioritized = priorities.includes(row.goodType);
      line.update({
        goodId: row.goodId,
        label: row.label,
        value: stockAmount(row.amount, row.capacity),
        ...(held > 0 ? { aside: formatMessage(copy.minimumAside, { amount: held }) } : {}),
        ...(prioritized ? { badge: GLYPH.star } : {}),
        fill: meterFill(row.amount, capacity),
        tooltip:
          withEffect(
            row.alert === undefined
              ? words
              : formatMessage(row.alert === 'waiting' ? copy.stockWaiting : copy.stockFull, {
                  good: row.label,
                }),
            row.effect ?? '',
          ) + (prioritized ? `\n${copy.priorityMarked}` : ''),
        muted: row.amount <= 0 && row.alert === undefined,
        ...(row.alert === undefined ? {} : { tone: row.alert === 'waiting' ? 'warning' : 'danger' }),
      });
    });
    paintFold();
    paintMinimum(model);
  };

  /** The picked good as the setting lines name it, or null while none is picked. */
  const pickedGood = (model: BuildingPanelModel): PickedGood | null => {
    const row = picked === null ? undefined : model.stock.find((line) => line.goodType === picked);
    return row === undefined ? null : { goodType: row.goodType, goodId: row.goodId, label: row.label };
  };

  const paintMinimum = (model: BuildingPanelModel): void => {
    const setting = model.storageMinimum;
    const good = pickedGood(model);
    setHidden(minimum.element, setting === null);
    if (setting !== null) minimum.update(setting, setting.good ?? good);
    const marks = model.storePriority;
    // With nothing picked the minimum line's hint already asks for a pick.
    setHidden(priority.element, marks === null || (good === null && minimumPickable(model)));
    if (marks !== null) priority.update(marks, good);
  };

  function makeLine(): GoodLine {
    const line = createGoodLine(deps.icons);
    line.element.addEventListener('click', () => {
      const good = Number(line.element.dataset.good);
      if (shown === null || !pickable(shown) || !Number.isInteger(good)) return;
      picked = good;
      paint(shown);
    });
    return line;
  }

  return {
    element: root,
    update(model, fresh): void {
      shown = model;
      setHidden(root, model.stock.length === 0);
      if (model.stock.length === 0) return;
      const panelCopy = messages().hud.buildingPanel;
      title.update(panelCopy.stock);
      const canOffer = model.tradeOfferPostable && deps.windows.tradeOffer !== undefined;
      offer.update(
        canOffer
          ? {
              face: { glyph: GLYPH.scales },
              label: panelCopy.offerNew,
              tooltip: model.ordersRefused ?? panelCopy.offerNew,
              enabled: model.ordersRefused === undefined,
            }
          : null,
      );
      sharing.update(model, fresh);
      if (fresh) {
        tab = OVERVIEW_TAB;
        picked = null;
        ranked = [];
        list.scrollTop = 0;
      }
      paint(model);
    },
    fit(overflow): void {
      const least = STOCK_LINES_LEAST * STOCK_LINE_PX;
      if (tabbed) shelves.style.height = `${Math.max(least, shelves.clientHeight - overflow)}px`;
      else list.style.maxHeight = `${Math.max(least, list.clientHeight - overflow)}px`;
      paintFold();
    },
    unfit(): void {
      list.style.removeProperty('max-height');
      shelves.style.removeProperty('height');
    },
  };
}
