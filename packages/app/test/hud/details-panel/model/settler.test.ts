import {
  BUILDING_FARM,
  BUILDING_HOME_00,
  BUILDING_JOINERY,
  BUILDING_WAREHOUSE_00,
  GOOD_IRON,
  GOOD_WOOD,
  JOB_FARMER_SLOT,
  VEHICLE_HANDCART,
} from '@open-northland/content/catalog/ids/index';
import {
  JOB_BUILDER,
  JOB_CARRIER,
  JOB_CIVILIST,
  JOB_COLLECTOR,
  JOB_FISHER,
  JOB_HERO,
  JOB_HERO_SWORD,
  JOB_HUNTER,
  JOB_SCOUT,
  JOB_SOLDIER,
  JOB_TRADER,
} from '@open-northland/content/catalog/jobs';
import { formatMessage, goodName, messages } from '@open-northland/i18n';
import { type EntitySnapshot, systems, TRADE_LIMIT_NONE, type TraderView } from '@open-northland/sim';
import { installPetNames, petNamesOf } from '@open-northland/world/game/character-names/pet-names';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { postFlagTradeOf } from '@open-northland/world/game/snapshot/index';
import { vehicleLabel } from '@open-northland/world/game/technology';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { afterEach, describe, expect, it } from 'vitest';
import { goodLabel } from '../../../../src/hud/details-panel/model/context.js';
import {
  buildUnitPanelModel,
  PRODUCTION_UNLIMITED,
  type SettlerPanelModel,
  type SettlerWorkStatus,
  type UnitPanelModelContext,
} from '../../../../src/hud/details-panel/model/index.js';
import { buildingEntity, sandboxCtx, snapshotOf } from '../../../support/sandbox.js';

const SETTLER = 1;
/** Bjarni's number in the heroes lane. */
const BJARNI = 3;
const PARTNER = 2;
const CHILD = 3;
const HOME = 10;
const WORKSHOP = 11;
const OTHER_SEAT = 3;
const CART = 12;
const SHIP = 13;
const WOOD_ABOARD = 3;
const IRON_ABOARD = 2;
/** An import mark's fill ceiling and source reserve, in units. */
const IRON_CEILING = 10;
const IRON_RESERVE = 2;
/** The agreement limits the foreign route carries: give good kept back, take good filled up to. */
const AGREEMENT_KEEP = 3;
const AGREEMENT_UP_TO = 12;
/** A half-cell node a lost settler's refused way led to. */
const LOST_GOAL = 345;

const owned = (components: Record<string, unknown>): Record<string, unknown> => ({
  Owner: { player: HUMAN_PLAYER },
  ...components,
});

function settlerModel(
  entities: readonly EntitySnapshot[],
  ctx: UnitPanelModelContext = sandboxCtx(),
  id = SETTLER,
): SettlerPanelModel {
  const model = buildUnitPanelModel(snapshotOf(entities), new Set([id]), ctx);
  if (model.kind !== 'settler') throw new Error(`expected a settler model, got ${model.kind}`);
  return model;
}

/** A sandbox workshop with at least two products whose operator crafts (no gather drive): its type,
 *  the operator trade and the products in recipe order. */
function workshop(ctx: UnitPanelModelContext): { type: number; operator: number; products: number[] } {
  const carrier = (jobType: number) =>
    ctx.jobs.some((j) => j.typeId === jobType && systems.isCarrierJobRow(j));
  for (const def of ctx.buildings) {
    const products = def.recipes.flatMap((recipe) =>
      recipe.outputs[0] === undefined ? [] : [recipe.outputs[0].goodType],
    );
    const operator = def.workers.find((slot) => !carrier(slot.jobType))?.jobType;
    if (products.length < 2 || operator === undefined) continue;
    const probe = buildUnitPanelModel(
      snapshotOf([
        buildingEntity(WORKSHOP, def.typeId),
        {
          id: SETTLER,
          components: owned({
            Settler: { tribe: 1, jobType: operator },
            JobAssignment: { workplace: WORKSHOP },
          }),
        },
      ]),
      new Set([SETTLER]),
      ctx,
    );
    if (probe.kind === 'settler' && probe.production?.kind === 'craft')
      return { type: def.typeId, operator, products };
  }
  throw new Error('the sandbox has no two-product workshop');
}

describe('the settler panel model', () => {
  afterEach(() => installPetNames(petNamesOf()));

  it('names a settler by the player’s own name over the generated one, and the map name over both', () => {
    const pet = petNamesOf();
    installPetNames(pet);
    pet.set({ entity: SETTLER, pool: 'viking-female', raw: 'Ragna' }, 'Bjorn');
    const named = settlerModel([
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          NameIdentity: { pool: 'viking-female', name: 'Ragna' },
        }),
      },
    ]);
    expect(named.name).toBe('Bjorn (Ragna)');

    const scripted = settlerModel(
      [
        {
          id: SETTLER,
          components: owned({
            Settler: { tribe: 1, jobType: JOB_COLLECTOR },
            NameIdentity: { pool: 'viking-female', name: 'Ragna' },
            ScriptedName: { stringId: 7 },
          }),
        },
      ],
      { ...sandboxCtx(), mapText: (id) => (id === 7 ? 'Ykol' : undefined) },
    );
    expect(scripted.name).toBe('Ykol');
  });

  it('offers a rename for the seat’s own person alone, not a hero, a scripted character or a kept animal', () => {
    // The sandbox declares no hero, so one is added the way a mission map's content carries it.
    const base = sandboxCtx();
    const soldier = base.jobs.find((job) => job.typeId === JOB_SOLDIER);
    if (soldier === undefined) throw new Error('the sandbox has no soldier');
    const ctx = {
      ...base,
      jobs: [
        ...base.jobs,
        {
          ...soldier,
          id: 'hero_sword_bjarni',
          typeId: JOB_HERO_SWORD,
          plays: { profession: JOB_HERO, hero: BJARNI },
        },
      ],
    };
    const person = { Settler: { tribe: 1, jobType: JOB_COLLECTOR }, Person: { person: true } };
    const renameOf = (components: Record<string, unknown>) =>
      settlerModel([{ id: SETTLER, components: owned(components) }], ctx).rename;
    expect(renameOf(person)).toEqual({ given: '' });
    expect(
      renameOf({ ...person, Settler: { tribe: 1, jobType: JOB_HERO }, Hero: { hero: BJARNI } }),
    ).toBeNull();
    expect(renameOf({ ...person, ScriptedName: { stringId: 7 } })).toBeNull();
    expect(renameOf({ Settler: { tribe: 1, jobType: JOB_COLLECTOR } })).toBeNull();
  });

  it('links the workplace, the home, the spouse and the growing child by entity id', () => {
    const model = settlerModel([
      buildingEntity(HOME, BUILDING_HOME_00),
      buildingEntity(WORKSHOP, BUILDING_JOINERY),
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          JobAssignment: { workplace: WORKSHOP },
          Residence: { home: HOME },
          Marriage: { spouse: PARTNER, child: CHILD },
        }),
      },
      {
        id: PARTNER,
        components: owned({ Settler: { tribe: 1, jobType: JOB_CIVILIST }, Female: { female: true } }),
      },
      { id: CHILD, components: owned({ Settler: { tribe: 1, jobType: JOB_COLLECTOR }, Age: { ticks: 0 } }) },
    ]);
    expect(model.role).toBe('worker');
    expect(model.workplace).toMatchObject({ target: { id: WORKSHOP }, assign: true, remove: true });
    expect(model.home).toMatchObject({ target: { id: HOME }, assign: true, remove: true });
    expect(model.family?.partner?.id).toBe(PARTNER);
    expect(model.family?.child?.id).toBe(CHILD);
    expect(model.family?.marry).toBeNull();
  });

  it("offers to centre on a flag gatherer's flag from the work row", () => {
    const gatherer = (components: Record<string, unknown>): SettlerPanelModel =>
      settlerModel([
        { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_COLLECTOR }, ...components }) },
      ]);
    expect(gatherer({ WorkFlag: { flag: 77, radius: 32 } }).workplace?.centreFlag).toBe(77);
    expect(gatherer({}).workplace?.centreFlag).toBeNull();
  });

  it('gives a posted carrier or extractor the work area row, with the remove button once a flag stands', () => {
    const content = sandboxContent();
    const ctx: UnitPanelModelContext = {
      ...sandboxCtx(),
      postFlagTrade: (snapshot, ent) => postFlagTradeOf(content, snapshot, ent),
    };
    const posted = (
      jobType: number,
      components: Record<string, unknown> = {},
      post = BUILDING_WAREHOUSE_00,
    ): EntitySnapshot[] => [
      buildingEntity(WORKSHOP, post),
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType },
          JobAssignment: { workplace: WORKSHOP },
          ...components,
        }),
      },
    ];
    expect(settlerModel(posted(JOB_CARRIER), ctx).workArea).toEqual({
      trade: 'carrier',
      flag: null,
      assign: true,
      remove: null,
    });
    expect(settlerModel(posted(JOB_CARRIER, { HaulFlag: { flag: 99, radius: 32 } }), ctx).workArea).toEqual({
      trade: 'carrier',
      flag: 99,
      assign: true,
      remove: true,
    });
    expect(settlerModel(posted(JOB_FISHER), ctx).workArea?.trade).toBe('fisher');
    expect(settlerModel(posted(JOB_FARMER_SLOT, {}, BUILDING_FARM), ctx).workArea?.trade).toBe('farmer');
    expect(settlerModel(posted(JOB_CARRIER, {}, BUILDING_FARM), ctx).workArea).toBeNull();
    expect(settlerModel(posted(JOB_SCOUT), ctx).workArea).toBeNull();
    const unposted = settlerModel(
      [
        {
          id: SETTLER,
          components: owned({
            Settler: { tribe: 1, jobType: JOB_FISHER },
            WorkFlag: { flag: 99, radius: 32 },
          }),
        },
      ],
      ctx,
    );
    expect(unposted.workArea).toBeNull();
  });

  it("keeps a posted extractor's Workplace pick to buildings once his post takes a flag of its own", () => {
    const content = sandboxContent();
    const usesWorkFlag = (jobType: number): boolean => systems.jobUsesWorkFlag({ content }, jobType);
    const extractor = (posted: boolean): SettlerPanelModel =>
      settlerModel(
        [
          buildingEntity(WORKSHOP, BUILDING_WAREHOUSE_00),
          {
            id: SETTLER,
            components: owned({
              Settler: { tribe: 1, jobType: JOB_COLLECTOR },
              ...(posted ? { JobAssignment: { workplace: WORKSHOP } } : {}),
            }),
          },
        ],
        {
          ...sandboxCtx(),
          usesWorkFlag,
          postFlagTrade: (snapshot, ent) => postFlagTradeOf(content, snapshot, ent),
        },
      );
    expect(extractor(false).workplace?.flag).toBe(true);
    expect(extractor(true).workplace?.flag).toBe(false);
  });

  it("tells both spouses what holds the wife's child order", () => {
    const couple = (blocked: string | undefined): EntitySnapshot[] => [
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          Marriage: { spouse: PARTNER, child: null },
        }),
      },
      {
        id: PARTNER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_CIVILIST },
          Female: { female: true },
          Marriage: { spouse: SETTLER, child: null },
          ChildOrder: { child: 'female', ...(blocked === undefined ? {} : { blocked }) },
        }),
      },
    ];
    const copy = messages().userMessages.familyBlocked;
    const husband = settlerModel(couple('husbandAway'));
    expect(husband.family?.childOnHold?.label).toBe(copy.short.husbandAway);
    expect(husband.family?.childOnHold?.tooltip).toContain(husband.name);
    const wife = settlerModel(couple('husbandAway'), sandboxCtx(), PARTNER);
    expect(wife.family?.childOnHold?.tooltip.startsWith(wife.name)).toBe(true);
    expect(wife.status.detail).toBe(copy.short.husbandAway); // what she stands idle for
    expect(settlerModel(couple(undefined)).family?.childOnHold).toBeNull();
  });

  it('offers the partner search to a free grown man, fades it while he weds, keeps it from a soldier', () => {
    const single = settlerModel([
      { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_COLLECTOR } }) },
    ]);
    expect(single.family).toEqual({ partner: null, child: null, marry: true, childOnHold: null });

    const wedding = settlerModel([
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          Wedding: { partner: PARTNER, kissing: false },
        }),
      },
    ]);
    expect(wedding.family?.marry).toBe(messages().hud.settlerPanel.weddingUnderWay);

    const soldier = settlerModel([
      { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_SOLDIER } }) },
    ]);
    expect(soldier.role).toBe('soldier');
    expect(soldier.family?.marry).toBeNull();
    expect(soldier.workplace).toBeNull();
    expect(soldier.military).toEqual({ stance: null, regeneration: true });
  });

  it('reads a soldier whose eating and sleeping is forbidden', () => {
    const model = settlerModel([
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_SOLDIER },
          Stance: { mode: systems.MILITARY_MODE.DEFEND },
          NoRegeneration: { prohibited: true },
        }),
      },
    ]);
    expect(model.military).toEqual({ stance: systems.MILITARY_MODE.DEFEND, regeneration: false });
  });

  it("shows a builder's road or wall run, and none for another seat's builder", () => {
    const builder = (buildMode: Record<string, unknown>, owner = HUMAN_PLAYER) => ({
      id: SETTLER,
      components: {
        Owner: { player: owner },
        Settler: { tribe: 1, jobType: JOB_BUILDER },
        ...buildMode,
      },
    });
    expect(settlerModel([builder({ BuildMode: { kind: 'roads' } })]).buildRun).toBe('roads');
    expect(settlerModel([builder({ BuildMode: { kind: 'walls' } })]).buildRun).toBe('walls');
    expect(settlerModel([builder({})]).buildRun).toBeNull();
    expect(settlerModel([builder({ BuildMode: { kind: 'roads' } }, OTHER_SEAT)]).buildRun).toBeNull();
  });

  it('gives a man without a trade no workplace row', () => {
    const model = settlerModel([
      { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_CIVILIST } }) },
    ]);
    expect(model.role).toBe('civilian');
    expect(model.workplace).toBeNull();
    // Idle with no trade: the line says why, in amber.
    expect(model.status).toMatchObject({ state: 'idle', trouble: true });
    expect(model.status.detail).toBe(messages().hud.settlerPanel.idleReasons.noJob);
  });

  it('reads the craft counters, a missing product never stopping', () => {
    const ctx = sandboxCtx();
    const { type, operator, products } = workshop(ctx);
    const [first, second] = products;
    if (first === undefined || second === undefined) throw new Error('the workshop needs two products');
    const model = settlerModel(
      [
        buildingEntity(WORKSHOP, type),
        {
          id: SETTLER,
          components: owned({
            Settler: { tribe: 1, jobType: operator },
            JobAssignment: { workplace: WORKSHOP },
            ProductionCounters: { counters: [[first, 3]], cursor: 0 },
          }),
        },
      ],
      ctx,
    );
    expect(model.production?.kind).toBe('craft');
    const count = (good: number) => model.production?.rows.find((row) => row.goodType === good)?.count;
    expect(count(first)).toBe(3);
    expect(count(second)).toBe(PRODUCTION_UNLIMITED);
  });

  it('locks a product the technology tree has not opened, with the reason', () => {
    const ctx = sandboxCtx();
    const { type, operator, products } = workshop(ctx);
    const [locked] = products;
    const model = settlerModel(
      [
        buildingEntity(WORKSHOP, type),
        {
          id: SETTLER,
          components: owned({
            Settler: { tribe: 1, jobType: operator },
            JobAssignment: { workplace: WORKSHOP },
          }),
        },
      ],
      {
        ...ctx,
        technologyReason: (_snapshot, kind, typeId) =>
          kind === 'good' && typeId === locked ? 'Wymaga pieca' : null,
      },
    );
    expect(model.production?.rows.find((row) => row.goodType === locked)?.locked).toBe('Wymaga pieca');
  });

  it('names the product being made and the reason an idle tradesman waits, from the work status', () => {
    const ctx = sandboxCtx();
    const { type, operator, products } = workshop(ctx);
    const [good] = products;
    if (good === undefined) throw new Error('the workshop needs a product');
    const tradesman = (live: Record<string, unknown>): EntitySnapshot => ({
      id: SETTLER,
      components: owned({
        Settler: { tribe: 1, jobType: operator },
        JobAssignment: { workplace: WORKSHOP },
        ...live,
      }),
    });
    const withStatus = (status: SettlerWorkStatus): UnitPanelModelContext => ({
      ...ctx,
      workStatus: () => status,
    });
    const world = (live: Record<string, unknown>) => [buildingEntity(WORKSHOP, type), tradesman(live)];

    const working = settlerModel(
      world({ CurrentAtomic: {} }),
      withStatus({ kind: 'crafting', goodType: good }),
    );
    expect(working.status).toMatchObject({ state: 'working', trouble: false });
    expect(working.status.detail).toBe(goodLabel(ctx, good));

    const full = settlerModel(
      world({}),
      withStatus({
        kind: 'outputFull',
        outputs: [{ goodType: good, available: 20, capacity: 20, required: 1, destination: 'inReach' }],
      }),
    );
    expect(full.status).toMatchObject({ state: 'idle', trouble: true });
    expect(full.status.detail).toContain('20/20');
    expect(full.status.detail).toContain(goodLabel(ctx, good));

    const waiting = {
      kind: 'waitingInput',
      goodType: good,
      missingInputs: [
        { goodType: GOOD_WOOD, available: 1, required: 3, missing: 2, source: 'inReach', gatheredBy: null },
        { goodType: GOOD_IRON, available: 0, required: 1, missing: 1, source: 'inReach', gatheredBy: null },
      ],
    } as const;
    const waitingModel = settlerModel(world({}), withStatus(waiting));
    expect(waitingModel.status.detail).toBe(
      `${goodLabel(ctx, good)}: brakuje w warsztacie ${goodLabel(ctx, GOOD_WOOD)} ×2 (jest 1/3), ${goodLabel(ctx, GOOD_IRON)} ×1 (jest 0/1)`,
    );
    const fetching = settlerModel(world({ MoveGoal: { cell: 5 } }), withStatus(waiting));
    expect(fetching.status.state).toBe('walking');
    expect(fetching.status.detail).toBeNull();
  });

  it('reads a lost settler as lost, in amber, with the jump to its refused goal', () => {
    const copy = messages().hud;
    const lost = (
      goal: number | null,
      live: Record<string, unknown> = {},
      owner: Record<string, unknown> = { Owner: { player: HUMAN_PLAYER } },
    ) =>
      settlerModel(
        [
          {
            id: SETTLER,
            components: {
              ...owner,
              Settler: { tribe: 1, jobType: JOB_COLLECTOR },
              LostWay: { cutOff: true, since: 0, goal },
              ...live,
            },
          },
        ],
        { ...sandboxCtx(), diplomacyStance: () => 'neutral' },
      ).status;
    expect(lost(LOST_GOAL)).toMatchObject({
      state: 'lost',
      label: copy.statuses.lost.he,
      detail: copy.settlerPanel.lostDetail,
      trouble: true,
      lostGoal: LOST_GOAL,
    });
    expect(lost(LOST_GOAL, { Female: {} }).label).toBe(copy.statuses.lost.she);
    expect(lost(null).lostGoal).toBeNull(); // no single node was out of reach: nothing to jump to
    expect(lost(LOST_GOAL, {}, { Owner: { player: OTHER_SEAT } }).lostGoal).toBeNull(); // another seat's
    expect(lost(LOST_GOAL, {}, {}).lostGoal).toBe(LOST_GOAL); // an ownerless stray is nobody else's
  });

  it('keeps the signpost reason for a post beyond reach, which says how to mend it', () => {
    const copy = messages().hud.settlerPanel;
    const status = (kind: 'workplaceOutOfReach' | 'noWorkplace') =>
      settlerModel(
        [
          {
            id: SETTLER,
            components: owned({
              Settler: { tribe: 1, jobType: JOB_COLLECTOR },
              LostWay: { cutOff: true, since: 0, goal: LOST_GOAL },
            }),
          },
        ],
        { ...sandboxCtx(), workStatus: () => ({ kind }) },
      ).status;
    expect(status('workplaceOutOfReach')).toMatchObject({
      state: 'lost',
      detail: copy.idleReasons.workplaceOutOfReach,
    });
    expect(status('noWorkplace').detail).toBe(copy.lostDetail);
  });

  it('offers the jump while a cut-off settler is out on a meal or an errand, as the map marks it', () => {
    const errand = settlerModel([
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          LostWay: { cutOff: true, since: 0, goal: LOST_GOAL },
          MoveGoal: { cell: 5 },
        }),
      },
    ]).status;
    expect(errand).toMatchObject({ state: 'walking', lostGoal: LOST_GOAL });
  });

  it('shows another seat’s person read-only: health, workplace, owner line, no controls', () => {
    const model = settlerModel(
      [
        buildingEntity(WORKSHOP, BUILDING_JOINERY),
        {
          id: SETTLER,
          components: {
            Owner: { player: OTHER_SEAT },
            Settler: { tribe: 1, jobType: JOB_COLLECTOR },
            SettlerNeeds: { hunger: 0, fatigue: 0, enjoyment: 0, piety: 0, asOf: 0, drain: 'none' },
            Health: { hitpoints: 10, max: 10 },
            JobAssignment: { workplace: WORKSHOP },
            Residence: { home: HOME },
          },
        },
      ],
      { ...sandboxCtx(), diplomacyStance: () => 'neutral' },
    );
    expect(model.foreign).toBe(true);
    expect(model.rename).toBeNull();
    expect(model.bars.map((bar) => bar.label)).toEqual([messages().hud.health]);
    expect(model.workplace).toMatchObject({ target: { id: WORKSHOP }, assign: null, remove: null });
    expect(model.home).toBeNull();
    expect(model.family).toBeNull();
    expect(model.production).toBeNull();
    expect(model.equipmentRows).toEqual([]);
    expect(model.meta).toContain(`${OTHER_SEAT}`);
    expect(model.meta).toContain(messages().hud.diplomacyStances.neutral);
  });

  it('fades the controls of a settler a mission holds, with the reason', () => {
    const model = settlerModel([
      buildingEntity(HOME, BUILDING_HOME_00),
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType: JOB_COLLECTOR },
          Residence: { home: HOME },
          MissionBehaviour: { flags: 0xffff },
        }),
      },
    ]);
    expect(model.home?.assign).toBe(messages().hud.settlerPanel.scripted);
    expect(model.home?.remove).toBe(messages().hud.settlerPanel.scripted);
    expect(model.family?.marry).toBeNull();
  });

  it('gives a trader its route, its agreements as goods and the stop it heads to', () => {
    const ctx = sandboxCtx();
    const [giveGood, takeGood] = ctx.goods;
    if (giveGood === undefined || takeGood === undefined) throw new Error('sandbox has no goods');
    const view: TraderView = {
      stops: [
        {
          slot: 0,
          house: HOME as never,
          foreign: false,
          imports: [],
          offers: [],
          settlement: true,
          settles: true,
          sharesSettlement: false,
          settlementSuspended: false,
        },
        {
          slot: 1,
          house: WORKSHOP as never,
          foreign: true,
          imports: [],
          offers: [
            {
              source: 'map',
              id: 0,
              house: WORKSHOP as never,
              owner: OTHER_SEAT,
              remaining: null,
              giveGood: giveGood.typeId,
              giveAmount: 2,
              takeGood: takeGood.typeId,
              takeAmount: 1,
            },
          ],
          settlement: false,
          settles: false,
          sharesSettlement: false,
          settlementSuspended: false,
        },
      ],
      current: 1,
      offer: { source: 'map', id: 0 },
      agreementHolds: true,
      given: 0,
      received: 0,
      giveKeep: AGREEMENT_KEEP,
      takeUpTo: AGREEMENT_UP_TO,
      cart: null,
      cargo: [],
      ship: null,
      shipCargo: [],
      shipState: 'notNeeded',
    };
    const model = settlerModel(
      [
        buildingEntity(HOME, BUILDING_HOME_00),
        buildingEntity(WORKSHOP, BUILDING_JOINERY, { components: { Owner: { player: OTHER_SEAT } } }),
        { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_TRADER }, MoveGoal: {} }) },
      ],
      { ...ctx, traderView: () => view },
    );
    expect(model.trade?.offers).toMatchObject([
      {
        source: 'map',
        id: 0,
        house: WORKSHOP as number,
        owner: OTHER_SEAT,
        remaining: null,
        give: {
          amount: 2,
          goodType: giveGood.typeId,
          goodId: giveGood.id,
          label: goodName(giveGood),
        },
        take: {
          amount: 1,
          goodType: takeGood.typeId,
          goodId: takeGood.id,
          label: goodName(takeGood),
        },
        selected: true,
        affordable: true,
      },
    ]);
    expect(model.trade?.stops.map((stop) => stop.heading)).toEqual([false, true]);
    expect(model.trade?.stops.map((stop) => [stop.settlement, stop.settles])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(model.trade).toMatchObject({ giveKeep: AGREEMENT_KEEP, takeUpTo: AGREEMENT_UP_TO });
    expect(model.trade?.foreign).toBe(true);
    expect(model.trade?.stock).toBeNull();
    expect(model.trade?.transfers).toEqual([]);
    expect(model.status.state).toBe('walking');
    expect(model.status.detail).toContain(model.trade?.stops[1]?.label ?? '?');
  });

  it('gives a route of two own houses both stock tables and one transfer per marked good', () => {
    const ctx = sandboxCtx();
    const view: TraderView = {
      stops: [
        {
          slot: 0,
          house: HOME as never,
          foreign: false,
          imports: [{ good: GOOD_IRON, upTo: IRON_CEILING, keep: IRON_RESERVE }],
          offers: [],
          settlement: false,
          settles: false,
          sharesSettlement: false,
          settlementSuspended: false,
        },
        {
          slot: 1,
          house: WORKSHOP as never,
          foreign: false,
          imports: [{ good: GOOD_WOOD, upTo: 0, keep: 0 }],
          offers: [],
          settlement: false,
          settles: false,
          sharesSettlement: false,
          settlementSuspended: false,
        },
      ],
      current: 0,
      offer: null,
      agreementHolds: false,
      given: 0,
      received: 0,
      giveKeep: TRADE_LIMIT_NONE,
      takeUpTo: TRADE_LIMIT_NONE,
      cart: null,
      cargo: [],
      ship: null,
      shipCargo: [],
      shipState: 'notNeeded',
    };
    // Wood marked at A too: balanced, so it carries no limits.
    const both: TraderView = {
      ...view,
      stops: view.stops.map((stop) =>
        stop.slot === 0
          ? { ...stop, imports: [...stop.imports, { good: GOOD_WOOD, upTo: 0, keep: 0 }] }
          : stop,
      ),
    };
    const world = [
      buildingEntity(HOME, BUILDING_WAREHOUSE_00, {
        components: { Stockpile: { amounts: [[GOOD_WOOD, WOOD_ABOARD]] } },
      }),
      buildingEntity(WORKSHOP, BUILDING_WAREHOUSE_00),
      { id: SETTLER, components: owned({ Settler: { tribe: 1, jobType: JOB_TRADER } }) },
    ];
    const model = settlerModel(world, { ...ctx, traderView: () => view });
    const stock = model.trade?.stock;
    if (stock == null) throw new Error('expected both houses’ stock');
    const woodAtA = stock.a.find((row) => row.goodType === GOOD_WOOD);
    expect(woodAtA).toMatchObject({ amount: WOOD_ABOARD, label: goodLabel(ctx, GOOD_WOOD) });
    expect(woodAtA?.capacity).toBeGreaterThan(0);
    expect(stock.b.find((row) => row.goodType === GOOD_WOOD)?.amount).toBe(0);
    expect(model.trade?.transfers).toMatchObject(
      [
        { goodType: GOOD_WOOD, direction: 'toB', upTo: 0, keep: 0 },
        { goodType: GOOD_IRON, direction: 'toA', upTo: IRON_CEILING, keep: IRON_RESERVE },
      ].sort((x, y) => x.goodType - y.goodType),
    );
    const balanced = settlerModel(world, { ...ctx, traderView: () => both }).trade?.transfers;
    expect(balanced?.find((transfer) => transfer.goodType === GOOD_WOOD)?.direction).toBe('both');

    // Upgrading, a house shows the stock stashed on the marker, not the site's build goods.
    const [home, ...rest] = world;
    if (home === undefined) throw new Error('expected the home');
    const upgrading = {
      ...home,
      components: {
        ...home.components,
        Stockpile: { amounts: [[GOOD_IRON, 1]] },
        Upgrading: { savedStock: [[GOOD_WOOD, WOOD_ABOARD]], seeded: [] },
      },
    };
    const site = settlerModel([upgrading, ...rest], { ...ctx, traderView: () => view }).trade?.stock?.a;
    expect(site?.find((row) => row.goodType === GOOD_WOOD)?.amount).toBe(WOOD_ABOARD);
    expect(site?.find((row) => row.goodType === GOOD_IRON)?.amount).toBe(0);
  });

  it('treats the whole-map viewer as owning everyone', () => {
    const model = settlerModel(
      [
        {
          id: SETTLER,
          components: { Owner: { player: OTHER_SEAT }, Settler: { tribe: 1, jobType: JOB_COLLECTOR } },
        },
      ],
      {
        ...sandboxCtx(),
        viewer: {
          seat: () => HUMAN_PLAYER,
          wholeMap: () => true,
          sharedSight: () => false,
          version: () => 0,
        },
      },
    );
    expect(model.foreign).toBe(false);
    const watched = settlerModel(
      [
        {
          id: SETTLER,
          components: { Owner: { player: OTHER_SEAT }, Settler: { tribe: 1, jobType: JOB_COLLECTOR } },
        },
      ],
      { ...sandboxCtx(), viewer: fixedViewerSeat(HUMAN_PLAYER) },
    );
    expect(watched.foreign).toBe(true);
  });
});

describe('the settler panel’s Pojazd row', () => {
  const person = (jobType: number, components: Record<string, unknown> = {}): EntitySnapshot => ({
    id: SETTLER,
    components: owned({ Settler: { tribe: 1, jobType }, ...components }),
  });
  const cart = (lines: readonly [number, number][]): EntitySnapshot => ({
    id: CART,
    components: owned({
      Vehicle: {
        vehicleType: VEHICLE_HANDCART,
        passengers: [{ entity: SETTLER, inside: false }],
        vehicles: [],
      },
      VehicleStock: {
        lines: lines.map(([good, current]) => [good, { current, wanted: 0, reserved: 0 }]),
      },
    }),
  });
  const cartName = (ctx: UnitPanelModelContext): string => {
    const name = vehicleLabel({ vehicles: ctx.vehicles }, VEHICLE_HANDCART);
    if (name === undefined) throw new Error('the sandbox names no handcart');
    return name;
  };

  it('shows the row to the carrier, the trader, the soldier and the hero only', () => {
    // The sandbox declares no hero, so one is added the way a mission map's content carries it.
    const base = sandboxCtx();
    const soldier = base.jobs.find((job) => job.typeId === JOB_SOLDIER);
    if (soldier === undefined) throw new Error('the sandbox has no soldier');
    const ctx = {
      ...base,
      jobs: [
        ...base.jobs,
        // The sandbox's sim plays a hero as the hero profession's own job: it carries no hero lane.
        { ...soldier, id: 'hero_unarmed', typeId: JOB_HERO, plays: { profession: JOB_HERO, hero: BJARNI } },
      ],
    };
    const people = [JOB_CARRIER, JOB_TRADER, JOB_SOLDIER].map((job) => person(job));
    for (const who of [...people, person(JOB_HERO, { Hero: { hero: BJARNI } })]) {
      expect(settlerModel([who], ctx).vehicle, `job ${JSON.stringify(who.components.Settler)}`).toEqual({
        target: null,
        assign: true,
        remove: null,
      });
    }
    for (const job of [JOB_COLLECTOR, JOB_SCOUT, JOB_HUNTER, JOB_CIVILIST]) {
      expect(settlerModel([person(job)], ctx).vehicle, `job ${job}`).toBeNull();
    }
  });

  it('links the vehicle ridden, with its hold in the tooltip, and offers the way off', () => {
    const ctx = sandboxCtx();
    const loaded = settlerModel(
      [
        person(JOB_CARRIER, { Rider: { vehicle: CART, boarding: false } }),
        cart([
          [GOOD_WOOD, WOOD_ABOARD],
          [GOOD_IRON, IRON_ABOARD],
        ]),
      ],
      ctx,
    );
    const copy = messages().hud.settlerPanel;
    const goods = [
      formatMessage(copy.vehicleLoadGood, { amount: WOOD_ABOARD, good: goodLabel(ctx, GOOD_WOOD) }),
      formatMessage(copy.vehicleLoadGood, { amount: IRON_ABOARD, good: goodLabel(ctx, GOOD_IRON) }),
    ].join(', ');
    expect(loaded.vehicle).toEqual({
      target: {
        id: CART,
        label: cartName(ctx),
        load: formatMessage(copy.vehicleLoad, { vehicle: cartName(ctx), goods }),
      },
      assign: true,
      remove: true,
    });

    const empty = settlerModel(
      [person(JOB_TRADER, { Rider: { vehicle: CART, boarding: true } }), cart([[GOOD_WOOD, 0]])],
      ctx,
    );
    expect(empty.vehicle?.target?.load).toBe(
      formatMessage(copy.vehicleLoad, { vehicle: cartName(ctx), goods: copy.vehicleEmpty }),
    );
  });

  it('frames the vehicle ridden, and the ship carrying it, once the rider has left the map', () => {
    const rider = person(JOB_CARRIER, { Rider: { vehicle: CART, boarding: false } });
    expect(settlerModel([rider, cart([])]).aboard).toEqual({ vehicle: CART, carrier: null });

    const shipped = cart([]);
    const onShip: EntitySnapshot = {
      ...shipped,
      components: {
        ...shipped.components,
        Vehicle: { ...(shipped.components.Vehicle as Record<string, unknown>), carrier: SHIP },
      },
    };
    const ship: EntitySnapshot = {
      id: SHIP,
      components: owned({ Vehicle: { passengers: [], vehicles: [CART] } }),
    };
    expect(settlerModel([rider, onShip, ship]).aboard).toEqual({ vehicle: CART, carrier: SHIP });

    // Still walking to the door: the person stands on the map and is framed there.
    const boarding = person(JOB_CARRIER, {
      Rider: { vehicle: CART, boarding: true },
      Position: { x: 0, y: 0 },
    });
    expect(settlerModel([boarding, cart([])]).aboard).toBeNull();
  });

  it('hides the row from another seat and fades it for a settler a mission holds', () => {
    const foreign = settlerModel([
      {
        id: SETTLER,
        components: { Owner: { player: OTHER_SEAT }, Settler: { tribe: 1, jobType: JOB_SOLDIER } },
      },
    ]);
    expect(foreign.vehicle).toBeNull();
    const held = settlerModel([person(JOB_SOLDIER, { MissionBehaviour: { flags: 0xffff } })]);
    expect(held.vehicle?.assign).toBe(messages().hud.settlerPanel.scripted);
  });
});

describe('religion bar action permission', () => {
  it.each([
    ['a man', JOB_CIVILIST, {}],
    ['a woman', JOB_CIVILIST, { Female: { female: true } }],
    ['a soldier', JOB_SOLDIER, {}],
  ] as const)('uses the job permission for %s', (_who, jobType, sex) => {
    const model = settlerModel([
      {
        id: SETTLER,
        components: owned({
          Settler: { tribe: 1, jobType },
          ...sex,
          Person: {},
          SettlerNeeds: { hunger: 0, fatigue: 0, enjoyment: 0, piety: 0, asOf: 0, drain: 'none' },
        }),
      },
    ]);
    const religion = model.bars.find((bar) => bar.label === messages().hud.religion);
    expect(religion).toBeDefined();
    expect(religion?.need).toBe(jobType === JOB_CIVILIST && !('Female' in sex) ? 'piety' : undefined);
  });
});
