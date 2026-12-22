import type { UiCue } from '@open-northland/audio';
import { VEHICLE_SHIP_SMALL } from '@open-northland/content/catalog/ids/index';
import { halfCellToScreen } from '@open-northland/render';
import { type Command, fx, type PlayerCommand, type WorldSnapshot } from '@open-northland/sim';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import type { MooringRule } from '../../../../src/view/unit-controls/orders/berths.js';
import { createUnitOrderController } from '../../../../src/view/unit-controls/orders/controller.js';
import {
  createOverviewOrders,
  type OverviewPress,
} from '../../../../src/view/unit-controls/orders/overview.js';
import { createVehicleOrderController } from '../../../../src/view/unit-controls/orders/vehicle.js';
import {
  createPickModeController,
  type PickModeController,
} from '../../../../src/view/unit-controls/pick-mode.js';
import { createRightClickController } from '../../../../src/view/unit-controls/right-click/controller.js';
import { createUnitSelection } from '../../../../src/view/unit-controls/selection.js';
import type { UnitTargets } from '../../../../src/view/unit-controls/unit-targets.js';
import { withPointHits } from '../../../support/point-hits.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/**
 * Orders named on the map overview: the minimap hands over the world spot its pixel depicts, and that
 * spot must reach the sim as the same command a click on the world view would issue at that node.
 */

const SCOUT = { id: 1, col: 2, row: 4 };
/** A second settler, selected beside the scout only where a test says so. */
const MATE = { id: 2, col: 4, row: 4 };
const MAP_SIZE = { width: 16, height: 16 };
/** The middle mouse button, which drags the view. */
const MIDDLE = 1;
/** A far node the camera is nowhere near - the case the overview exists for. */
const FAR_NODE = { hx: 25, hy: 27 };

const SHIPS = [10, 11] as const;

const WORLD: WorldSnapshot = snapshotOf([
  ...[SCOUT, MATE].map(
    (unit): Ent => ({
      id: unit.id,
      components: {
        Settler: { jobType: null },
        Position: { x: fx.fromInt(unit.col), y: fx.fromInt(unit.row) },
      },
    }),
  ),
  ...SHIPS.map(
    (id, i): Ent => ({
      id,
      components: {
        Vehicle: {
          vehicleType: VEHICLE_SHIP_SMALL,
          tribe: 1,
          moored: false,
          passengers: [],
          vehicles: [],
          carrier: null,
        },
        Owner: { player: HUMAN_PLAYER },
        Position: { x: fx.fromInt(4 + 6 * i), y: fx.fromInt(2) },
      },
    }),
  ),
]);

/** A rule by which a ship moors anywhere on the shore row and lies in the water above it. */
const SHORE_ROW = FAR_NODE.hy;
const SHORE: MooringRule = {
  key: 'shore',
  moors: (_col, row) => row === SHORE_ROW,
  docks: (_col, row) => row < SHORE_ROW,
  landOf: () => 0,
};

/** Nothing is pickable, so every press resolves to open ground. */
const targets: UnitTargets = {
  owned: () => [],
  buildings: () => [],
  enemies: () => [],
  flags: () => [],
  signposts: () => [],
  chests: () => [],
  goods: () => [],
  resources: () => [],
  wildlife: () => [],
  claimableLivestock: () => [],
  ownedSettlersIn: (refs) =>
    [SCOUT, MATE]
      .filter((unit) => refs.has(unit.id))
      .map((unit) => ({ ref: unit.id, ...halfCellToScreen(unit.col * 2, unit.row * 2) })),
};

/** A press on the overview pixel that depicts `node`; the overview plots the map flat. */
const pressOn = (
  press: OverviewPress,
  node: { hx: number; hy: number },
  event: Partial<MouseEvent> & { button: number },
): boolean => {
  const spot = halfCellToScreen(node.hx, node.hy);
  return press(spot.x, spot.y, event as MouseEvent);
};

function harness(
  workFlagBinding = DEFAULT_KEY_BINDINGS.workFlagOrder,
  wildlife: UnitTargets['wildlife'] = () => [],
): {
  press: OverviewPress;
  pickMode: PickModeController;
  issued: Command[];
  cues: UiCue[];
  selection: ReturnType<typeof createUnitSelection>;
} {
  const issued: Command[] = [];
  const cues: UiCue[] = [];
  const selection = createUnitSelection(() => true);
  selection.apply([SCOUT.id], false);
  const viewer = fixedViewerSeat(HUMAN_PLAYER);
  const shared = {
    answered: createAnsweredOrders(),
    snapshot: () => WORLD,
    targets: withPointHits({ ...targets, wildlife }),
    content: sandboxContent(),
    mapSize: MAP_SIZE,
    toWorld: (clientX: number, clientY: number) => ({ x: clientX, y: clientY }),
    enqueue: (command: PlayerCommand) => issued.push(command),
  };
  const rightClick = createRightClickController({
    context: () => ({
      snapshot: WORLD,
      content: shared.content,
      viewer,
      asks: {
        tradeHouse: false,
        equip: false,
        mooring: true,
        attach: false,
        formation: false,
        pinShip: false,
      },
    }),
    selected: selection.ids,
    targets: shared.targets,
    clickHits: { doorMarkerAt: () => null, settlerProxyAt: () => null },
    orders: () => orders,
    vehicleOrders: () => vehicleOrders,
    onOrderLimit: () => {},
    openSettler: () => {},
    cue: () => {},
    orderCue: (cue) => cues.push(cue),
  });
  const orders = createUnitOrderController({
    ...shared,
    camera: STILL_CAMERA,
    selected: rightClick.selected,
    selectOwnSettler: () => {},
    openActions: () => {},
  });
  const vehicleOrders = createVehicleOrderController({
    ...shared,
    selected: rightClick.selected,
    viewer,
    askMooring: () => Promise.resolve(SHORE),
  });
  const pickMode = createPickModeController({
    ...shared,
    askPlaceSignpostAt: async () => true,
    cue: (cue) => cues.push(cue),
    nodeAt: () => ({ col: 0, row: 0 }),
    orders: () => orders,
    vehicleOrders: () => {
      throw new Error('no vehicle order controller in this test');
    },
    setArmedCursor: () => {},
  });
  const press = createOverviewOrders({
    pickMode,
    rightClick,
    orders: () => orders,
    workFlagBinding: () => workFlagBinding,
    cue: (cue) => {
      cues.push(cue);
    },
  });
  return { press, pickMode, issued, cues, selection };
}

describe('orders named on the map overview', () => {
  it('walks the selection to the node the pressed overview spot depicts', () => {
    const { press, issued } = harness();

    expect(pressOn(press, FAR_NODE, { button: 2 })).toBe(true);

    expect(issued).toEqual([{ kind: 'moveUnit', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
  });

  it('queues the walk behind the current order on a Shift press', () => {
    const { press, issued } = harness();

    pressOn(press, FAR_NODE, { button: 2, shiftKey: true });

    expect(issued).toEqual([
      { kind: 'moveUnit', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy, queued: true },
    ]);
  });

  it('plants a work flag there on the same modifier the world view uses', () => {
    const { press, issued } = harness();

    pressOn(press, FAR_NODE, { button: 2, ctrlKey: true });

    expect(issued).toEqual([{ kind: 'setWorkFlag', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
  });

  it('docks each of a fleet at the pressed shore, and lands the crews the modifier names', async () => {
    const landing = async (modifier: Partial<MouseEvent>): Promise<Command[]> => {
      const { press, issued, selection } = harness();
      selection.apply(SHIPS, false);
      expect(pressOn(press, FAR_NODE, { button: 2, ...modifier })).toBe(true);
      await vi.waitFor(() => expect(issued.length).toBeGreaterThan(0));
      return issued;
    };
    const kindsByShip = (commands: readonly Command[]) =>
      SHIPS.map((ship) =>
        commands.flatMap((command) =>
          'vehicle' in command && command.vehicle === ship ? [command.kind] : [],
        ),
      );
    const docked = await landing({});
    expect(kindsByShip(docked)).toEqual([['dockVehicle'], ['dockVehicle']]);
    const everyone = await landing({ altKey: true });
    expect(kindsByShip(everyone)).toEqual([
      ['dockVehicle', 'unloadPeople'],
      ['dockVehicle', 'unloadPeople'],
    ]);
    expect(everyone.some((command) => 'keepCommander' in command)).toBe(false);
    // The chord that plants a work flag lands all but the commanders of ships selected alone.
    const passengers = (await landing({ ctrlKey: true })).filter(
      (command) => command.kind === 'unloadPeople',
    );
    expect(passengers).toMatchObject([{ keepCommander: true }, { keepCommander: true }]);
  });

  it('resolves an armed attack-move without scrolling the view to the target', () => {
    const { press, pickMode, issued } = harness();
    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });

    expect(pressOn(press, FAR_NODE, { button: 0 })).toBe(true);

    expect(issued).toEqual([{ kind: 'attackMoveUnit', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
    expect(pickMode.isArmed()).toBe(false);
  });

  it('calls an armed mode off on the right button instead of ordering a walk', () => {
    const { press, pickMode, issued } = harness();
    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });

    expect(pressOn(press, FAR_NODE, { button: 2 })).toBe(true);

    expect(issued).toEqual([]);
    expect(pickMode.isArmed()).toBe(false);
  });

  it('leaves an armed mode for the middle-button drag of the overview', () => {
    const { press, pickMode, issued } = harness();
    pickMode.arm({ kind: 'workplace', units: [SCOUT.id] });

    expect(pressOn(press, FAR_NODE, { button: MIDDLE })).toBe(false);

    expect(issued).toEqual([]);
    expect(pickMode.isArmed()).toBe(true);
  });
});

describe('a world press on an armed pick mode', () => {
  const click = (button: number): MouseEvent => ({ clientX: 10, clientY: 10, button }) as MouseEvent;

  it('queues a Shift press of a walk, attack-move or signpost pick and keeps the mode armed', async () => {
    const { pickMode, issued } = harness();
    const shiftClick = { ...click(0), shiftKey: true } as MouseEvent;
    const modes = [
      { kind: 'destination', units: [SCOUT.id] },
      { kind: 'attack-move', units: [SCOUT.id], vehicles: [] },
      { kind: 'signpost', scout: SCOUT.id },
    ] as const;
    for (const mode of modes) {
      pickMode.arm(mode);
      expect(pickMode.handleMouseDown(shiftClick)).toBe(mode.kind === 'signpost' ? 'pending' : 'ordered');
      await Promise.resolve();
      await Promise.resolve();
      expect(pickMode.armed()).toEqual(mode);
    }
    expect(issued).toEqual([
      { kind: 'moveUnit', entity: SCOUT.id, x: 0, y: 0, queued: true },
      { kind: 'attackMoveUnit', entity: SCOUT.id, x: 0, y: 0, queued: true },
      { kind: 'placeSignpost', entity: SCOUT.id, x: 0, y: 0, queued: true },
    ]);

    pickMode.arm({ kind: 'work-area', units: [SCOUT.id] });
    expect(pickMode.handleMouseDown(shiftClick)).toBe('ordered');
    expect(pickMode.isArmed()).toBe(false); // a work flag has nothing to queue behind
  });

  it('assaults a wild animal an attack-move is pressed on instead of marching past it', () => {
    const DEER = 40;
    const { pickMode, issued } = harness(DEFAULT_KEY_BINDINGS.workFlagOrder, () => [
      { ref: DEER, x: 10, y: 10, kind: 'settler' },
    ]);
    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    expect(pickMode.handleMouseDown(click(0))).toBe('ordered');
    expect(issued).toEqual([{ kind: 'attackUnit', entity: SCOUT.id, target: DEER, assault: true }]);
  });
});
