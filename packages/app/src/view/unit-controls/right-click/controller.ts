import type { UiCue } from '@open-northland/audio';
import type { ElevationField } from '@open-northland/render';
import { entityById } from '@open-northland/sim';
import type { Tile } from '@open-northland/world-view/picking';
import type { ClickHits } from '../click-hits.js';
import type { UnitOrderController } from '../orders/controller.js';
import type { StillOrdered } from '../orders/pending-ground.js';
import type { VehicleOrderController } from '../orders/vehicle.js';
import type { PointHitTargets, UnitTargets } from '../unit-targets.js';
import {
  type RightClickContext,
  type RightClickHit,
  type RightClickMods,
  rightClickHitAt,
  rightClickMods,
} from './context.js';
import {
  type BoardOrOrdersPlan,
  type RightClickInput,
  type RightClickOrders,
  resolveBoardOrOrders,
  resolveGroundPress,
  resolveRightClick,
  resolveRightClickOrders,
} from './press.js';
import { drivenVehicle, resolveVehicleRightClick } from './vehicles.js';

interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

/** A right press as it landed. A fallback that runs once the sim's answer arrives resolves the press
 *  again at its world point for its selection, less the units a newer order took, however far the camera
 *  or the live selection moved meanwhile. */
interface Press {
  readonly event: MouseEvent;
  readonly world: WorldPoint;
  readonly selected: ReadonlySet<number>;
  readonly mods: RightClickMods;
}

export interface RightClickDeps {
  readonly context: () => RightClickContext;
  readonly selected: () => ReadonlySet<number>;
  readonly targets: Pick<UnitTargets, 'ownedSettlersIn'> & PointHitTargets;
  readonly elevation?: ElevationField | undefined;
  readonly clickHits: Pick<ClickHits, 'doorMarkerAt' | 'settlerProxyAt'>;
  /** The order controllers read {@link RightClickController.selected}, so they are built after this one
   *  and read as a press lands. */
  readonly orders: () => Pick<
    UnitOrderController,
    'issueWorkFlagAt' | 'issueRallyPoint' | 'issueSettlerPlan' | 'issueRiderPlan'
  >;
  readonly vehicleOrders: () => Pick<
    VehicleOrderController,
    'issueShipPin' | 'issueAttachPlan' | 'issueVehiclePlan'
  >;
  readonly onOrderLimit: () => void;
  /** Selects the settler a marker stands for and opens its ring at the press. */
  readonly openSettler: (settler: number, event: MouseEvent) => void;
  /** The GUI click of a press that selects or opens a ring, and the one of an order. */
  readonly cue: (cue: UiCue) => void;
  readonly orderCue: (cue: UiCue) => void;
}

export interface RightClickController {
  /** Whom the order controllers command: the selection, or a press's own while its fallback runs. */
  selected(): ReadonlySet<number>;
  /** What a right press at `world` resolves from, for the selection as it stands: the press executes the
   *  plan and the label beside the cursor names it. `hit` is what `world` lies on. */
  inputAt(world: WorldPoint, hit: RightClickHit, mods: RightClickMods, workFlag: boolean): RightClickInput;
  /** Resolves and issues a right press on the world view. `workFlag` tells the work-flag chord. */
  press(event: MouseEvent, world: WorldPoint, workFlag: boolean): void;
  /** Resolves and issues a right press that names the node `tile` and nothing drawn there; true when it
   *  ordered anyone. */
  pressGround(event: MouseEvent, tile: Tile, workFlag: boolean): boolean;
}

export function createRightClickController(deps: RightClickDeps): RightClickController {
  /** While a fallback runs, the order controllers read its press's selection. */
  let replaying: Press | null = null;
  /** Whether the press still stands for `id`: a newer order may have taken it or the vehicle it drives. */
  const stillPressed = (id: number, current: StillOrdered): boolean => {
    const { snapshot } = deps.context();
    const e = entityById(snapshot, id);
    const vehicle = e === undefined ? undefined : drivenVehicle(snapshot, e);
    return current(id) && (vehicle === undefined || current(vehicle));
  };
  const replayed =
    (press: Press, run: (press: Press) => unknown) =>
    (current: StillOrdered): void => {
      const outer = replaying;
      replaying = {
        ...press,
        selected: new Set([...press.selected].filter((id) => stillPressed(id, current))),
      };
      try {
        run(replaying);
      } finally {
        replaying = outer;
      }
    };

  /** What the frame now drawn shows at the press's world point, for its selection: read as the press
   *  lands, and again as a fallback runs. */
  const pressInput = ({ world, selected, mods }: Omit<Press, 'event'>, hit = hitAt(world)) => ({
    hit,
    selected,
    settlers: deps.targets.ownedSettlersIn(selected),
    mods,
  });
  const hitAt = (world: WorldPoint): RightClickHit => rightClickHitAt(deps.targets, world, deps.elevation);

  const markerSettlerAt = (world: WorldPoint): number | null => {
    const proxy = deps.clickHits.settlerProxyAt(world.x, world.y);
    return proxy === null || proxy.covered ? null : proxy.ref;
  };

  const inputAt = (
    world: WorldPoint,
    hit: RightClickHit,
    mods: RightClickMods,
    workFlag: boolean,
  ): RightClickInput => ({
    ...pressInput({ world, selected: deps.selected(), mods }, hit),
    doorMarker: deps.clickHits.doorMarkerAt(world.x, world.y),
    markerSettler: markerSettlerAt(world),
    workFlag,
  });

  /** Settlers and vehicles selected together both take the click. */
  const issueOrders = (plan: RightClickOrders, press: Press): boolean => {
    const vehicleOrders = deps.vehicleOrders();
    const { queued } = press.mods;
    const driveInstead = (rest: Press): boolean => {
      const { selected, hit, mods } = pressInput(rest);
      return vehicleOrders.issueVehiclePlan(
        resolveVehicleRightClick(deps.context(), selected, hit, mods),
        queued,
      );
    };
    const settlersTook = deps.orders().issueSettlerPlan(plan.settlers, press.event);
    // A trader riding its cart takes a house onto its route instead of driving the cart there.
    const vehiclesTook =
      deps.orders().issueRiderPlan(plan.riders, replayed(press, driveInstead)) ||
      vehicleOrders.issueVehiclePlan(plan.vehicles, queued);
    return settlersTook || vehiclesTook;
  };

  /** Settlers the vehicle under the cursor refuses take the usual right-click once it answered. */
  const issueBoardOrOrders = (plan: BoardOrOrdersPlan, press: Press): boolean => {
    if (plan.kind === 'orders') return issueOrders(plan, press);
    const usual = (rest: Press): boolean =>
      issueOrders(resolveRightClickOrders(deps.context(), pressInput(rest), plan.onBuilding), rest);
    return (
      deps.vehicleOrders().issueAttachPlan(plan.attach, press.mods.queued, replayed(press, usual)) ||
      usual(press)
    );
  };

  /** The click executes the plan it resolved, so a hover reading the same plan names what it does. */
  const press = (event: MouseEvent, world: WorldPoint, workFlag: boolean): void => {
    const mods = rightClickMods(event);
    const input = inputAt(world, hitAt(world), mods, workFlag);
    const landed: Press = { event, world, selected: new Set(input.selected), mods };
    const plan = resolveRightClick(deps.context(), input);
    const confirm = (): void => deps.orderCue('confirm');
    switch (plan.kind) {
      case 'workFlag':
        if (deps.orders().issueWorkFlagAt(plan.tile, plan.goodType, plan.units)) confirm();
        return;
      case 'markerSettler':
        deps.openSettler(plan.settler, event);
        deps.cue('confirm');
        return;
      case 'rallyPoint':
        deps.orders().issueRallyPoint(plan.building, plan.tile);
        confirm();
        return;
      case 'orderLimit':
        deps.onOrderLimit();
        return;
      case 'pinShip': {
        // The pin waits on the sim with no cue yet: the sim's answer or the click it hands on plays one.
        const refused = replayed(landed, (rest) => {
          const fallback = resolveBoardOrOrders(deps.context(), pressInput(rest), plan.onBuilding);
          if (issueBoardOrOrders(fallback, rest)) confirm();
        });
        deps.vehicleOrders().issueShipPin(plan.pin, confirm, refused);
        return;
      }
      case 'attach':
        if (issueBoardOrOrders(plan, landed)) confirm();
        return;
      case 'orders': {
        const { kind } = plan.settlers;
        const opensRing = kind === 'select' || kind === 'groupRing';
        if (issueOrders(plan, landed)) (opensRing ? deps.cue : deps.orderCue)('confirm');
      }
    }
  };

  const pressGround = (event: MouseEvent, tile: Tile, workFlag: boolean): boolean => {
    const selected = deps.selected();
    const settlers = deps.targets.ownedSettlersIn(selected);
    const mods = rightClickMods(event);
    const plan = resolveGroundPress(deps.context(), { selected, settlers, mods, workFlag, tile });
    if (plan.kind === 'workFlag') return deps.orders().issueWorkFlagAt(plan.tile, plan.goodType, plan.units);
    const walked = deps.orders().issueSettlerPlan(plan.settlers, event);
    const drove = deps.vehicleOrders().issueVehiclePlan(plan.vehicles, mods.queued);
    return walked || drove;
  };

  return { selected: () => replaying?.selected ?? deps.selected(), inputAt, press, pressGround };
}
