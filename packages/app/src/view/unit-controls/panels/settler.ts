import type { UiCue } from '@open-northland/audio';
import type { Entity, NeedKind, TradeOfferChoice } from '@open-northland/sim';
import type { ActionOrderId } from '../../../hud/action-ring/index.js';
import type { OrdersPress } from '../../../hud/dom/selection-panel.js';
import type {
  SettlerPanelActions,
  TradeMarkChange,
  TradeOfferPostSpec,
} from '../../../hud/dom/settler-panel/actions.js';
import { NEED_ORDER } from '../../../hud/dom/settler-panel/needs.js';
import { ownedOrder } from '../orders/owned.js';
import type { UnitControlsOptions } from '../types.js';
import type { EquipPickController } from './equip-picker.js';

/** The commands of the settler panel's sim contract, which `chrome.ts` builds. */
export interface SettlerContractCommands {
  readonly rename: (id: number, name: string) => void;
  readonly setProductionCount: (id: number, goodType: number, count: number) => void;
}

/** What the unit controls do for the panel beyond submitting a command. */
export interface SettlerPanelHost {
  readonly selectEntity: (id: number) => void;
  readonly selectGroup: (ids: readonly number[]) => void;
  readonly centre: (id: number) => void;
  readonly centreNode: (node: number) => void;
  readonly toggleFollow: (id: number) => void;
  readonly openOrders: (press: OrdersPress) => void;
  readonly closeOrders: () => void;
  /** The profession list for this person alone, when the order's gate lets them change trade. */
  readonly openProfessions: (id: number) => void;
  readonly assignWorkplace: (id: number) => void;
  readonly assignHome: (id: number) => void;
  readonly attachTradeHouse: (id: number) => void;
  readonly pinTradeShip: (id: number) => void;
  readonly ringCommand: (id: ActionOrderId, targets: readonly number[], queued?: boolean) => void;
  readonly cue: (cue: UiCue) => void;
  readonly orderCue: (cue: UiCue) => void;
}

/**
 * The settler panel's presses as orders. Every order first checks that the viewer's seat owns the
 * settler (the whole-map view owns everyone) and that it still stands: a refused press fails with the
 * GUI click and sends nothing.
 */
export function settlerPanelActions(
  opts: Pick<UnitControlsOptions, 'snapshot' | 'viewer' | 'enqueue'>,
  host: SettlerPanelHost,
  contract: SettlerContractCommands,
  equipPicker: EquipPickController | null,
): SettlerPanelActions {
  const order = ownedOrder(opts.snapshot, opts.viewer, host.orderCue);
  /** A press that only moves the view or the selection. */
  const view =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A): void => {
      host.cue('confirm');
      run(...args);
    };
  const enqueue = opts.enqueue;
  return {
    centre: view(host.centre),
    centreNode: view(host.centreNode),
    // Another seat's person is never followed, as the fog may hide them. It orders nobody, so it clicks as
    // a view press does where the session takes no orders.
    toggleFollow: ownedOrder(opts.snapshot, opts.viewer, host.cue)(host.toggleFollow),
    select: view(host.selectEntity),
    show: view((id: number) => {
      host.selectEntity(id);
      host.centre(id);
    }),
    selectGroup: view(host.selectGroup),
    clearSelection: view(() => host.selectGroup([])),
    openOrders: order((_id, press: OrdersPress) => host.openOrders(press)),
    closeOrders: host.closeOrders,
    openProfessions: order(host.openProfessions),
    rename: order(contract.rename),
    // The ring's own order, so a press obeys the same gate the ring button does.
    orderNeed: order((id, need: NeedKind, queued: boolean) =>
      host.ringCommand(NEED_ORDER[need], [id], queued),
    ),
    assignWorkplace: order(host.assignWorkplace),
    unassignWorkplace: order((id) => enqueue({ kind: 'unassignWorker', entity: id as Entity })),
    assignWorkArea: order((id) => host.ringCommand('assignWorkArea', [id])),
    clearWorkArea: order((id) => enqueue({ kind: 'clearHaulFlag', entity: id as Entity })),
    endBuildRun: order((id) => enqueue({ kind: 'unassignBuilder', entity: id as Entity })),
    assignHome: order(host.assignHome),
    unassignHome: order((id) => enqueue({ kind: 'unassignHouse', entity: id as Entity })),
    marry: order((id) => enqueue({ kind: 'marry', entity: id as Entity })),
    // The ring's own orders, so a press obeys the same gates and arms the same pick as the ring button.
    assignVehicle: order((id) => host.ringCommand('assignVehicle', [id])),
    leaveVehicle: order((id) => host.ringCommand('removeVehicle', [id])),
    equip: order((id, ref) => equipPicker?.open(id, ref)),
    unequip: order((id, ref) =>
      enqueue({ kind: 'unequipGood', entity: id as Entity, group: ref.group, slot: ref.slot }),
    ),
    setProductionCount: order(contract.setProductionCount),
    onlyProduct: order((id, goodType: number) =>
      enqueue({ kind: 'setProductionGoods', entity: id as Entity, goods: [goodType] }),
    ),
    setStance: order((id, mode: number) => enqueue({ kind: 'setStance', entity: id as Entity, mode })),
    setRegeneration: order((id, enabled: boolean) =>
      enqueue({ kind: 'setRegeneration', entity: id as Entity, enabled }),
    ),
    attachTradeHouse: order(host.attachTradeHouse),
    detachTradeHouse: order((id, house: number) =>
      enqueue({ kind: 'detachTradeHouse', entity: id as Entity, house: house as Entity }),
    ),
    pinTradeShip: order(host.pinTradeShip),
    unpinTradeShip: order((id) => enqueue({ kind: 'setTradeShip', entity: id as Entity, ship: null })),
    setTradeMarks: order((id, changes: readonly TradeMarkChange[]) => {
      for (const change of changes) {
        enqueue({
          kind: 'setTradeImport',
          entity: id as Entity,
          house: change.house as Entity,
          good: change.goodType,
          on: change.on,
        });
      }
    }),
    setTradeImportLimits: order((id, house: number, good: number, upTo: number, keep: number) =>
      enqueue({
        kind: 'setTradeImportLimits',
        entity: id as Entity,
        house: house as Entity,
        good,
        upTo,
        keep,
      }),
    ),
    setTradeOffer: order((id, offer: TradeOfferChoice | null) =>
      enqueue({ kind: 'setTradeOffer', entity: id as Entity, offer }),
    ),
    setTradeSettlement: order((id, house: number, on: boolean) =>
      enqueue({ kind: 'setTradeSettlement', entity: id as Entity, house: house as Entity, on }),
    ),
    setTradeAgreementLimits: order((id, giveKeep: number, takeUpTo: number) =>
      enqueue({ kind: 'setTradeAgreementLimits', entity: id as Entity, giveKeep, takeUpTo }),
    ),
    postTradeOffer: order((house: number, spec: TradeOfferPostSpec) =>
      enqueue({ kind: 'postTradeOffer', house: house as Entity, ...spec }),
    ),
    withdrawTradeOffer: order((house: number, offer: number) =>
      enqueue({ kind: 'withdrawTradeOffer', house: house as Entity, offer }),
    ),
  };
}
