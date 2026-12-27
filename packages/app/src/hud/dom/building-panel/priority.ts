import { formatMessage, messages } from '@open-northland/i18n';
import { setTip } from '@open-northland/ui/parts/dom';
import { createSwitch } from '@open-northland/ui/parts/switch';
import type { StorePriorityModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';
import { createPickedGoodRow, type PickedGood } from './picked-good-row.js';

/** The priority line under a store's stock: the good picked on the list and the switch marking it, or
 *  the hint to pick one. */
export interface PriorityRow {
  readonly element: HTMLElement;
  update(model: StorePriorityModel, good: PickedGood | null): void;
}

export function createPriorityRow(deps: BuildingPanelDeps): PriorityRow {
  let shown: { model: StorePriorityModel; good: PickedGood } | null = null;
  const { priority, priorityTooltip } = messages().hud.buildingPanel;
  const toggle = createSwitch(priority, priorityTooltip, (next) => {
    if (shown === null || shown.model.control !== true) return;
    deps.building.setStorePriority(shown.model.building, shown.good.goodType, next);
  });
  const row = createPickedGoodRow(deps, toggle.element);

  return {
    element: row.element,
    update(model, good): void {
      const copy = messages().hud.buildingPanel;
      shown = good === null ? null : { model, good };
      row.update({ label: copy.priority, tooltip: copy.priorityTooltip, hint: copy.priorityPick }, good);
      if (good === null) return;
      const on = model.goods.includes(good.goodType);
      const words = formatMessage(on ? copy.priorityOn : copy.priorityOff, { good: good.label });
      setTip(toggle.element, model.control === true ? words : model.control);
      toggle.update(on, model.control === true);
    },
  };
}
