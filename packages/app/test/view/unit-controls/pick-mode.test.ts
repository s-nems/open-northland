import type { UiCue } from '@open-northland/audio';
import { VEHICLE_HANDCART, VEHICLE_SHIP_SMALL } from '@open-northland/content/catalog/ids/index';
import { halfCellToScreen } from '@open-northland/render';
import { type Command, fx, type WorldSnapshot } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createAnsweredOrders } from '../../../src/view/unit-controls/orders/answered.js';
import { createUnitOrderController } from '../../../src/view/unit-controls/orders/controller.js';
import type { VehicleOrderController } from '../../../src/view/unit-controls/orders/vehicle.js';
import { createPickModeController, type PickModeDeps } from '../../../src/view/unit-controls/pick-mode.js';
import type { DockLanding } from '../../../src/view/unit-controls/right-click/context.js';
import type { ShipPinPlan } from '../../../src/view/unit-controls/right-click/vehicles.js';
import { createUnitSelection } from '../../../src/view/unit-controls/selection.js';
import { NO_TARGETS } from '../../support/pick-mode.js';
import { STILL_CAMERA } from '../../support/still-camera.js';

/** An armed pick's aim names what its press does at the point: the label reads the aim, the press
 *  orders by the same lookups. */

const SOLDIER = 1;
const FOE = 30;
const DEER = 40;
const SHIP = 50;
const CART = 51;
const HOUSE = 60;
/** The client point every press and aim names; a target drawn there is under the cursor. */
const AT = 10;
const SPOT = { col: 3, row: 5 };
const MAP_SIZE = { width: 16, height: 16 };

const WORLD: WorldSnapshot = snapshotOf([
  {
    id: SOLDIER,
    components: { Settler: { jobType: null }, Position: { x: fx.fromInt(2), y: fx.fromInt(2) } },
  },
  { id: SHIP, components: { Vehicle: { vehicleType: VEHICLE_SHIP_SMALL } } },
  { id: CART, components: { Vehicle: { vehicleType: VEHICLE_HANDCART } } },
]);
const drawnHere = (ref: number, kind: NonNullable<Pickable['kind']>): Pickable => ({
  ref,
  x: AT,
  y: AT,
  kind,
});

function harness(
  lanes: { enemies?: Pickable[]; wildlife?: Pickable[]; vehicles?: Pickable[]; buildings?: Pickable[] } = {},
  vehicleOrders: Partial<VehicleOrderController> = {},
  answers: Pick<
    PickModeDeps,
    | 'signpostAnswerAt'
    | 'tradeHouseAttachAnswer'
    | 'vehicleAttachAnswer'
    | 'askAttachTradeHouse'
    | 'tradeShipPinAnswer'
    | 'cue'
  > = {},
) {
  const issued: Command[] = [];
  const selection = createUnitSelection(() => true);
  selection.apply([SOLDIER], false);
  const targets = {
    ...NO_TARGETS,
    enemies: () => lanes.enemies ?? [],
    wildlife: () => lanes.wildlife ?? [],
    owned: () => lanes.vehicles ?? [],
    buildings: () => lanes.buildings ?? [],
    ownedSettlersIn: () => [{ ref: SOLDIER, ...halfCellToScreen(4, 4) }],
  };
  const toWorld = (clientX: number, clientY: number) => ({ x: clientX, y: clientY });
  const orders = createUnitOrderController({
    answered: createAnsweredOrders(),
    camera: STILL_CAMERA,
    selected: selection.ids,
    targets,
    snapshot: () => WORLD,
    content: sandboxContent(),
    mapSize: MAP_SIZE,
    toWorld,
    enqueue: (command) => issued.push(command),
    selectOwnSettler: () => {},
    openActions: () => {},
  });
  const pickMode = createPickModeController({
    answered: createAnsweredOrders(),
    snapshot: () => WORLD,
    targets,
    content: sandboxContent(),
    mapSize: MAP_SIZE,
    toWorld,
    nodeAt: () => SPOT,
    enqueue: (command) => issued.push(command),
    orders: () => orders,
    vehicleOrders: () => vehicleOrders as VehicleOrderController,
    setArmedCursor: () => {},
    ...answers,
  });
  const press = () => pickMode.handleMouseDown({ clientX: AT, clientY: AT, button: 0 } as MouseEvent);
  return { pickMode, issued, press, aim: (landing: DockLanding = 'none') => pickMode.aimAt(AT, AT, landing) };
}

describe('an armed pick aims as its press orders', () => {
  it('names an attack-move over open ground as the march the press orders', () => {
    const h = harness();
    h.pickMode.arm({ kind: 'attack-move', units: [SOLDIER], vehicles: [] });
    expect(h.aim()).toEqual({ kind: 'attackMove' });
    expect(h.press()).toBe('ordered');
    expect(h.issued).toMatchObject([{ kind: 'attackMoveUnit', entity: SOLDIER }]);
  });

  it('marches an attack-move pressed on an enemy, as its aim names it', () => {
    const h = harness({ enemies: [drawnHere(FOE, 'settler')] });
    h.pickMode.arm({ kind: 'attack-move', units: [SOLDIER], vehicles: [] });
    expect(h.aim()).toEqual({ kind: 'attackMove' });
    expect(h.press()).toBe('ordered');
    expect(h.issued).toMatchObject([{ kind: 'attackMoveUnit', entity: SOLDIER }]);
  });

  it('names a wild animal under an attack-move as the creature it strikes', () => {
    const h = harness({ wildlife: [drawnHere(DEER, 'settler')] });
    h.pickMode.arm({ kind: 'attack-move', units: [SOLDIER], vehicles: [] });
    expect(h.aim()).toEqual({ kind: 'strike', target: DEER, creature: true });
  });

  it('aims a strike pick at nothing where no enemy of its kind stands, as its press misses', () => {
    const h = harness({ enemies: [drawnHere(FOE, 'vehicle')] });
    h.pickMode.arm({ kind: 'attack-settler', units: [SOLDIER] });
    expect(h.aim()).toBeNull();
    expect(h.press()).toBe('missed');
  });

  it('refuses a signpost where the rule turns the spot down, and nothing while disarmed', () => {
    const asked: { col: number; row: number }[] = [];
    const h = harness(
      {},
      {},
      {
        signpostAnswerAt: (col, row) => {
          asked.push({ col, row });
          return false;
        },
      },
    );
    expect(h.aim()).toBeNull();
    h.pickMode.arm({ kind: 'signpost', scout: SOLDIER });
    expect(h.aim()).toEqual({ kind: 'signpost', fits: false });
    expect(asked).toEqual([SPOT]);
  });

  it('offers the press whose rule has not answered yet, since the press still asks it', () => {
    const unanswered = () => undefined;
    const h = harness(
      { vehicles: [drawnHere(CART, 'vehicle')], buildings: [drawnHere(HOUSE, 'building')] },
      {},
      {
        signpostAnswerAt: unanswered,
        tradeHouseAttachAnswer: unanswered,
        vehicleAttachAnswer: unanswered,
        askAttachTradeHouse: async () => true,
      },
    );
    h.pickMode.arm({ kind: 'signpost', scout: SOLDIER });
    expect(h.aim()).toEqual({ kind: 'signpost', fits: true });
    h.pickMode.arm({ kind: 'trade-house', units: [SOLDIER] });
    expect(h.aim()).toMatchObject({ kind: 'building', building: HOUSE, fits: true });
    h.pickMode.arm({ kind: 'vehicle', settler: SOLDIER });
    expect(h.aim()).toEqual({ kind: 'board', fits: true });
  });

  it('refuses a trade stop and a seat once every answer turned them down', () => {
    const refused = () => false;
    const h = harness(
      { vehicles: [drawnHere(CART, 'vehicle')], buildings: [drawnHere(HOUSE, 'building')] },
      {},
      {
        tradeHouseAttachAnswer: refused,
        vehicleAttachAnswer: refused,
        askAttachTradeHouse: async () => false,
      },
    );
    h.pickMode.arm({ kind: 'trade-house', units: [SOLDIER] });
    expect(h.aim()).toMatchObject({ kind: 'building', building: HOUSE, fits: false });
    h.pickMode.arm({ kind: 'vehicle', settler: SOLDIER });
    expect(h.aim()).toEqual({ kind: 'board', fits: false });
  });

  it('refuses a deck load onto a ship the vehicle rule turns down', () => {
    const h = harness({ vehicles: [drawnHere(CART, 'vehicle')] }, { loadsInto: () => false });
    h.pickMode.arm({ kind: 'vehicle-deck', vehicle: SHIP });
    expect(h.aim()).toEqual({ kind: 'loadAboard', fits: false });
  });

  it('pins the ship under the press through the vehicle order, with its cue for each verdict', () => {
    for (const [admits, cue] of [
      [true, 'confirm'],
      [false, 'fail'],
    ] as const) {
      const cues: UiCue[] = [];
      const pins: ShipPinPlan[] = [];
      const h = harness(
        { vehicles: [drawnHere(SHIP, 'vehicle')] },
        {
          issueShipPin: (plan, onSet, onRefused) => {
            pins.push(plan);
            (admits ? onSet : onRefused)();
          },
        },
        { tradeShipPinAnswer: () => admits, cue: (played) => cues.push(played) },
      );
      h.pickMode.arm({ kind: 'trade-ship', trader: SOLDIER });
      expect(h.aim()).toEqual({ kind: 'pinShip', fits: admits });
      expect(h.press()).toBe('pending');
      expect(pins).toEqual([{ trader: SOLDIER, ship: SHIP, unpins: false }]);
      expect(cues).toEqual([cue]);
    }
  });

  it('judges the ship under a trade-ship press, not a cart drawn over it', () => {
    for (const vehicles of [
      [drawnHere(SHIP, 'vehicle'), drawnHere(CART, 'vehicle')],
      [drawnHere(CART, 'vehicle'), drawnHere(SHIP, 'vehicle')],
    ]) {
      const ships: number[] = [];
      const h = harness({ vehicles }, { issueShipPin: (plan) => ships.push(plan.ship) });
      h.pickMode.arm({ kind: 'trade-ship', trader: SOLDIER });
      expect(h.press()).toBe('pending');
      expect(ships).toEqual([SHIP]);
    }
  });

  it('misses and disarms where no ship lies under the trade-ship pick', () => {
    const h = harness({ vehicles: [drawnHere(CART, 'vehicle')] });
    h.pickMode.arm({ kind: 'trade-ship', trader: SOLDIER });
    expect(h.aim()).toBeNull();
    expect(h.press()).toBe('missed');
    expect(h.pickMode.isArmed()).toBe(false);
  });

  it('carries the landing of a dock aimed with a modifier held where a berth fits', () => {
    const h = harness(
      {},
      { previewBerths: () => [{ vehicle: SHIP, col: 1, row: 1, dock: { col: 1, row: 0 } }] },
    );
    h.pickMode.arm({ kind: 'vehicle-dock', vehicles: [SHIP] });
    expect(h.aim('everyone')).toEqual({ kind: 'dock', fits: true, landing: 'everyone' });
  });
});
