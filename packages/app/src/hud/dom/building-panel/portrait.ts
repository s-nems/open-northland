import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  removeAttribute,
  setAttribute,
  setClass,
  setDisabled,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { meterFill, meterTone } from '@open-northland/ui/parts/meter-row';
import type { BuildingOrdersModel, BuildingPanelModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';
import { createUpgradeLevels } from './upgrade-levels.js';

export type BuildingOrder =
  | 'upgrade'
  | 'cancelUpgrade'
  | 'workers'
  | 'knowledge'
  | 'tradeOffer'
  | 'demolish'
  | 'prioritize'
  | 'templeFire';

/** The tiles the two-column order grid holds beside the portrait. */
export const MAX_ORDER_TILES = 5;

/** Plays the star's pop on the Prioritize tile, from the mark being set until the animation ends. */
export const MARK_SET_CLASS = 'on-order--mark-set';

/** A site's build-priority mark as the Prioritize tile shows it. */
interface SiteMark {
  readonly building: number;
  readonly prioritized: boolean;
}

/** One order tile as drawn: its face, words, and whether the press is refused. */
export interface BuildingOrderView {
  readonly order: BuildingOrder;
  readonly glyph: string;
  readonly label: string;
  readonly tooltip: string;
  readonly enabled: boolean;
  readonly danger: boolean;
  /** The optional pressed state of a toggle order. */
  readonly pressed?: boolean;
}

/**
 * The order tiles in their fixed places, {@link MAX_ORDER_TILES} at most: Workers, Knowledge, an own
 * storehouse's Trade offer, Demolish, then Upgrade. A site trades Upgrade, which it would only refuse,
 * for Prioritize; a building being upgraded shows Cancel last and gives up Knowledge for it. A refused
 * order stays in its place, faded, its tooltip the reason. A temple that burns oil adds its fire's order
 * after Demolish, as a barracks adds its rally tile there. Another seat's building offers Knowledge
 * alone.
 */
export function orderViews(
  model: Pick<BuildingPanelModel, 'orders' | 'name' | 'construction' | 'templeFire' | 'tradeOfferPostable'>,
): BuildingOrderView[] {
  const copy = messages().hud.buildingPanel;
  const knowledge: BuildingOrderView = {
    order: 'knowledge',
    glyph: GLYPH.book,
    label: copy.orders.knowledge,
    tooltip: formatMessage(copy.knowledgeTooltip, { name: model.name }),
    enabled: true,
    danger: false,
  };
  const orders = model.orders;
  if (orders === null) return [knowledge];
  const hire = orders.hire;
  const site = model.construction;
  const upgrading = site !== null && orders.cancelUpgrade;
  const tier = site === null || upgrading ? tierView(orders) : null;
  const fire = site === null ? model.templeFire : null;
  return [
    {
      order: 'workers',
      glyph: GLYPH.people,
      label: copy.orders.workers,
      tooltip: hire === null ? copy.hireNone : formatMessage(copy.hireTooltip, { job: hire.label }),
      enabled: hire !== null,
      danger: false,
    },
    ...(upgrading ? [] : [knowledge]),
    ...(model.tradeOfferPostable
      ? [
          {
            order: 'tradeOffer' as const,
            glyph: GLYPH.scales,
            label: copy.orders.tradeOffer,
            tooltip: copy.offerNew,
            enabled: true,
            danger: false,
          },
        ]
      : []),
    {
      order: 'demolish',
      glyph: GLYPH.demolish,
      label: copy.orders.demolish,
      tooltip: copy.orders.demolish,
      enabled: true,
      danger: true,
    },
    ...(fire === null
      ? []
      : [
          {
            order: 'templeFire' as const,
            glyph: GLYPH.flame,
            label: fire.doused ? copy.templeFireLight : copy.templeFireDouse,
            tooltip: copy.templeFireDouseTooltip,
            enabled: true,
            danger: false,
          },
        ]),
    ...(site === null
      ? []
      : [
          {
            order: 'prioritize' as const,
            glyph: GLYPH.star,
            label: copy.orders.prioritize,
            tooltip: copy.buildPriorityTooltip,
            enabled: true,
            danger: false,
            pressed: site.prioritized,
          },
        ]),
    ...(tier === null ? [] : [tier]),
  ];
}

/** Cancel while a tier is being raised, else Upgrade with its bill or refusal; null on a top tier. */
function tierView(orders: BuildingOrdersModel): BuildingOrderView | null {
  const copy = messages().hud.buildingPanel;
  if (orders.cancelUpgrade)
    return {
      order: 'cancelUpgrade',
      glyph: GLYPH.cancelUpgrade,
      label: copy.orders.cancelUpgradeShort,
      tooltip: copy.orders.cancelUpgrade,
      enabled: true,
      danger: false,
    };
  const upgrade = orders.upgrade;
  if (upgrade === null) return null;
  const cost = upgrade.cost.map((line) => `${line.amount} ${line.label}`).join(', ');
  return {
    order: 'upgrade',
    glyph: GLYPH.upgrade,
    label: copy.orders.upgrade,
    tooltip:
      upgrade.control !== true
        ? upgrade.control
        : cost === ''
          ? copy.orders.upgrade
          : formatMessage(copy.upgradeCost, { cost }),
    enabled: upgrade.control === true,
    danger: false,
  };
}

/** The portrait block: the live building's frame as the centre-view button with its wear under it, and
 *  beside it the order tiles with the status strip along the frame's floor. */
export interface PortraitSection {
  readonly element: HTMLElement;
  /** The frame the renderer paints the live building through. */
  readonly frame: HTMLElement;
  update(model: BuildingPanelModel): void;
  /** Press an order tile as a click would; false when the shown building lacks it or refuses it. */
  press(order: BuildingOrder): boolean;
}

export function createPortraitSection(
  deps: BuildingPanelDeps,
  current: () => BuildingPanelModel | null,
  rallyButton: HTMLButtonElement,
): PortraitSection {
  const row = element('div', 'on-portrait');
  const shot = element('div', 'on-portrait-shot');
  const frame = button('on-portrait__frame');
  frame.addEventListener('click', () => {
    const shown = current();
    if (shown !== null) deps.actions.centre(shown.entityId);
  });
  const health = element('span', 'on-hp');
  health.setAttribute('role', 'meter');
  shot.append(frame, health);
  const beside = element('div', 'on-portrait__beside');
  const orders = element('div', 'on-orders on-orders--tiles');
  const status = element('div', 'on-status-strip', '<i class="on-status-strip__dot"></i><span></span>');
  const text = status.lastElementChild;
  if (!(text instanceof HTMLElement)) throw new Error('building portrait: status');
  status.tabIndex = 0;
  beside.append(orders, status);
  row.append(shot, beside);

  const levels = createUpgradeLevels(deps, current);
  let shape = '';
  let tiles: { order: BuildingOrder; element: HTMLButtonElement }[] = [];
  /** A Prioritize press the sim has not answered yet. The tile shows the mark it asked for meanwhile, so it
   *  stays pushed in from the press until the answer lands. */
  let awaitedMark: SiteMark | null = null;
  /** The mark the Prioritize tile showed last: only a mark set on that same site pops its star. */
  let paintedMark: SiteMark | null = null;
  const shownMark = (model: BuildingPanelModel): boolean | null => {
    const site = model.construction;
    if (site === null) return null;
    return awaitedMark?.building === model.entityId ? awaitedMark.prioritized : site.prioritized;
  };

  const press = (order: BuildingOrder): boolean => {
    const shown = current();
    if (shown === null) return false;
    const target = orderViews(shown).find((candidate) => candidate.order === order);
    if (target === undefined || !target.enabled) return false;
    const id = shown.entityId;
    switch (order) {
      case 'upgrade':
        deps.building.upgrade(id);
        return true;
      case 'cancelUpgrade':
        deps.building.cancelUpgrade(id);
        return true;
      case 'workers':
        if (shown.orders?.hire != null) deps.windows.residentsFor(shown.orders.hire.jobType);
        return true;
      case 'knowledge':
        deps.windows.knowledge(shown.typeId);
        return true;
      case 'tradeOffer': {
        const open = deps.windows.tradeOffer;
        if (open === undefined) return false;
        open(id);
        return true;
      }
      case 'demolish':
        deps.building.demolish(id, shown.name);
        return true;
      case 'prioritize': {
        const mark = shownMark(shown);
        if (mark === null) return false;
        deps.building.setConstructionPriority(id, !mark);
        awaitedMark = { building: id, prioritized: !mark };
        paintOrders(shown);
        return true;
      }
      case 'templeFire': {
        const fire = shown.templeFire;
        if (fire === null) return false;
        deps.building.setTempleFire(id, fire.doused);
        return true;
      }
      default: {
        const unreachable: never = order;
        throw new Error(`unhandled building order: ${String(unreachable)}`);
      }
    }
  };
  const paintOrders = (model: BuildingPanelModel): void => {
    const site = model.construction;
    if (
      awaitedMark !== null &&
      (awaitedMark.building !== model.entityId ||
        site === null ||
        site.prioritized === awaitedMark.prioritized)
    ) {
      awaitedMark = null;
    }
    const views = orderViews(model);
    const next = views.map((view) => view.order).join();
    if (next !== shape) {
      shape = next;
      tiles = views.map((view) => {
        const toggle = view.pressed !== undefined;
        const node = button(
          `on-order on-order--tile${view.danger ? ' on-order--attack' : ''}${toggle ? ' on-order--toggle' : ''}`,
          `${view.glyph}<span></span>`,
        );
        node.addEventListener('click', () => press(view.order));
        if (toggle) node.addEventListener('animationend', () => setClass(node, MARK_SET_CLASS, false));
        return { order: view.order, element: node };
      });
      const nodes = tiles.flatMap((entry) => {
        const node = entry.order === 'upgrade' ? levels.slot(entry.element) : entry.element;
        return entry.order === 'demolish' ? [node, rallyButton] : [node];
      });
      orders.replaceChildren(...nodes);
    }
    views.forEach((view, index) => {
      const node = tiles[index]?.element;
      const label = node?.lastElementChild;
      if (node === undefined || label == null) return;
      write(label, view.label);
      setTip(
        node,
        view.order === 'prioritize' ? `${view.tooltip} · ${deps.keyLabel('prioritizeSite')}` : view.tooltip,
      );
      setDisabled(node, !view.enabled);
      const pressed = view.order === 'prioritize' ? (shownMark(model) ?? undefined) : view.pressed;
      if (pressed === undefined) removeAttribute(node, 'aria-pressed');
      else setAttribute(node, 'aria-pressed', String(pressed));
      if (view.order === 'prioritize' && pressed !== undefined) {
        if (!pressed) setClass(node, MARK_SET_CLASS, false);
        else if (paintedMark?.building === model.entityId && !paintedMark.prioritized)
          setClass(node, MARK_SET_CLASS, true);
        paintedMark = { building: model.entityId, prioritized: pressed };
      }
    });
    levels.update(model);
  };

  return {
    element: row,
    frame,
    press,
    update(model): void {
      const copy = messages().hud;
      setTip(frame, copy.buildingPanel.centre);
      setAttribute(frame, 'aria-label', copy.buildingPanel.centre);
      const hp = model.health;
      setHidden(health, hp === null);
      if (hp !== null) {
        const tone = meterTone((hp.hitpoints / hp.max) * 100);
        setStyleVar(health, '--value', meterFill(hp.hitpoints, hp.max));
        setClass(health, 'on-hp--low', tone === 'low');
        setClass(health, 'on-hp--critical', tone === 'critical');
        const words = formatMessage(copy.vehiclePanel.health, { hitpoints: hp.hitpoints, max: hp.max });
        setTip(health, words);
        setAttribute(health, 'aria-label', words);
      }
      paintOrders(model);
      const state = model.status;
      const statusWords = state.detail === null ? state.label : `${state.label} · ${state.detail}`;
      write(text, statusWords);
      setTip(status, statusWords);
      setAttribute(status, 'aria-label', statusWords);
      setClass(status, 'on-status-strip--trouble', state.tone === 'trouble');
      setClass(status, 'on-status-strip--neutral', state.tone === 'neutral');
    },
  };
}
