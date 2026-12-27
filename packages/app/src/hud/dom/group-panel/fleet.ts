import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { createSection } from '@open-northland/ui/parts/section';
import type { GroupScopeModel } from '../../details-panel/model/index.js';
import type { GroupPanelDeps } from './actions.js';

/** Ships for a group of ships alone: dock them along a shore picked on the map, or land the crews of
 *  the moored ones, with or without their commanders. */
export interface GroupFleetSection {
  readonly element: HTMLElement;
  /** `refused` says why the seat gives no orders, while it gives none. */
  update(scope: GroupScopeModel, refused: string | undefined): void;
  /** Once a frame: the dock tile lights while its pick waits for the shore. */
  refresh(): void;
}

export function createGroupFleetSection(
  deps: GroupPanelDeps,
  scope: () => GroupScopeModel | null,
): GroupFleetSection {
  const root = element('div', '');
  const title = createSection();
  const tile = (glyph: string): { node: HTMLButtonElement; label: HTMLElement } => {
    const node = button('on-order on-order--tile', `${glyph}<span></span>`);
    const label = node.lastElementChild;
    if (!(label instanceof HTMLElement)) throw new Error('group fleet: tile');
    return { node, label };
  };
  const dock = tile(GLYPH.anchor);
  const unloadPassengers = tile(GLYPH.leaveShip);
  const unload = tile(GLYPH.leaveShip);
  const tiles = element('div', 'on-orders on-orders--tiles');
  tiles.append(dock.node, unloadPassengers.node, unload.node);
  root.append(title.element, tiles);
  const ids = (key: 'ids' | 'landable' | 'passengersLandable'): readonly number[] =>
    scope()?.fleet?.[key] ?? [];
  dock.node.addEventListener('click', () => {
    if (!isDisabled(dock.node)) deps.actions.dockShips(ids('ids'));
  });
  unloadPassengers.node.addEventListener('click', () => {
    if (!isDisabled(unloadPassengers.node)) deps.actions.unloadShips(ids('passengersLandable'), true);
  });
  unload.node.addEventListener('click', () => {
    if (!isDisabled(unload.node)) deps.actions.unloadShips(ids('landable'), false);
  });
  let armed = false;
  let refusal: string | undefined;
  const paintDock = (): void => {
    const copy = messages().hud.vehiclePanel;
    const order = copy.orders.dock;
    write(dock.label, order);
    setTip(
      dock.node,
      refusal ??
        formatMessage(armed ? copy.dockArmedTooltip : copy.dockTooltip, {
          order,
          key: deps.keyLabel('dockShips'),
        }),
    );
    setClass(dock.node, 'on-order--armed', armed);
  };

  return {
    element: root,
    update(model, refused): void {
      refusal = refused;
      const fleet = model.fleet;
      setHidden(root, fleet === null);
      if (fleet === null) return;
      const copy = messages().hud;
      title.update(copy.groupPanel.fleet);
      setDisabled(dock.node, fleet.ids.length === 0 || refused !== undefined);
      paintDock();
      const paintUnload = (
        node: HTMLButtonElement,
        label: HTMLElement,
        text: string,
        ships: readonly number[],
        tooltip: string,
        none: string,
      ): void => {
        write(label, text);
        setDisabled(node, ships.length === 0 || refused !== undefined);
        setTip(
          node,
          refused ??
            (ships.length === 0
              ? none
              : formatMessage(tooltip, { count: ships.length, total: fleet.ids.length })),
        );
      };
      paintUnload(
        unloadPassengers.node,
        unloadPassengers.label,
        copy.vehiclePanel.unloadPassengers,
        fleet.passengersLandable,
        copy.groupPanel.unloadFleetPassengersTooltip,
        copy.groupPanel.unloadFleetPassengersNone,
      );
      paintUnload(
        unload.node,
        unload.label,
        copy.vehiclePanel.unloadAll,
        fleet.landable,
        copy.groupPanel.unloadFleetTooltip,
        copy.groupPanel.unloadFleetNone,
      );
    },
    refresh(): void {
      const next = deps.dockArmed(ids('ids'));
      if (next === armed) return;
      armed = next;
      paintDock();
    },
  };
}
