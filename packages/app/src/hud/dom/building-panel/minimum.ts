import { formatMessage, messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { createCounter } from '@open-northland/ui/parts/counter';
import type { StorageMinimumModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';
import { createPickedGoodRow, type PickedGood } from './picked-good-row.js';

/** What one arrow press moves a minimum by; the tens key moves it by ten. */
const MINIMUM_STEP = 5;

/** The storage-minimum line under a house's stock: the good it sets and a −/n/+ counter, or the hint to
 *  pick a good while a storehouse has none picked. */
export interface MinimumRow {
  readonly element: HTMLElement;
  update(model: StorageMinimumModel, good: PickedGood | null): void;
}

export function createMinimumRow(deps: BuildingPanelDeps): MinimumRow {
  let shown: { model: StorageMinimumModel; good: PickedGood } | null = null;
  const counter = createCounter({ max: components.STORAGE_MINIMUM_MAX, step: MINIMUM_STEP }, (next) => {
    if (shown === null || shown.model.control !== true) return;
    deps.building.setStorageMinimum(shown.model.player, shown.good.goodType, next);
  });
  const row = createPickedGoodRow(deps, counter.element);

  return {
    element: row.element,
    update(model, good): void {
      const copy = messages().hud.buildingPanel;
      shown = good === null ? null : { model, good };
      row.update({ label: copy.minimum, tooltip: copy.minimumTooltip, hint: copy.minimumPick }, good);
      if (good === null) return;
      const value = model.minimums[good.goodType] ?? 0;
      const control = model.control;
      const reason = control === true ? null : control;
      counter.update({
        value,
        lessLabel: formatMessage(copy.minimumLess, { good: good.label }),
        moreLabel: formatMessage(copy.minimumMore, { good: good.label }),
        lessTooltip: reason ?? formatMessage(copy.minimumLess, { good: good.label }),
        moreTooltip: reason ?? formatMessage(copy.minimumMore, { good: good.label }),
        lessEnabled: control === true && value > 0,
        moreEnabled: control === true && value < components.STORAGE_MINIMUM_MAX,
      });
    },
  };
}
