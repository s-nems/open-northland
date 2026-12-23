import { VEHICLE_CATAPULT } from '@open-northland/content/catalog/ids/index';
import { halfCellToScreen } from '@open-northland/render';
import { fx, MAX_UNIT_ORDER_MEMBERS, type PlayerCommand } from '@open-northland/sim';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import { createUnitOrderController } from '../../../../src/view/unit-controls/orders/controller.js';
import { createOverviewOrders } from '../../../../src/view/unit-controls/orders/overview.js';
import { issueRingCommand } from '../../../../src/view/unit-controls/orders/ring-commands.js';
import { createVehicleOrderController } from '../../../../src/view/unit-controls/orders/vehicle.js';
import { createPickModeController } from '../../../../src/view/unit-controls/pick-mode.js';
import { withPointHits } from '../../../support/point-hits.js';
import { rightClickSettlers, rightClickVehicles } from '../../../support/right-click.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/** Built once: every harness only reads it. */
const CONTENT = sandboxContent();

const COUNT = 60;
const TARGET = { col: 150, row: 80 };
const POINT = halfCellToScreen(TARGET.col, TARGET.row);
const ENEMY = 5000;

/** `commanded`: the first settler commands the first vehicle, standing beside it. */
function harness(enemy = false, count = COUNT, posted = false, vehicleCount = 0, commanded = false) {
  const units = Array.from({ length: count }, (_, i) => ({
    ref: i + 1,
    ...halfCellToScreen(2 + 2 * (i % 40), 2 + 2 * Math.floor(i / 40)),
  }));
  const vehicles = Array.from({ length: vehicleCount }, (_, i) => ({
    id: 100000 + i,
    components: {
      Vehicle: {
        vehicleType: VEHICLE_CATAPULT,
        tribe: 1,
        carrier: null,
        passengers: commanded && i === 0 ? [{ entity: 1, inside: false }] : [],
      },
      Owner: { player: 0 },
      Position: { x: fx.fromInt(1), y: fx.fromInt(1) },
    },
  }));
  const snapshot = snapshotOf([
    ...units.map((unit, i) => ({
      id: unit.ref,
      components: {
        Settler: { jobType: posted ? 1 : 31 },
        Owner: { player: 0 },
        ...(commanded && i === 0 ? { Rider: { vehicle: 100000, boarding: true, leaving: null } } : {}),
        ...(posted ? { JobAssignment: { workplace: 9000 } } : {}),
        Position: { x: fx.fromInt(1 + (i % 40)), y: fx.fromInt(1 + Math.floor(i / 40)) },
      },
    })),
    ...vehicles,
  ]);
  const selected = new Set([...units.map((unit) => unit.ref), ...vehicles.map((vehicle) => vehicle.id)]);
  const issued: PlayerCommand[] = [];
  const limited: number[] = [];
  const marked: unknown[] = [];
  const cues: string[] = [];
  const targets = withPointHits({
    owned: () => [],
    buildings: () => [],
    flags: () => [],
    signposts: () => [],
    chests: () => [],
    goods: () => [],
    resources: () => [],
    wildlife: () => [],
    claimableLivestock: () => [],
    enemies: () => (enemy ? [{ ref: ENEMY, ...POINT, kind: 'settler' }] : []),
    ownedSettlersIn: (ids) => units.filter((unit) => ids.has(unit.ref)),
  });
  const shared = {
    answered: createAnsweredOrders(),
    snapshot: () => snapshot,
    targets,
    content: CONTENT,
    mapSize: { width: 128, height: 128 },
    toWorld: (x: number, y: number) => ({ x, y }),
    enqueue: (command: PlayerCommand) => issued.push(command),
    onOrderLimit: () => {
      limited.push(1);
    },
    cue: (cue: string) => cues.push(cue),
  };
  const orderDeps = {
    ...shared,
    camera: STILL_CAMERA,
    markOrder: (node: unknown) => {
      marked.push(node);
    },
    selected: () => selected,
    selectOwnSettler: () => {},
    openActions: () => {},
    drivenVehicles: () => vehicleOrders.selectedOwnVehicles(),
  };
  const orders = createUnitOrderController(orderDeps);
  const vehicleDeps = { ...shared, selected: () => selected, viewer: fixedViewerSeat(0) };
  const vehicleOrders = createVehicleOrderController(vehicleDeps);
  const rightClick = (event: MouseEvent, onBuilding: number | null = null): boolean =>
    rightClickSettlers(orders, orderDeps, event, onBuilding);
  const driveClick = (event: MouseEvent): boolean => rightClickVehicles(vehicleOrders, vehicleDeps, event);
  const pickMode = createPickModeController({
    ...shared,
    nodeAt: () => TARGET,
    orders: () => orders,
    vehicleOrders: () => vehicleOrders,
    setArmedCursor: () => {},
  });
  const overview = createOverviewOrders({
    pickMode,
    orders: () => orders,
    vehicleOrders: () => ({ issueDriveTo: () => false, selectedOwnVehicles: () => [] }),
    workFlagBinding: () => DEFAULT_KEY_BINDINGS.workFlagOrder,
  });
  const ring = (id: Parameters<typeof issueRingCommand>[0]): boolean =>
    issueRingCommand(
      id,
      units.map((unit) => unit.ref),
      {
        pickMode,
        enqueue: shared.enqueue,
        onOrderLimit: shared.onOrderLimit,
        openEquipment: () => {},
        toggleWorkArea: () => {},
        siegeVehicles: vehicleOrders.selectedSiegeVehicles,
      },
    );
  return {
    issued,
    orders,
    rightClick,
    driveClick,
    vehicleOrders,
    pickMode,
    overview,
    ring,
    selected,
    limited,
    marked,
    cues,
  };
}

function click(button: number, shiftKey = false): MouseEvent {
  return { clientX: POINT.x, clientY: POINT.y, button, shiftKey } as MouseEvent;
}

function expectWholeArmy(command: PlayerCommand | undefined, kind: PlayerCommand['kind']): void {
  expect(command?.kind).toBe(kind);
  if (command === undefined || !('members' in command)) throw new Error('expected an army command');
  expect(command.members).toHaveLength(COUNT);
  expect(new Set(command.members.map((member) => member.entity)).size).toBe(COUNT);
  if (command.kind === 'moveUnitGroup' || command.kind === 'attackMoveUnitGroup') {
    expect(new Set(command.members.map((member) => `${member.x},${member.y}`)).size).toBe(COUNT);
  }
}

describe('army selection input', () => {
  it('marches the whole mixed selection in two envelopes, a Shift press queuing both', () => {
    const h = harness(false, COUNT, false, 25);
    h.ring('attackPosition');
    expect(h.pickMode.handleMouseDown(click(0))).toBe('ordered');
    expect(h.issued.map((command) => command.kind)).toEqual(['attackMoveUnitGroup', 'moveVehicleGroup']);
    expect(h.issued[1]).toMatchObject({ attackMove: true });
    h.issued.length = 0;
    h.ring('attackPosition');
    expect(h.pickMode.handleMouseDown(click(0, true))).toBe('ordered');
    expect(h.issued).toMatchObject([
      { kind: 'attackMoveUnitGroup', queued: true },
      { kind: 'moveVehicleGroup', attackMove: true, queued: true },
    ]);
  });

  it('leaves a commander out of a Shift walk its selected vehicle takes itself', () => {
    const h = harness(false, 2, false, 1, true);
    expect(h.rightClick(click(2, true))).toBe(true);
    expect(h.driveClick(click(2, true))).toBe(true);
    const walk = h.issued[0];
    if (walk?.kind !== 'moveUnit') throw new Error('expected one walk');
    expect(walk).toMatchObject({ entity: 2, queued: true });
    expect(h.issued[1]).toMatchObject({ kind: 'moveVehicle', vehicle: 100000, queued: true });
  });

  it('keeps every release-and-flag pair in one armed gesture', () => {
    const h = harness(false, COUNT, true);
    h.pickMode.arm({ kind: 'workplace-or-flag', units: [...h.selected] });
    expect(h.pickMode.handleMouseDown(click(0))).toBe('ordered');
    expect(h.issued).toEqual([
      {
        kind: 'unitOrdersGroup',
        members: [...h.selected].map((entity) => ({
          entity,
          actions: [{ kind: 'unassignWorker' }, { kind: 'setWorkFlag', x: TARGET.col, y: TARGET.row }],
        })),
      },
    ]);
  });

  it.each(['right-click', 'armed'] as const)('sends one explicit target attack through %s', (input) => {
    const h = harness(true);
    if (input === 'right-click') h.rightClick(click(2));
    else {
      h.ring('attackInhabitants');
      h.pickMode.handleMouseDown(click(0));
    }
    expect(h.issued).toHaveLength(1);
    expectWholeArmy(h.issued[0], 'attackUnitGroup');
    expect(h.issued[0]).toHaveProperty('target', ENEMY);
  });

  it('refuses an oversized gesture whole with feedback and no movement marker', () => {
    const h = harness(false, MAX_UNIT_ORDER_MEMBERS + 1);
    expect(h.orders.issueMoveTo(TARGET)).toBe(false);
    expect(h.orders.issueAttackMove(TARGET)).toBe(false);
    expect(h.ring('defenceMode')).toBe(false);
    expect(h.ring('eat')).toBe(false);
    expect(h.ring('removeVehicle')).toBe(false);
    expect(h.issued).toEqual([]);
    expect(h.marked).toEqual([]);
    expect(h.limited).toHaveLength(5);
    expect(h.cues).toEqual(['fail', 'fail']);
  });
});
