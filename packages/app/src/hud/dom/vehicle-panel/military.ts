import { messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createSection } from '@open-northland/ui/parts/section';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import type { VehiclePanelModel, VehicleStance } from '../../details-panel/model/index.js';
import { orderOption } from '../refused-orders.js';
import type { VehiclePanelDeps } from './actions.js';

/** Military: a siege engine's stance, the soldier's Stance strip with the vehicle's three stances. */
export interface MilitarySection {
  readonly element: HTMLElement;
  update(model: VehiclePanelModel): void;
}

export function createMilitarySection(
  deps: VehiclePanelDeps,
  current: () => VehiclePanelModel | null,
): MilitarySection {
  const root = element('div', '');
  const title = createSection();
  const line = element('div', 'on-ledger on-ledger--ctl', '<span></span>');
  const label = line.firstElementChild;
  if (!(label instanceof HTMLElement)) throw new Error('vehicle military: row');
  const stance = createSegmented<VehicleStance>(
    components.VEHICLE_STANCES,
    messages().hud.settlerPanel.stance,
    (key) => {
      const shown = current();
      if (shown !== null) deps.vehicle.setStance(shown.entityId, key);
    },
  );
  line.append(stance.element);
  root.append(title.element, line);
  return {
    element: root,
    update(model): void {
      setHidden(root, model.stance === null);
      if (model.stance === null) return;
      const copy = messages().hud;
      title.update(copy.settlerPanel.military);
      write(label, copy.settlerPanel.stance);
      const names = copy.vehiclePanel.stances;
      const tips = copy.vehiclePanel.stanceTooltips;
      stance.update(
        {
          attack: orderOption({ label: names.attack, tooltip: tips.attack }, model.ordersRefused),
          defence: orderOption({ label: names.defence, tooltip: tips.defence }, model.ordersRefused),
          hold: orderOption({ label: names.hold, tooltip: tips.hold }, model.ordersRefused),
        },
        model.stance,
        copy.settlerPanel.stance,
      );
    },
  };
}
