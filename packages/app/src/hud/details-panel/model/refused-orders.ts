import type { UnitPanelModel } from './index.js';
import type { SeatControl, SettlerSeatRow } from './settler-household.js';
import type { TradePanelModel } from './trade.js';

/**
 * The panel of a seat whose orders the session refuses: every control the model offers carries `reason`
 * instead, and `ordersRefused` tells the views whose controls have no such field. What the panel says
 * about the thing stays.
 */
export function refuseOrders(model: UnitPanelModel, reason: string): UnitPanelModel {
  const refused = (control: SeatControl | null): SeatControl | null => (control === null ? null : reason);
  const row = <R extends Pick<SettlerSeatRow, 'assign' | 'remove'>>(seat: R | null): R | null =>
    seat === null ? null : { ...seat, assign: refused(seat.assign), remove: refused(seat.remove) };
  const policy = <P extends { readonly control: SeatControl }>(setting: P): P => ({
    ...setting,
    control: reason,
  });
  const route = (trade: TradePanelModel): TradePanelModel => ({ ...trade, ordersRefused: reason });
  switch (model.kind) {
    case 'settler':
      return {
        ...model,
        ordersRefused: reason,
        workplace: row(model.workplace),
        workArea: row(model.workArea),
        home: row(model.home),
        vehicle: row(model.vehicle),
        family: model.family === null ? null : { ...model.family, marry: refused(model.family.marry) },
        trade: model.trade === null ? null : route(model.trade),
      };
    case 'building': {
      const { orders, homeQuality, storageMinimum, storePriority } = model;
      const upgrade = orders?.upgrade ?? null;
      return {
        ...model,
        ordersRefused: reason,
        orders: orders === null || upgrade === null ? orders : { ...orders, upgrade: policy(upgrade) },
        homeQuality: homeQuality === null ? null : policy(homeQuality),
        storageMinimum: storageMinimum === null ? null : policy(storageMinimum),
        storePriority: storePriority === null ? null : policy(storePriority),
      };
    }
    case 'vehicle': {
      const { crew } = model;
      return {
        ...model,
        ordersRefused: reason,
        orders: model.orders.map(policy),
        attackOrders: model.attackOrders.map(policy),
        crew: {
          ...crew,
          assign: refused(crew.assign),
          leave: refused(crew.leave),
          leaveCommander: refused(crew.leaveCommander),
          unload: refused(crew.unload),
          unloadPassengers: refused(crew.unloadPassengers),
          load: refused(crew.load),
          unloadVehicle: refused(crew.unloadVehicle),
        },
        trade: model.trade === null ? null : { ...model.trade, trade: route(model.trade.trade) },
      };
    }
    case 'group':
    case 'palisade':
    case 'signpost':
      return { ...model, ordersRefused: reason };
    case 'empty':
      return model;
  }
}
