import { VEHICLE_HANDCART } from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR, JOB_TRADER } from '@open-northland/content/catalog/jobs';
import { halfCellToScreen } from '@open-northland/render';
import { ONE, type PlayerCommand } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import { createUnitOrderController } from '../../../../src/view/unit-controls/orders/controller.js';
import { createPendingGroundOrders } from '../../../../src/view/unit-controls/orders/pending-ground.js';
import { createVehicleOrderController } from '../../../../src/view/unit-controls/orders/vehicle.js';
import { createRightClickController } from '../../../../src/view/unit-controls/right-click/controller.js';
import { NO_TARGETS } from '../../../support/pick-mode.js';
import { withPointHits } from '../../../support/point-hits.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/**
 * A right press the sim refuses falls back to its next order when the answer lands. A click that came
 * meanwhile is the newer order, so the fallback leaves the units it took alone.
 */

const TRADER = 1;
const COLLECTOR = 2;
const SECOND_COLLECTOR = 3;
const CART_TRADER = 4;
const CART = 10;
const FOREIGN_HOUSE = 20;

const HOUSE_NODE = { hx: 4, hy: 4 };
const CART_NODE = { hx: 12, hy: 4 };
const GROUND_NODE = { hx: 20, hy: 20 };

const CONTENT = sandboxContent();

const settler = (id: number, jobType: number, components: Record<string, unknown>): Ent => ({
  id,
  components: { Settler: { jobType }, Owner: { player: HUMAN_PLAYER }, ...components },
});
const STANDING = { Position: { x: ONE, y: ONE } };

const WORLD = snapshotOf([
  settler(TRADER, JOB_TRADER, STANDING),
  settler(COLLECTOR, JOB_COLLECTOR, STANDING),
  settler(SECOND_COLLECTOR, JOB_COLLECTOR, STANDING),
  settler(CART_TRADER, JOB_TRADER, { Rider: { vehicle: CART, boarding: false, leaving: null } }),
  {
    id: CART,
    components: {
      Vehicle: {
        vehicleType: VEHICLE_HANDCART,
        tribe: 1,
        moored: false,
        passengers: [{ entity: CART_TRADER, inside: true }],
        vehicles: [],
        carrier: null,
        hauler: null,
      },
      Owner: { player: HUMAN_PLAYER },
      Position: { x: 6 * ONE, y: 2 * ONE },
    },
  },
  {
    id: FOREIGN_HOUSE,
    components: { Building: { buildingType: 1 }, Owner: { player: 2 }, Position: { x: ONE, y: ONE } },
  },
]);

const drawnAt = (
  ref: number,
  kind: NonNullable<Pickable['kind']>,
  node: { hx: number; hy: number },
): Pickable => ({
  ref,
  kind,
  ...halfCellToScreen(node.hx, node.hy),
});

function harness() {
  const issued: PlayerCommand[] = [];
  /** Each question the clicks put to the sim, answered by hand. */
  const answers: ((admitted: boolean) => void)[] = [];
  const ask = (): Promise<boolean> => new Promise((resolve) => answers.push(resolve));
  let selection: ReadonlySet<number> = new Set();
  const pending = createPendingGroundOrders();
  const enqueue = (command: PlayerCommand): void => pending.submit(command, (sent) => issued.push(sent));
  const targets = withPointHits({
    ...NO_TARGETS,
    owned: (kind) => (kind === 'vehicle' ? [drawnAt(CART, 'vehicle', CART_NODE)] : []),
    buildings: () => [drawnAt(FOREIGN_HOUSE, 'building', HOUSE_NODE)],
    ownedSettlersIn: (refs) =>
      [TRADER, COLLECTOR, SECOND_COLLECTOR]
        .filter((ref) => refs.has(ref))
        .map((ref) => ({ ref, x: ref, y: 0 })),
  });
  const viewer = fixedViewerSeat(HUMAN_PLAYER);
  const rightClick = createRightClickController({
    context: () => ({
      snapshot: WORLD,
      content: CONTENT,
      viewer,
      asks: {
        tradeHouse: true,
        equip: false,
        mooring: false,
        attach: true,
        formation: false,
        pinShip: false,
      },
    }),
    selected: () => selection,
    targets,
    clickHits: { doorMarkerAt: () => null, settlerProxyAt: () => null },
    orders: () => orders,
    vehicleOrders: () => vehicleOrders,
    onOrderLimit: () => {},
    openSettler: () => {},
    cue: () => {},
    orderCue: () => {},
  });
  const shared = {
    answered: createAnsweredOrders(),
    selected: rightClick.selected,
    targets,
    snapshot: () => WORLD,
    content: CONTENT,
    mapSize: { width: 16, height: 16 },
    toWorld: (x: number, y: number) => ({ x, y }),
    enqueue,
    pendingGroundOrders: pending,
  };
  const orders = createUnitOrderController({
    ...shared,
    camera: STILL_CAMERA,
    selectOwnSettler: () => {},
    openActions: () => {},
    askAttachTradeHouse: ask,
  });
  const vehicleOrders = createVehicleOrderController({ ...shared, viewer, askAttachToVehicle: ask });
  return {
    issued,
    press: (selected: readonly number[], node: { hx: number; hy: number }): void => {
      selection = new Set(selected);
      const world = halfCellToScreen(node.hx, node.hy);
      rightClick.press({ button: 2, clientX: world.x, clientY: world.y } as MouseEvent, world, false);
    },
    refuseAll: async (): Promise<void> => {
      for (const answer of answers.splice(0)) answer(false);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

const walkTo = (entity: number, node: { hx: number; hy: number }) =>
  expect.objectContaining({ kind: 'moveUnit', entity, x: node.hx, y: node.hy });

describe('a right press the sim refuses', () => {
  it('walks the trader to the refused house, unless a newer order sent it elsewhere', async () => {
    const refused = harness();
    refused.press([TRADER], HOUSE_NODE);
    await refused.refuseAll();
    expect(refused.issued).toEqual([walkTo(TRADER, HOUSE_NODE)]);

    const overtaken = harness();
    overtaken.press([TRADER], HOUSE_NODE);
    overtaken.press([TRADER], GROUND_NODE);
    await overtaken.refuseAll();
    expect(overtaken.issued).toEqual([walkTo(TRADER, GROUND_NODE)]);
  });

  it('walks the settlers a vehicle refused, less those a newer order took', async () => {
    const h = harness();
    h.press([COLLECTOR, SECOND_COLLECTOR], CART_NODE);
    h.press([SECOND_COLLECTOR], GROUND_NODE);
    await h.refuseAll();
    expect(h.issued).toEqual([walkTo(SECOND_COLLECTOR, GROUND_NODE), walkTo(COLLECTOR, CART_NODE)]);
  });

  it("drives the cart to the house its trader's route refused, unless a newer order drove it off", async () => {
    const drive = (node: { hx: number; hy: number }) => ({
      kind: 'moveVehicle',
      vehicle: CART,
      x: node.hx,
      y: node.hy,
    });
    const refused = harness();
    refused.press([CART], HOUSE_NODE);
    await refused.refuseAll();
    expect(refused.issued).toEqual([drive(HOUSE_NODE)]);

    // The trader aboard stands for his cart, alone or picked with it.
    for (const selection of [[CART], [CART_TRADER], [CART, CART_TRADER]]) {
      const overtaken = harness();
      overtaken.press(selection, HOUSE_NODE);
      overtaken.press(selection, GROUND_NODE);
      await overtaken.refuseAll();
      expect(overtaken.issued).toEqual([drive(GROUND_NODE)]);
    }
  });
});
