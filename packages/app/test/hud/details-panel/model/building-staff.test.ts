import {
  BUILDING_BARRACKS,
  BUILDING_DRUID_HUT_01,
  BUILDING_FARM,
  BUILDING_HEADQUARTERS,
  BUILDING_HOME_00,
  BUILDING_HOME_04,
  BUILDING_JOINERY,
  BUILDING_MILL,
  BUILDING_WAREHOUSE_00,
  BUILDING_WATCHTOWER,
  BUILDING_WELL,
  GOOD_BOW_SHORT,
  GOOD_FLOUR,
  GOOD_POTION_FOOD_BIG,
  GOOD_POTION_FOOD_SMALL,
  GOOD_STONE,
  GOOD_WHEAT,
  GOOD_WOOD,
  rebaseSlotJob,
} from '@open-northland/content/catalog/ids/index';
import {
  JOB_CARRIER,
  JOB_COLLECTOR,
  JOB_DRUID,
  JOB_SOLDIER,
  JOB_TRADER,
} from '@open-northland/content/catalog/jobs';
import { formatMessage, messages } from '@open-northland/i18n';
import {
  type Entity,
  type PlayerCommand,
  positionOfNode,
  type SignpostReachView,
  type WorkStatus,
} from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { buildUnitPanelModel } from '../../../../src/hud/details-panel/index.js';
import {
  type BuildingOrdersModel,
  type BuildingPanelModel,
  type BuildingStatusInputs,
  buildingStatus,
  raisingCrew,
} from '../../../../src/hud/details-panel/model/building.js';
import { goodLabel } from '../../../../src/hud/details-panel/model/context.js';
import { createProductionModelCache } from '../../../../src/hud/details-panel/model/settler-work.js';
import { orderViews } from '../../../../src/hud/dom/building-panel/portrait.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { sandboxScene } from '../../../../src/scenes/sandbox/index.js';
import { buildingPanelActions } from '../../../../src/view/unit-controls/panels/building.js';
import { buildingEntity, snapshotOf as panelSnapshotOf, sandboxCtx } from '../../../support/sandbox.js';

/** A soldier holding a short bow, the class a tower's archer post takes. */
const SHORT_BOWMAN = {
  Settler: { jobType: JOB_SOLDIER, tribe: PRIMARY_TRIBE },
  Equipment: { weapon: { goodType: GOOD_BOW_SHORT, degreeOfUse: 0 } },
};

const BUILDING = 100;
const OTHER = 200;

/** A settler entity carrying exactly the components a case needs (bare `Settler` marks it a worker). */
function sett(id: number, components: Record<string, unknown> = {}): Ent {
  return { id, components: { Settler: {}, ...components } };
}

function buildingModel(
  entities: Parameters<typeof panelSnapshotOf>[0],
  id: number,
  ctx = sandboxCtx(),
): BuildingPanelModel {
  const model = buildUnitPanelModel(panelSnapshotOf(entities), new Set([id]), ctx);
  if (model.kind !== 'building') throw new Error('expected a building model');
  return model;
}

describe('building staff readers', () => {
  it('lists the crew raising a site once each: builders, hands at it, suppliers', () => {
    const snap = snapshotOf([
      sett(1, { SiteAssignment: { site: BUILDING } }),
      sett(2, { CurrentAtomic: { effect: { kind: 'construct', site: BUILDING }, targetEntity: BUILDING } }),
      sett(3, { SupplyRun: { site: BUILDING } }),
      sett(4, { SiteAssignment: { site: BUILDING }, SupplyRun: { site: BUILDING } }),
      sett(5, { SiteAssignment: { site: OTHER } }),
      // A blow aimed at the site is no work on it.
      sett(6, { CurrentAtomic: { effect: { kind: 'attack', target: BUILDING }, targetEntity: BUILDING } }),
    ]);
    expect(raisingCrew(snap, BUILDING).map((e) => e.id)).toEqual([1, 2, 3, 4]);
  });

  it("releases a tower's posted fighters only, and offers no release on a house without tower seats", () => {
    const tower = buildingModel(
      [
        buildingEntity(1, BUILDING_WATCHTOWER, { components: { DefenceMode: {} } }),
        { id: 2, components: { ...SHORT_BOWMAN, JobAssignment: { workplace: 1 } } },
        { id: 3, components: { Settler: { jobType: 0 }, Sheltering: { shelter: 1 }, Resting: { at: 1 } } },
        { id: 4, components: { Settler: { jobType: JOB_CARRIER }, JobAssignment: { workplace: 1 } } },
      ],
      1,
    );
    expect(tower.staff?.garrison).toEqual([2]);
    const empty = buildingModel([buildingEntity(1, BUILDING_WATCHTOWER)], 1);
    expect(empty.staff?.garrison).toEqual([]);
    const hq = buildingModel(
      [
        buildingEntity(1, BUILDING_HEADQUARTERS),
        { id: 2, components: { Settler: { jobType: JOB_CARRIER }, JobAssignment: { workplace: 1 } } },
      ],
      1,
    );
    expect(hq.staff?.garrison).toBeNull();
  });

  it('offers the rally flag on a finished barracks only, and says whether one stands', () => {
    expect(buildingModel([buildingEntity(1, BUILDING_BARRACKS)], 1).orders?.rally).toEqual({ set: false });
    const flagged = buildingEntity(1, BUILDING_BARRACKS, { components: { RallyPoint: { flag: 9 } } });
    expect(buildingModel([flagged], 1).orders?.rally).toEqual({ set: true });
    expect(buildingModel([buildingEntity(1, BUILDING_HEADQUARTERS)], 1).orders?.rally).toBeNull();
  });

  it('names what each worker is set to make, and keeps the pool on the line and its seats', () => {
    const base = sandboxCtx();
    const ctx = { ...base, productionOf: createProductionModelCache(base, () => 0) };
    const druidJob = rebaseSlotJob(JOB_DRUID);
    const model = buildingModel(
      [
        buildingEntity(1, BUILDING_DRUID_HUT_01),
        {
          id: 2,
          components: {
            Settler: { jobType: druidJob },
            JobAssignment: { workplace: 1 },
            ProductionCounters: {
              counters: [
                [GOOD_POTION_FOOD_SMALL, 0],
                [GOOD_POTION_FOOD_BIG, 2],
              ],
            },
          },
        },
      ],
      1,
      ctx,
    );
    const druid = model.staff?.groups.find((group) => group.key === `job:${druidJob}`);
    const pool = druid?.makes ?? [];
    // The line keeps the hut's whole recipe list for its seats; the worker's well names its running
    // set: the stopped food brew drops out, the limited one and every unset one stay.
    expect(pool).toHaveLength(7);
    expect(druid?.people[0]?.makes).toEqual(
      pool.filter((label) => label !== goodLabel(ctx, GOOD_POTION_FOOD_SMALL)),
    );
  });

  it('reads a tower by its garrison posts, whatever its carriers do', () => {
    const tower = (entities: Parameters<typeof panelSnapshotOf>[0]) =>
      buildingModel([buildingEntity(1, BUILDING_WATCHTOWER), ...entities], 1).status.label;
    const status = messages().hud.buildingPanel.status;
    const carrier = {
      id: 2,
      components: { Settler: { jobType: JOB_CARRIER }, JobAssignment: { workplace: 1 } },
    };
    const archer = {
      id: 3,
      components: { ...SHORT_BOWMAN, JobAssignment: { workplace: 1 } },
    };
    expect(tower([carrier])).toBe(status.noGarrison);
    expect(tower([carrier, archer])).toBe(status.manned);
  });
});

describe('building status', () => {
  const idle: BuildingStatusInputs = {
    site: null,
    alarm: null,
    crafting: null,
    seats: null,
    garrison: null,
    workDetail: null,
    families: null,
    blessing: null,
  };
  const status = messages().hud.buildingPanel.status;

  it('names the first state that holds, the site before the alarm before the work', () => {
    expect(
      buildingStatus({
        ...idle,
        site: { upgrade: true, pct: 40, stall: 'delivery-en-route' },
        alarm: { sheltered: 1, capacity: 4 },
      }),
    ).toEqual({ label: status.upgrading, detail: `40% · ${status.stalls['delivery-en-route']}`, tone: 'ok' });
    expect(buildingStatus({ ...idle, alarm: { sheltered: 1, capacity: 4 }, crafting: 'Deska' }).label).toBe(
      status.alarm,
    );
    expect(buildingStatus({ ...idle, crafting: 'Deska', seats: 0 })).toEqual({
      label: status.working,
      detail: 'Deska',
      tone: 'ok',
    });
  });

  it('reads amber for missing hands and for the stall a posted worker reports', () => {
    expect(buildingStatus({ ...idle, seats: 0 })).toMatchObject({
      label: status.noWorkers,
      tone: 'trouble',
    });
    expect(buildingStatus({ ...idle, seats: 1, garrison: 0 }).label).toBe(status.noGarrison);
    expect(buildingStatus({ ...idle, seats: 3, garrison: 2 })).toMatchObject({
      label: status.manned,
      tone: 'ok',
    });
    expect(
      buildingStatus({
        ...idle,
        seats: 1,
        workDetail: 'Brakuje żelaza ×2 (jest 0/2)',
      }),
    ).toEqual({
      label: status.idle,
      detail: 'Brakuje żelaza ×2 (jest 0/2)',
      tone: 'trouble',
    });
    expect(buildingStatus({ ...idle, seats: 1 })).toMatchObject({
      label: status.standing,
      tone: 'neutral',
    });
  });

  it("reads a temple's blessing over its empty porter post: the oil left, or what puts it out", () => {
    expect(buildingStatus({ ...idle, seats: 0, blessing: { state: 'on', secondsLeft: 61 } })).toEqual({
      label: status.blessing,
      detail: formatMessage(status.oilLeft, { minutes: 2 }),
      tone: 'ok',
    });
    expect(buildingStatus({ ...idle, seats: 0, blessing: { state: 'no-oil' } })).toMatchObject({
      label: status.noOil,
      tone: 'trouble',
    });
    expect(buildingStatus({ ...idle, blessing: { state: 'damaged' } }).label).toBe(status.blessingDamaged);
  });
});

describe('building panel model', () => {
  it("shows another seat's house with its owner line and no orders, staff or stock", () => {
    const model = buildingModel(
      [
        buildingEntity(1, BUILDING_MILL, {
          components: { Owner: { player: 1 }, Stockpile: { amounts: [[1, 3]] } },
        }),
      ],
      1,
    );
    expect(model.foreign).toBe(true);
    expect(model.meta).not.toBeNull();
    expect(model.orders).toBeNull();
    expect(model.staff).toBeNull();
    expect(model.production).toBeNull();
    expect(model.stock).toEqual([]);
  });
});

describe('building panel orders and alerts', () => {
  const millSlots = sandboxCtx().buildings.find((def) => def.typeId === BUILDING_MILL)?.workers ?? [];
  const craft = millSlots.find((slot) => workerRoleOf(slot.jobType) !== 'carrier');
  const carrier = millSlots.find((slot) => workerRoleOf(slot.jobType) === 'carrier');

  it("looks for the house's craft even with every seat taken, never a collector, a store's traders", () => {
    if (craft === undefined || carrier === undefined)
      throw new Error('the mill declares a craft and a carrier');
    expect(buildingModel([buildingEntity(1, BUILDING_MILL)], 1).orders?.hire?.jobType).toBe(craft.jobType);
    const millers = Array.from({ length: craft.count }, (_, index) => ({
      id: 10 + index,
      components: { Settler: { jobType: craft.jobType }, JobAssignment: { workplace: 1 } },
    }));
    expect(buildingModel([buildingEntity(1, BUILDING_MILL), ...millers], 1).orders?.hire?.jobType).toBe(
      craft.jobType,
    );
    // The sandbox joinery seats a collector alone: nobody to look for.
    expect(buildingModel([buildingEntity(1, BUILDING_JOINERY)], 1).orders?.hire).toBeNull();
    expect(buildingModel([buildingEntity(1, BUILDING_HEADQUARTERS)], 1).orders?.hire?.jobType).toBe(
      JOB_TRADER,
    );
    const site = buildingModel(
      [buildingEntity(1, BUILDING_MILL, { built: 0, components: { UnderConstruction: { labor: 0 } } })],
      1,
    );
    expect(site.orders?.hire?.jobType).toBe(craft.jobType);
    expect(site.orders?.upgrade?.control).not.toBe(true);
    expect(buildingModel([buildingEntity(1, BUILDING_HOME_00)], 1).orders?.hire).toBeNull();
  });

  it("sets the owner's storage minimums from a store for a picked good and from a well for its own", () => {
    const minimums = {
      components: { StorageMinimums: { player: HUMAN_PLAYER, minimums: [[GOOD_WOOD, 30]] } },
    };
    const entities = [
      buildingEntity(1, BUILDING_HEADQUARTERS),
      buildingEntity(2, BUILDING_WELL),
      { id: 9, ...minimums },
    ];
    const store = buildingModel(entities, 1).storageMinimum;
    expect(store?.good).toBeNull();
    expect(store?.minimums[GOOD_WOOD]).toBe(30);
    expect(store?.control).toBe(true);

    const ctx = sandboxCtx();
    const water = ctx.buildings.find((b) => b.typeId === BUILDING_WELL)?.produces[0];
    expect(buildingModel(entities, 2, ctx).storageMinimum?.good?.goodType).toBe(water);
    expect(buildingModel([buildingEntity(1, BUILDING_MILL)], 1).storageMinimum).toBeNull();
    const foreign = buildingEntity(1, BUILDING_HEADQUARTERS, { components: { Owner: { player: 1 } } });
    expect(buildingModel([foreign], 1).storageMinimum).toBeNull();
  });

  it('offers an own storehouse to the allies, never the headquarters, and shows an opened one its shelves', () => {
    const ally = { player: 1, name: 'Olaf', colour: '#c00' };
    const ctx = { ...sandboxCtx(), storeSharingPartners: () => [ally] };
    const open = { StoreSharing: { by: HUMAN_PLAYER, players: 1 << ally.player } };
    const own = [
      buildingEntity(1, BUILDING_WAREHOUSE_00, { components: open }),
      buildingEntity(2, BUILDING_WAREHOUSE_00),
      buildingEntity(3, BUILDING_HEADQUARTERS),
    ];
    expect(buildingModel(own, 1, ctx).sharing?.partners).toEqual([{ ...ally, shared: true }]);
    expect(buildingModel(own, 2, ctx).sharing?.partners).toEqual([{ ...ally, shared: false }]);
    expect(buildingModel(own, 3, ctx).sharing).toBeNull();
    expect(buildingModel(own, 2).sharing).toBeNull();

    const theirs = { Owner: { player: ally.player }, Stockpile: { amounts: [[GOOD_WOOD, 4]] } };
    const lent = { ...theirs, StoreSharing: { by: ally.player, players: 1 << HUMAN_PLAYER } };
    const foreign = [
      buildingEntity(1, BUILDING_WAREHOUSE_00, { components: lent }),
      buildingEntity(2, BUILDING_WAREHOUSE_00, { components: theirs }),
    ];
    const wood = (model: { stock: readonly { goodType: number; amount: number }[] }) =>
      model.stock.find((row) => row.goodType === GOOD_WOOD)?.amount;
    expect(wood(buildingModel(foreign, 1))).toBe(4);
    expect(buildingModel(foreign, 2).stock).toEqual([]);
    expect(buildingModel(foreign, 1).sharing).toBeNull();
  });

  it('marks the input a posted worker waits for and a full product shelf', () => {
    const flourShelf =
      sandboxCtx()
        .buildings.find((def) => def.typeId === BUILDING_MILL)
        ?.stock.find((slot) => slot.goodType === GOOD_FLOUR)?.capacity ?? 0;
    const model = buildingModel(
      [
        buildingEntity(1, BUILDING_MILL, {
          components: { Stockpile: { amounts: [[GOOD_FLOUR, flourShelf]] } },
        }),
        { id: 2, components: { Settler: { jobType: craft?.jobType }, JobAssignment: { workplace: 1 } } },
      ],
      1,
      {
        ...sandboxCtx(),
        workStatus: () => ({
          kind: 'waitingInput',
          goodType: GOOD_FLOUR,
          missingInputs: [
            {
              goodType: GOOD_WHEAT,
              available: 0,
              required: 2,
              missing: 2,
              source: 'inReach',
              gatheredBy: null,
            },
          ],
        }),
      },
    );
    const alert = (good: number) => model.stock.find((row) => row.goodType === good)?.alert;
    expect(alert(GOOD_WHEAT)).toBe('waiting');
    expect(alert(GOOD_FLOUR)).toBe('full');
  });

  it('raises no full shelf on a house that tops its own shelf up, whose product it still lists', () => {
    const well = sandboxCtx().buildings.find((def) => def.typeId === BUILDING_WELL);
    const water = well?.stock[0];
    if (water === undefined) throw new Error('the sandbox well has no shelf');
    const model = buildingModel(
      [
        buildingEntity(1, BUILDING_WELL, {
          components: { Stockpile: { amounts: [[water.goodType, water.capacity]] } },
        }),
      ],
      1,
    );
    expect(model.stock.map((row) => [row.goodType, row.product === true, row.alert])).toEqual([
      [water.goodType, true, undefined],
    ]);
  });

  it('reads the diagnosis of the craftsman, not of a collector posted there with a lower id', () => {
    if (craft === undefined) throw new Error('the mill declares a craft');
    const MILL = 1;
    const COLLECTOR = 2;
    const MILLER = 3;
    const ctx = {
      ...sandboxCtx(),
      workStatus: (entity: number): WorkStatus =>
        entity === MILLER
          ? {
              kind: 'waitingInput',
              goodType: GOOD_FLOUR,
              missingInputs: [
                {
                  goodType: GOOD_WHEAT,
                  available: 0,
                  required: 2,
                  missing: 2,
                  source: 'inReach',
                  gatheredBy: null,
                },
              ],
            }
          : { kind: 'noEligibleResource', goodTypes: [GOOD_WOOD], scope: 'workArea' },
    };
    const posted = (id: number, jobType: number) => ({
      id,
      components: { Settler: { jobType }, JobAssignment: { workplace: MILL } },
    });
    const statusWith = (staff: readonly ReturnType<typeof posted>[]) =>
      buildingModel([buildingEntity(MILL, BUILDING_MILL), ...staff], MILL, ctx).status;
    expect(statusWith([posted(COLLECTOR, JOB_COLLECTOR), posted(MILLER, craft.jobType)])).toEqual(
      statusWith([posted(MILLER, craft.jobType)]),
    );
  });

  it('marks a bill line the owner holds none of beyond the site and what is carried to it', () => {
    const site = buildingEntity(1, BUILDING_FARM, {
      built: 0,
      components: { UnderConstruction: { labor: 0 }, Stockpile: { amounts: [[GOOD_WOOD, 2]] } },
    });
    const unsourced = (entities: Parameters<typeof panelSnapshotOf>[0]) =>
      buildingModel(entities, 1).construction?.rows.map((row) => [row.goodType, row.unsourced]);
    expect(unsourced([site])).toEqual([
      [GOOD_WOOD, true],
      [GOOD_STONE, true],
    ]);
    const store = buildingEntity(2, BUILDING_HEADQUARTERS, {
      components: { Stockpile: { amounts: [[GOOD_WOOD, 5]] } },
    });
    expect(unsourced([site, store])).toEqual([
      [GOOD_WOOD, false],
      [GOOD_STONE, true],
    ]);
  });

  it('does not subtract an uncovered site or courier from covered offsite stock', () => {
    const site = buildingEntity(1, BUILDING_FARM, {
      built: 0,
      components: {
        Position: positionOfNode(51, 20),
        UnderConstruction: { labor: 0 },
        Stockpile: { amounts: [[GOOD_WOOD, 1]] },
      },
    });
    const pile = {
      id: 2,
      components: { Position: positionOfNode(49, 20), Stockpile: { amounts: [[GOOD_WOOD, 1]] } },
    };
    const courier = {
      id: 3,
      components: {
        Owner: { player: HUMAN_PLAYER },
        Settler: {},
        Position: positionOfNode(51, 20),
        SupplyRun: { site: 1, goodType: GOOD_WOOD, amount: 1 },
        Carrying: { goodType: GOOD_WOOD, amount: 1 },
      },
    };
    const reach: SignpostReachView = {
      key: 'boundary',
      player: HUMAN_PLAYER,
      settlements: [],
      doors: new Map([[1, { hx: 51, hy: 20 }]]),
      posts: [
        { id: 4, group: 4, area: { minX: 49, maxX: 49, minY: 20, maxY: 20, cells: new Uint8Array([1]) } },
      ],
    };
    const ctx = { ...sandboxCtx(), signpostReach: () => reach };
    const wood = (entities: Parameters<typeof panelSnapshotOf>[0]) =>
      buildingModel(entities, 1, ctx).construction?.rows.find((row) => row.goodType === GOOD_WOOD);
    expect(wood([site, pile, courier])).toMatchObject({ delivered: 1, inbound: 1, unsourced: false });
    expect(wood([site, courier])).toMatchObject({ delivered: 1, inbound: 1, unsourced: true });
  });
});

describe('building orders', () => {
  const copy = messages().hud.buildingPanel;

  const orders = (patch: Partial<BuildingOrdersModel>): BuildingOrdersModel => ({
    upgrade: {
      typeId: 3,
      level: 2,
      control: true,
      cost: [{ goodType: 1, label: 'Drewno', amount: 4 }],
      further: [],
    },
    cancelUpgrade: false,
    alarm: null,
    rally: null,
    hire: { jobType: JOB_CARRIER, label: 'Tragarz' },
    ...patch,
  });

  it('fades a refused tile in its place with the reason, and sets Cancel where Upgrade stood', () => {
    const refused = orderViews({
      orders: orders({
        upgrade: { typeId: 3, level: 2, control: copy.upgradeUnfinished, cost: [], further: [] },
        hire: null,
      }),
      name: 'Dom',
      construction: null,
      templeFire: null,
      tradeOfferPostable: false,
    });
    expect(refused.map((view) => view.order)).toEqual(['workers', 'knowledge', 'demolish', 'upgrade']);
    expect(refused[0]).toMatchObject({ enabled: false, tooltip: copy.hireNone });
    expect(refused[3]).toMatchObject({ enabled: false, tooltip: copy.upgradeUnfinished });
    expect(
      orderViews({
        orders: orders({ cancelUpgrade: true }),
        name: 'Dom',
        construction: null,
        templeFire: null,
        tradeOfferPostable: false,
      })[3]?.order,
    ).toBe('cancelUpgrade');
  });

  it('adds the trade offer tile to an own finished storehouse before Demolish', () => {
    const views = orderViews({
      orders: orders({}),
      name: 'Młyn',
      construction: null,
      templeFire: null,
      tradeOfferPostable: true,
    });
    expect(views.map((view) => view.order)).toEqual([
      'workers',
      'knowledge',
      'tradeOffer',
      'demolish',
      'upgrade',
    ]);
    expect(views[2]).toMatchObject({
      label: copy.orders.tradeOffer,
      tooltip: copy.offerNew,
      enabled: true,
      danger: false,
    });
  });

  it("turns the presses into the building's commands, asks before a demolition, refuses another seat's house", async () => {
    const sent: PlayerCommand[] = [];
    const cues: string[] = [];
    const answers = [false, true];
    const asked: string[] = [];
    const selected: (readonly number[])[] = [];
    const snapshot = panelSnapshotOf([
      buildingEntity(1, BUILDING_HEADQUARTERS),
      buildingEntity(2, BUILDING_HEADQUARTERS, { components: { Owner: { player: 1 } } }),
      buildingEntity(3, BUILDING_WATCHTOWER),
    ]);
    const actions = buildingPanelActions({
      snapshot: () => snapshot,
      content: createSceneSim(sandboxScene).content,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      enqueue: (command) => sent.push(command) > 0,
      cue: (cue) => cues.push(cue),
      selectGroup: (ids) => selected.push(ids),
      armRallyPoint: () => {},
      confirm: (question) => {
        asked.push(`${question.title}: ${question.message}`);
        return Promise.resolve(answers.shift() ?? false);
      },
    });
    actions.upgrade(1, BUILDING_HOME_04);
    actions.setAlarm(1, true);
    actions.setAlarmEverywhere(1, true);
    actions.setAlarmEverywhere(2, true);
    actions.demolish(2, 'Obca');
    actions.demolish(1, 'Kwatera');
    actions.demolish(1, 'Kwatera');
    actions.setHouseholdGoodUse(HUMAN_PLAYER, 'lodging', false);
    actions.setHouseholdGoodUse(1, 'lodging', false);
    actions.setStorageMinimum(HUMAN_PLAYER, GOOD_WOOD, 30);
    actions.setStorageMinimum(1, GOOD_WOOD, 30);
    actions.releaseGarrison(2, [8]);
    actions.releaseGarrison(1, [6, 7]);
    await Promise.resolve();
    const question = `${copy.demolishTitle}: ${formatMessage(copy.demolishQuestion, { name: 'Kwatera' })}`;
    expect(asked).toEqual([question, question]);
    expect(sent).toEqual([
      { kind: 'upgradeBuilding', building: 1 as Entity, target: BUILDING_HOME_04 },
      { kind: 'setDefenceMode', building: 1 as Entity, enabled: true },
      { kind: 'setDefenceMode', building: 1 as Entity, enabled: true },
      { kind: 'setDefenceMode', building: 3 as Entity, enabled: true },
      { kind: 'setHouseholdGoodUse', player: HUMAN_PLAYER, effect: 'lodging', allowed: false },
      { kind: 'setStorageMinimum', player: HUMAN_PLAYER, goodType: GOOD_WOOD, amount: 30 },
      { kind: 'unassignWorker', entity: 6 as Entity },
      { kind: 'unassignWorker', entity: 7 as Entity },
      { kind: 'demolish', building: 1 as Entity },
    ]);
    expect(selected).toEqual([[6, 7]]);
    expect(cues).toEqual([
      'confirm',
      'confirm',
      'confirm',
      'fail',
      'fail',
      'confirm',
      'confirm',
      'confirm',
      'fail',
      'confirm',
      'fail',
      'fail',
      'confirm',
    ]);
  });
});

describe('building rally orders', () => {
  it('arms the planting for an own barracks and clears its flag, and refuses a stranger’s', () => {
    const sent: PlayerCommand[] = [];
    const armed: number[] = [];
    const cues: string[] = [];
    const snapshot = panelSnapshotOf([
      buildingEntity(1, BUILDING_BARRACKS),
      buildingEntity(2, BUILDING_BARRACKS, { components: { Owner: { player: 1 } } }),
    ]);
    const actions = buildingPanelActions({
      snapshot: () => snapshot,
      content: createSceneSim(sandboxScene).content,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      enqueue: (command) => sent.push(command) > 0,
      cue: (cue) => cues.push(cue),
      selectGroup: () => {},
      armRallyPoint: (building) => armed.push(building),
      confirm: () => Promise.resolve(false),
    });
    actions.armRallyPoint(1);
    actions.armRallyPoint(2);
    actions.clearRallyPoint(1);
    actions.clearRallyPoint(2);
    expect(armed).toEqual([1]);
    expect(sent).toEqual([{ kind: 'clearRallyPoint', building: 1 as Entity }]);
    expect(cues).toEqual(['confirm', 'fail', 'confirm', 'fail']);
  });
});
