import {
  GOOD_BREAD,
  GOOD_FOOD_EXTRA,
  GOOD_FOOD_SIMPLE,
  GOOD_MEAD,
  GOOD_SHOES,
  GOOD_SWORD_SHORT,
  GOOD_WOOD,
} from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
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
 * Right-clicking a good lying on the ground with settlers selected sends each one that may wear it to
 * put it on - the original's default interaction over a good's landscape object. A settler already
 * wearing that item, or one whose trade may not wear it, is left out; with nobody eligible, or over a
 * good nobody wears, the click is a walk.
 */

const { addPerson, Equipment, Owner, Position } = components;

function settlerAt(
  sim: Simulation,
  jobType: number,
  equipment: Partial<typeof Equipment.__value> = {},
): Entity {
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
  sim.world.add(e, Equipment, {
    boots: null,
    tool: null,
    weapon: null,
    armor: null,
    misc: [null, null, null, null],
    ...equipment,
  });
  return e;
}

/** The orders the click enqueued once the pick lists it asks for have landed; Alt held unless told otherwise. */
async function rightClick(
  sim: Simulation,
  settlers: readonly Entity[],
  pile: Pickable,
  withPickList = true,
  shiftKey = false,
  altKey = true,
): Promise<Command[]> {
  const pickList: UnitOrderDeps['requestEquipPicks'] = withPickList
    ? (entity, group) => Promise.resolve(sim.equipPickList(entity as Entity, group))
    : undefined;
  const issued: Command[] = [];
  const snapshot = sim.snapshot();
  const targets = withPointHits({
    owned: () => [],
    buildings: () => [],
    enemies: () => [],
    flags: () => [],
    signposts: () => [],
    chests: () => [],
    goods: () => [pile],
    resources: () => [],
    wildlife: () => [],
    claimableLivestock: () => [],
    ownedSettlersIn: () => settlers.map((ref) => ({ ref, x: 0, y: 0 })),
  });
  const deps = {
    answered: createAnsweredOrders(),
    camera: STILL_CAMERA,
    requestEquipPicks: pickList,
    selected: () => new Set<number>(settlers),
    targets,
    snapshot: (): WorldSnapshot => snapshot,
    content: sim.content,
    mapSize: { width: 16, height: 16 },
    toWorld: () => ({ x: 0, y: 0 }),
    enqueue: (command) => issued.push(command),
    selectOwnSettler: () => {},
    openActions: () => {},
  } satisfies UnitOrderDeps;
  rightClickSettlers(createUnitOrderController(deps), deps, {
    clientX: 0,
    clientY: 0,
    shiftKey,
    altKey,
  } as MouseEvent);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return issued;
}

/** A heap of `goodType` under the cursor, laid on the ground so the sim's pick list can reach it. */
function heap(sim: Simulation, goodType: number, amount = 1): Pickable {
  const ref = systems.createGroundGoods(sim.world, { goodType, amount, x: 10, y: 10 });
  return { ref, x: 0, y: 0, kind: 'pile', goodType };
}

describe('Alt right-clicking a good on the ground', () => {
  it.each([GOOD_FOOD_SIMPLE, GOOD_FOOD_EXTRA, GOOD_BREAD])(
    'orders selected civilians and soldiers to eat over food %s without an equipment pick list, and walks there without Alt',
    async (goodType) => {
      const sim = new Simulation({ seed: 1, content: sandboxContent() });
      const food = heap(sim, goodType, 2);
      const collector = settlerAt(sim, JOB_COLLECTOR);
      const soldier = settlerAt(sim, JOB_SOLDIER);
      expect(await rightClick(sim, [collector, soldier], food, false)).toEqual([
        {
          kind: 'unitActionGroup',
          members: [{ entity: collector }, { entity: soldier }],
          action: { kind: 'orderNeed', need: 'hunger' },
        },
      ]);
      expect(await rightClick(sim, [soldier], food, false)).toEqual([
        { kind: 'orderNeed', entity: soldier, need: 'hunger' },
      ]);
      expect(await rightClick(sim, [soldier], food, false, true)).toEqual([
        { kind: 'orderNeed', entity: soldier, need: 'hunger', queued: true },
      ]);
      const plain = await rightClick(sim, [soldier], food, false, false, false);
      expect(plain.map((command) => command.kind)).toEqual(['moveUnit']);
    },
  );

  it('orders every selected settler that may wear it to put it on, skipping one already wearing it', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const shoes = heap(sim, GOOD_SHOES, 2);
    const collector = settlerAt(sim, JOB_COLLECTOR);
    const soldier = settlerAt(sim, JOB_SOLDIER);
    const shod = settlerAt(sim, JOB_SOLDIER, {
      boots: { goodType: GOOD_SHOES, degreeOfUse: fx.fromInt(0) },
    });
    expect(await rightClick(sim, [collector, soldier, shod], shoes)).toEqual([
      {
        kind: 'unitActionGroup',
        members: [{ entity: collector }, { entity: soldier }],
        action: { kind: 'equipGood', group: 'boots', slot: 0, goodType: GOOD_SHOES, skipReturn: true },
      },
    ]);
    expect((await rightClick(sim, [shod], shoes)).map((c) => c.kind)).toEqual(['moveUnit']);
  });

  it('a weapon goes only to fighters; a civilian in the selection walks nowhere', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const sword = heap(sim, GOOD_SWORD_SHORT);
    const collector = settlerAt(sim, JOB_COLLECTOR);
    const soldier = settlerAt(sim, JOB_SOLDIER);
    expect(await rightClick(sim, [collector, soldier], sword)).toEqual([
      {
        kind: 'equipGood',
        entity: soldier,
        group: 'weapon',
        slot: 0,
        goodType: GOOD_SWORD_SHORT,
        skipReturn: true,
      },
    ]);
    expect((await rightClick(sim, [collector], sword)).map((c) => c.kind)).toEqual(['moveUnit']);
  });

  it('a misc good fills the first free slot even for a settler already carrying one', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const mead = heap(sim, GOOD_MEAD);
    const drinker = settlerAt(sim, JOB_COLLECTOR, {
      misc: [{ goodType: GOOD_MEAD, degreeOfUse: fx.fromInt(0) }, null, null, null],
    });
    expect(await rightClick(sim, [drinker], mead)).toEqual([
      { kind: 'equipGood', entity: drinker, group: 'misc', slot: 1, goodType: GOOD_MEAD, skipReturn: true },
    ]);
  });

  it('Shift queues the put-on behind the current order; a good nobody wears queues a walk', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const drinker = settlerAt(sim, JOB_COLLECTOR);
    expect(await rightClick(sim, [drinker], heap(sim, GOOD_MEAD), true, true)).toEqual([
      {
        kind: 'equipGood',
        entity: drinker,
        group: 'misc',
        slot: 0,
        goodType: GOOD_MEAD,
        skipReturn: true,
        queued: true,
      },
    ]);
    const [walk] = await rightClick(sim, [drinker], heap(sim, GOOD_WOOD), true, true);
    expect(walk).toMatchObject({ kind: 'moveUnit', entity: drinker, queued: true });
  });

  it("Shift keeps click order when a later click lands before the put-on's pick list answers", async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const drinker = settlerAt(sim, JOB_COLLECTOR);
    const mead = heap(sim, GOOD_MEAD);
    const food = heap(sim, GOOD_FOOD_SIMPLE, 2);
    let underCursor = mead;
    let answer: () => void = () => {};
    const issued: Command[] = [];
    const snapshot = sim.snapshot();
    const deps = {
      answered: createAnsweredOrders(),
      camera: STILL_CAMERA,
      requestEquipPicks: (entity, group) =>
        new Promise((resolve) => {
          answer = () => resolve(sim.equipPickList(entity as Entity, group));
        }),
      selected: () => new Set<number>([drinker]),
      targets: withPointHits({
        owned: () => [],
        buildings: () => [],
        enemies: () => [],
        flags: () => [],
        signposts: () => [],
        chests: () => [],
        goods: () => [underCursor],
        resources: () => [],
        wildlife: () => [],
        claimableLivestock: () => [],
        ownedSettlersIn: () => [{ ref: drinker, x: 0, y: 0 }],
      }),
      snapshot: (): WorldSnapshot => snapshot,
      content: sim.content,
      mapSize: { width: 16, height: 16 },
      toWorld: () => ({ x: 0, y: 0 }),
      enqueue: (command) => issued.push(command),
      selectOwnSettler: () => {},
      openActions: () => {},
    } satisfies UnitOrderDeps;
    const controller = createUnitOrderController(deps);
    const shiftClick = { clientX: 0, clientY: 0, shiftKey: true, altKey: true } as MouseEvent;
    rightClickSettlers(controller, deps, shiftClick);
    underCursor = food;
    rightClickSettlers(controller, deps, shiftClick);
    expect(issued).toEqual([]);
    answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(issued.map((command) => command.kind)).toEqual(['equipGood', 'orderNeed']);
  });

  it('a good nobody wears, or a session without the pick-list seam, is a walk', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const collector = settlerAt(sim, JOB_COLLECTOR);
    expect((await rightClick(sim, [collector], heap(sim, GOOD_WOOD))).map((c) => c.kind)).toEqual([
      'moveUnit',
    ]);
    expect((await rightClick(sim, [collector], heap(sim, GOOD_SHOES), false)).map((c) => c.kind)).toEqual([
      'moveUnit',
    ]);
  });
});
