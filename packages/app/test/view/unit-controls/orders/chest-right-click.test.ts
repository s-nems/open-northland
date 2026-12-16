import type { TargetFlashTone } from '@open-northland/render';
import type { Command, Entity, WorldSnapshot } from '@open-northland/sim';
import { components, fx, ONE, Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import {
  createUnitOrderController,
  type UnitOrderDeps,
} from '../../../../src/view/unit-controls/orders/controller.js';
import { withPointHits } from '../../../support/point-hits.js';
import { rightClickSettlers } from '../../../support/right-click.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/**
 * Right-clicking a chest with settlers selected sends each one that may open it - the original's default
 * interaction over a chest. A child and, for a magical chest, a plain trade are left out of the order
 * rather than sent to be refused.
 */

const { addPerson, Age, Owner, Position } = components;

const WOODCUTTER = 1;

function settlerAt(sim: Simulation, jobType: number | null, child = false): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(2), y: fx.fromInt(4) });
  addPerson(sim.world, e, {
    tribe: PRIMARY_TRIBE,
    jobType,
    hunger: ONE,
    fatigue: ONE,
    piety: ONE,
    enjoyment: ONE,
  });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  if (child) sim.world.add(e, Age, { ticks: 0, asOf: null, stage: 'child' });
  return e;
}

function rightClick(
  sim: Simulation,
  settlers: readonly Entity[],
  chest: Entity,
  shiftKey = false,
  flashed: [number, TargetFlashTone][] = [],
): Command[] {
  const issued: Command[] = [];
  const snapshot = sim.snapshot();
  const pickable: Pickable = { ref: chest, x: 0, y: 0, kind: 'chest' };
  const targets = withPointHits({
    owned: () => [],
    buildings: () => [],
    enemies: () => [],
    flags: () => [],
    signposts: () => [],
    chests: () => [pickable],
    goods: () => [],
    resources: () => [],
    wildlife: () => [],
    claimableLivestock: () => [],
    ownedSettlersIn: () => settlers.map((ref) => ({ ref, x: 0, y: 0 })),
  });
  const deps = {
    answered: createAnsweredOrders(),
    camera: STILL_CAMERA,
    selected: () => new Set<number>(settlers),
    targets,
    snapshot: (): WorldSnapshot => snapshot,
    content: sim.content,
    mapSize: { width: 16, height: 16 },
    toWorld: () => ({ x: 0, y: 0 }),
    enqueue: (command) => issued.push(command),
    selectOwnSettler: () => {},
    openActions: () => {},
    flashTarget: (entity, tone) => flashed.push([entity, tone]),
  } satisfies UnitOrderDeps;
  rightClickSettlers(createUnitOrderController(deps), deps, {
    clientX: 0,
    clientY: 0,
    shiftKey,
  } as MouseEvent);
  return issued;
}

describe('right-clicking a chest', () => {
  it('orders every selected adult that may open it; with nobody eligible the click is a walk', () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const wooden = systems.createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: 20,
      x: 10,
      y: 10,
    });
    const magical = systems.createChest(sim.world, sim.content, {
      kind: 'magical',
      contents: 20,
      x: 12,
      y: 10,
    });
    const cutter = settlerAt(sim, WOODCUTTER);
    const idle = settlerAt(sim, null);
    const child = settlerAt(sim, null, true);
    const flashed: [number, TargetFlashTone][] = [];
    expect(rightClick(sim, [cutter, idle, child], wooden, false, flashed)).toEqual([
      {
        kind: 'unitActionGroup',
        members: [{ entity: cutter }, { entity: idle }],
        action: { kind: 'openChest', chest: wooden },
      },
    ]);
    expect(rightClick(sim, [cutter, idle, child], magical, false, flashed).map((c) => c.kind)).toEqual([
      'moveUnitGroup',
    ]);
    expect(flashed).toEqual([[wooden, 'order']]);
  });

  it('submits all 1000 eligible chest openers in one Shift-preserving envelope', () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const chest = systems.createChest(sim.world, sim.content, { kind: 'wooden', contents: 20, x: 10, y: 10 });
    const settlers = Array.from({ length: 1000 }, () => settlerAt(sim, WOODCUTTER));
    expect(rightClick(sim, settlers, chest, true)).toEqual([
      {
        kind: 'unitActionGroup',
        members: settlers.map((entity) => ({ entity })),
        action: { kind: 'openChest', chest, queued: true },
      },
    ]);
  });

  it("with Shift queues the chest behind each opener's current order, or a walk when nobody may open it", () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const wooden = systems.createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: 20,
      x: 10,
      y: 10,
    });
    const magical = systems.createChest(sim.world, sim.content, {
      kind: 'magical',
      contents: 20,
      x: 12,
      y: 10,
    });
    const cutter = settlerAt(sim, WOODCUTTER);
    expect(rightClick(sim, [cutter], wooden, true)).toEqual([
      { kind: 'openChest', entity: cutter, chest: wooden, queued: true },
    ]);
    expect(rightClick(sim, [cutter], magical, true)).toEqual([
      expect.objectContaining({ kind: 'moveUnit', entity: cutter, queued: true }),
    ]);
  });
});
