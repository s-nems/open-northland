import type { UiCue } from '@open-northland/audio';
import { halfCellToScreen } from '@open-northland/render';
import { type Command, fx, type WorldSnapshot } from '@open-northland/sim';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import { createUnitOrderController } from '../../../../src/view/unit-controls/orders/controller.js';
import {
  createOverviewOrders,
  type OverviewPress,
} from '../../../../src/view/unit-controls/orders/overview.js';
import type { VehicleOrderController } from '../../../../src/view/unit-controls/orders/vehicle.js';
import {
  createPickModeController,
  type PickModeController,
} from '../../../../src/view/unit-controls/pick-mode.js';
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

const WORLD: WorldSnapshot = snapshotOf(
  [SCOUT, MATE].map(
    (unit): Ent => ({
      id: unit.id,
      components: {
        Settler: { jobType: null },
        Position: { x: fx.fromInt(unit.col), y: fx.fromInt(unit.row) },
      },
    }),
  ),
);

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

/** The selection's vehicles as the overview sees them: none, unless a test drives one. */
type OverviewVehicles = Pick<VehicleOrderController, 'issueDriveTo' | 'selectedOwnVehicles'>;
const NO_VEHICLES: OverviewVehicles = { issueDriveTo: () => false, selectedOwnVehicles: () => [] };

function harness(
  workFlagBinding = DEFAULT_KEY_BINDINGS.workFlagOrder,
  wildlife: UnitTargets['wildlife'] = () => [],
  vehicles: OverviewVehicles = NO_VEHICLES,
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
  const orders = createUnitOrderController({
    answered: createAnsweredOrders(),
    camera: STILL_CAMERA,
    selected: selection.ids,
    targets: withPointHits({ ...targets, wildlife }),
    snapshot: () => WORLD,
    content: sandboxContent(),
    mapSize: MAP_SIZE,
    toWorld: (clientX, clientY) => ({ x: clientX, y: clientY }),
    enqueue: (command) => issued.push(command),
    selectOwnSettler: () => {},
    openActions: () => {},
  });
  const pickMode = createPickModeController({
    askPlaceSignpostAt: async () => true,
    cue: (cue) => cues.push(cue),
    answered: createAnsweredOrders(),
    snapshot: () => WORLD,
    targets: withPointHits({ ...targets, wildlife }),
    content: sandboxContent(),
    mapSize: MAP_SIZE,
    toWorld: (clientX, clientY) => ({ x: clientX, y: clientY }),
    nodeAt: () => ({ col: 0, row: 0 }),
    enqueue: (command) => issued.push(command),
    orders: () => orders,
    vehicleOrders: () => {
      throw new Error('no vehicle order controller in this test');
    },
    setArmedCursor: () => {},
  });
  const press = createOverviewOrders({
    pickMode,
    orders: () => orders,
    vehicleOrders: () => vehicles,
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

  it('drives the selected vehicles there beside the settlers, queued on a Shift press', () => {
    const drives: { target: { col: number; row: number }; queued: boolean | undefined }[] = [];
    const cart = 7;
    const { press, issued, cues } = harness(DEFAULT_KEY_BINDINGS.workFlagOrder, () => [], {
      issueDriveTo: (target, queued) => {
        drives.push({ target, queued });
        return true;
      },
      selectedOwnVehicles: () => [cart],
    });

    expect(pressOn(press, FAR_NODE, { button: 2, shiftKey: true })).toBe(true);

    expect(drives).toEqual([{ target: { col: FAR_NODE.hx, row: FAR_NODE.hy }, queued: true }]);
    expect(issued).toEqual([
      { kind: 'moveUnit', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy, queued: true },
    ]);
    expect(cues).toEqual(['confirm']);
  });

  it('plants a work flag there on the same modifier the world view uses', () => {
    const { press, issued } = harness();

    pressOn(press, FAR_NODE, { button: 2, ctrlKey: true });

    expect(issued).toEqual([{ kind: 'setWorkFlag', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
  });

  it('uses the rebound mouse chord for a work flag', () => {
    const { press, issued } = harness('Shift+Mouse0');

    expect(pressOn(press, FAR_NODE, { button: 0, shiftKey: true })).toBe(true);
    expect(issued).toEqual([{ kind: 'setWorkFlag', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
  });

  it('resolves an armed attack-move without scrolling the view to the target', () => {
    const { press, pickMode, issued } = harness();
    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });

    expect(pressOn(press, FAR_NODE, { button: 0 })).toBe(true);

    expect(issued).toEqual([{ kind: 'attackMoveUnit', entity: SCOUT.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
    expect(pickMode.isArmed()).toBe(false);
  });

  it('orders only the selected settlers the armed order was allowed for', () => {
    const { press, pickMode, issued, selection } = harness();
    selection.apply([SCOUT.id, MATE.id], false);
    pickMode.arm({ kind: 'attack-move', units: [MATE.id], vehicles: [] });

    expect(pressOn(press, FAR_NODE, { button: 0 })).toBe(true);

    expect(issued).toEqual([{ kind: 'attackMoveUnit', entity: MATE.id, x: FAR_NODE.hx, y: FAR_NODE.hy }]);
  });

  it('leaves a mode that needs a picked building armed, so the press only scrolls the view', () => {
    const { press, pickMode, issued } = harness();
    pickMode.arm({ kind: 'workplace', units: [SCOUT.id] });

    expect(pressOn(press, FAR_NODE, { button: 0 })).toBe(false);

    expect(issued).toEqual([]);
    expect(pickMode.isArmed()).toBe(true);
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

  it('clicks confirm for an order that commanded someone, fail for a called-off pick, nothing otherwise', () => {
    const { press, pickMode, cues, selection } = harness();

    pressOn(press, FAR_NODE, { button: 2 }); // the scout walks
    expect(cues).toEqual(['confirm']);

    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    pressOn(press, FAR_NODE, { button: 0 }); // resolves the armed spot pick
    expect(cues).toEqual(['confirm', 'confirm']);

    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    pressOn(press, FAR_NODE, { button: 2 }); // called off
    expect(cues).toEqual(['confirm', 'confirm', 'fail']);

    pickMode.arm({ kind: 'workplace', units: [SCOUT.id] });
    pressOn(press, FAR_NODE, { button: 0 }); // stays armed: the press only scrolls the view
    expect(cues).toHaveLength(3);
    pickMode.cancel();

    selection.apply([], false);
    expect(pressOn(press, FAR_NODE, { button: 2 })).toBe(true); // the overview keeps the press...
    expect(cues).toHaveLength(3); // ...but nobody walked, so nothing clicks
  });
});

describe('a world press on an armed pick mode', () => {
  const click = (button: number): MouseEvent => ({ clientX: 10, clientY: 10, button }) as MouseEvent;

  it('reports an order, a miss, or a call-off, and nothing when no mode is armed', () => {
    const { pickMode, issued } = harness();
    expect(pickMode.handleMouseDown(click(0))).toBeNull();

    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    expect(pickMode.handleMouseDown(click(0))).toBe('ordered');
    expect(issued).toHaveLength(1);

    pickMode.arm({ kind: 'workplace', units: [SCOUT.id] });
    expect(pickMode.handleMouseDown(click(0))).toBe('missed'); // no building under the press
    expect(pickMode.isArmed()).toBe(false);

    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    expect(pickMode.handleMouseDown(click(2))).toBe('calledOff');
    expect(issued).toHaveLength(1);
  });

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

  it('ends a Shift chain when Shift is let go, but not a mode the player armed', () => {
    const { pickMode, issued } = harness();
    pickMode.arm({ kind: 'destination', units: [SCOUT.id] });
    pickMode.endShiftChain(); // Shift let go before any queued press
    expect(pickMode.isArmed()).toBe(true);

    pickMode.handleMouseDown({ ...click(0), shiftKey: true } as MouseEvent);
    expect(pickMode.isArmed()).toBe(true);
    pickMode.endShiftChain();
    expect(pickMode.isArmed()).toBe(false); // a plain press can no longer wipe the queue laid
    expect(issued).toEqual([{ kind: 'moveUnit', entity: SCOUT.id, x: 0, y: 0, queued: true }]);
  });

  it('queues the assault at a wild animal a Shift-pressed attack-move lands on, staying armed', () => {
    const DEER = 40;
    const { pickMode, issued } = harness(DEFAULT_KEY_BINDINGS.workFlagOrder, () => [
      { ref: DEER, x: 10, y: 10, kind: 'settler' },
    ]);
    pickMode.arm({ kind: 'attack-move', units: [SCOUT.id], vehicles: [] });
    expect(pickMode.handleMouseDown({ ...click(0), shiftKey: true } as MouseEvent)).toBe('ordered');
    expect(issued).toEqual([
      { kind: 'attackUnit', entity: SCOUT.id, target: DEER, queued: true, assault: true },
    ]);
    expect(pickMode.isArmed()).toBe(true);
  });

  it('queues a chain of Shift-pressed strikes in the attack-animal pick until Shift is let go', () => {
    const DEER = 40;
    const { pickMode, issued } = harness(DEFAULT_KEY_BINDINGS.workFlagOrder, () => [
      { ref: DEER, x: 10, y: 10, kind: 'settler' },
    ]);
    pickMode.arm({ kind: 'attack-animal', units: [SCOUT.id] });
    for (let i = 0; i < 2; i++)
      expect(pickMode.handleMouseDown({ ...click(0), shiftKey: true } as MouseEvent)).toBe('ordered');
    expect(issued).toEqual([
      { kind: 'attackUnit', entity: SCOUT.id, target: DEER, queued: true },
      { kind: 'attackUnit', entity: SCOUT.id, target: DEER, queued: true },
    ]);
    expect(pickMode.isArmed()).toBe(true);
    pickMode.endShiftChain();
    expect(pickMode.isArmed()).toBe(false);
  });

  it('keeps an armed mode through a middle-button drag scroll', () => {
    const { pickMode, issued } = harness();
    pickMode.arm({ kind: 'workplace', units: [SCOUT.id] });
    expect(pickMode.handleMouseDown(click(MIDDLE))).toBeNull();
    expect(pickMode.isArmed()).toBe(true);
    expect(issued).toEqual([]);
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
