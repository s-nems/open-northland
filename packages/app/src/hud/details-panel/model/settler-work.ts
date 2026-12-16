import { formatMessage, messages } from '@open-northland/i18n';
import { entityById, TICKS_PER_SECOND, type WorldSnapshot } from '@open-northland/sim';
import { buildingDef, buildingTitle } from '@open-northland/world/game/names';
import { learningGateOf, num, type SnapshotEntity } from '@open-northland/world/game/snapshot/index';
import { technologyLabel } from '@open-northland/world/game/technology';
import {
  type BuildingDef,
  type Comp,
  goodDef,
  goodLabel,
  isCarrierJob,
  PRODUCTION_UNLIMITED,
  type UnitPanelModelContext,
} from './context.js';
import { type GoodGate, HIDDEN, harvestableGoodsFor, settlerGoodGate } from './good-gate.js';

/** Where the settler works: a building the link selects, or a place with no building (a work flag). */
export interface SettlerPlace {
  readonly id: number | null;
  readonly label: string;
}

/** One product row: a good the trade may make or gather here. */
export interface SettlerProductionRow {
  readonly goodType: number;
  readonly goodId?: string;
  readonly label: string;
  /** Why the settler may not make it yet (the tooltip of its lock), null once earned. */
  readonly locked: string | null;
  /** The product's counter, 0..`PRODUCTION_UNLIMITED`, for a crafted and a gathered good alike. */
  readonly count: number;
}

/** The Production section: a craft operator's products in recipe order, or a gatherer's goods in catalog
 *  order, each with its counter. */
export interface SettlerProductionModel {
  readonly kind: 'craft' | 'gather';
  readonly rows: readonly SettlerProductionRow[];
}

/** What the worker is set to make: the running products, with `all` when every open one runs and
 *  there is more than one to choose from. */
export interface ProductSelection {
  readonly all: boolean;
  readonly running: readonly SettlerProductionRow[];
}

/** The products `ent`'s Production counters leave running; null without products to set or with every
 *  one stopped. */
export function settlerProductSelection(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
): ProductSelection | null {
  const { production } = settlerWork(ctx, snapshot, ent.components, learningGateOf(snapshot, ent));
  const open = production?.rows.filter((row) => row.locked === null) ?? [];
  const running = open.filter((row) => row.count > 0);
  if (running.length === 0) return null;
  return { all: running.length === open.length && open.length > 1, running };
}

/** The selection in words: the products' names, or one word while every open one runs. */
export function productSelectionLabel(selection: ProductSelection): string {
  if (selection.all) return messages().hud.hoverCard.allProducts;
  return selection.running.map((row) => row.label).join(', ');
}

/** The settler's components `settlerWork` reads; a change to any other leaves the selection standing. */
const SELECTION_COMPONENTS = [
  'Settler',
  'Owner',
  'SettlerProgress',
  'ProductionCounters',
  'WorkFlag',
  'JobAssignment',
  'SiteAssignment',
  'TrainingOrder',
] as const;

/** The `Building` components of the places those point at, whose type picks the recipes. */
function placeBuildings(snapshot: WorldSnapshot, comps: Comp): unknown[] {
  const ids = [
    (comps.JobAssignment as { workplace?: unknown } | undefined)?.workplace,
    (comps.SiteAssignment as { site?: unknown } | undefined)?.site,
    (comps.TrainingOrder as { house?: unknown } | undefined)?.house,
  ];
  return ids.map((id) => entityById(snapshot, num(id) ?? -1)?.components.Building);
}

function selectionInputs(snapshot: WorldSnapshot, ent: SnapshotEntity): unknown[] {
  return [
    ...SELECTION_COMPONENTS.map((name) => ent.components[name]),
    ...placeBuildings(snapshot, ent.components),
    learningGateOf(snapshot, ent),
  ];
}

interface HeldSelection<T> {
  readonly inputs: readonly unknown[];
  readonly version: number;
  readonly value: T;
}

/**
 * A per-tick cached read of one settler's answer: the value is kept while every input is the same
 * object as before and `version` (the technology answers it gates on) holds. A walking worker's
 * entity is new every tick, but the snapshot keeps every component nobody wrote. Settlers missing
 * from a pass are dropped at the next one.
 */
function createCachedRead<T>(
  compute: (snapshot: WorldSnapshot, ent: SnapshotEntity) => T,
  version: () => number,
): (snapshot: WorldSnapshot, ent: SnapshotEntity) => T {
  let pass: WorldSnapshot | null = null;
  let current = new Map<number, HeldSelection<T>>();
  let previous = new Map<number, HeldSelection<T>>();
  return (snapshot, ent) => {
    if (snapshot !== pass) {
      pass = snapshot;
      previous = current;
      current = new Map();
    }
    const inputs = selectionInputs(snapshot, ent);
    const at = version();
    const held = current.get(ent.id) ?? previous.get(ent.id);
    const kept =
      held !== undefined &&
      held.version === at &&
      held.inputs.every((input, index) => input === inputs[index]);
    const value = kept ? held.value : compute(snapshot, ent);
    current.set(ent.id, kept ? held : { inputs, version: at, value });
    return value;
  };
}

export function createProductSelectionCache(
  ctx: UnitPanelModelContext,
  version: () => number,
): (snapshot: WorldSnapshot, ent: SnapshotEntity) => ProductSelection | null {
  return createCachedRead((snapshot, ent) => settlerProductSelection(ctx, snapshot, ent), version);
}

/**
 * `settlerWork`'s production section per settler, cached like the selection: what the worker's own
 * panel lists, counters included, so a building's staff wells can name each worker's running set
 * without recomputing it every tick.
 */
export function createProductionModelCache(
  ctx: UnitPanelModelContext,
  version: () => number,
): (snapshot: WorldSnapshot, ent: SnapshotEntity) => SettlerProductionModel | null {
  return createCachedRead(
    (snapshot, ent) => settlerWork(ctx, snapshot, ent.components, learningGateOf(snapshot, ent)).production,
    version,
  );
}

export interface SettlerWorkModel {
  readonly place: SettlerPlace | null;
  readonly production: SettlerProductionModel | null;
  /** A lesson in progress, which the status line names. */
  readonly lesson: string | null;
}

const NO_WORK: SettlerWorkModel = { place: null, production: null, lesson: null };

/**
 * The settler's place of work and what it makes there. A gatherer's goods follow the sim's forage
 * filter (what the workplace stocks, a good's edible form counting too), a craft operator's the
 * workplace's recipes; a product not yet earned stays listed with the reason it is locked.
 */
export function settlerWork(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  comps: Comp,
  learningGate: number | null,
): SettlerWorkModel {
  const training = comps.TrainingOrder as
    | { house?: unknown; drillTicksLeft?: number; lesson?: { kind: 'job' | 'good'; typeId: number } }
    | undefined;
  if (training?.lesson !== undefined) {
    const house = num(training.house);
    const houseType = num(
      (entityById(snapshot, house ?? -1)?.components.Building as { buildingType?: unknown } | undefined)
        ?.buildingType,
    );
    return {
      place: {
        id: house ?? null,
        label: houseType === undefined ? messages().hud.schoolTitle : buildingTitle(ctx, houseType),
      },
      production: null,
      lesson: formatMessage(messages().hud.schoolProgress, {
        target: technologyLabel(ctx, training.lesson.kind, training.lesson.typeId),
        seconds: Math.ceil(Math.max(0, training.drillTicksLeft ?? 0) / TICKS_PER_SECOND),
      }),
    };
  }
  const settlerComp = comps.Settler as { tribe?: unknown; jobType?: unknown } | undefined;
  const jobType = num(settlerComp?.jobType);
  const tribe = num(settlerComp?.tribe) ?? 0;
  const owner = num((comps.Owner as { player?: unknown } | undefined)?.player);
  const experienceGate = settlerGoodGate(ctx, comps, learningGate);
  const counters = productionCounters(comps);
  // A trade the player cannot set the production of (the hunter) lists no products: the sim ignores
  // its counters, so a row would promise a choice that changes nothing.
  const chooses = ctx.jobs.find((job) => job.typeId === jobType)?.changesProduction !== false;

  if (comps.WorkFlag !== undefined) {
    const goods = harvestableGoodsFor(ctx, jobType);
    return {
      place: { id: null, label: messages().hud.workFlag },
      production: chooses ? gatherProduction(ctx, goods, experienceGate, counters) : null,
      lesson: null,
    };
  }
  const siteAssignment = comps.SiteAssignment as { site?: unknown; pinned?: unknown } | undefined;
  const pinnedSiteId = siteAssignment?.pinned === true ? num(siteAssignment.site) : undefined;
  const pinnedType = num(
    (entityById(snapshot, pinnedSiteId ?? -1)?.components.Building as { buildingType?: unknown } | undefined)
      ?.buildingType,
  );
  if (pinnedSiteId !== undefined && pinnedType !== undefined) {
    return {
      place: { id: pinnedSiteId, label: buildingTitle(ctx, pinnedType) },
      production: null,
      lesson: null,
    };
  }
  const workplaceId = num((comps.JobAssignment as { workplace?: unknown } | undefined)?.workplace);
  if (workplaceId === undefined) return NO_WORK;
  const rawType = num(
    (entityById(snapshot, workplaceId)?.components.Building as { buildingType?: unknown } | undefined)
      ?.buildingType,
  );
  const def = buildingDef(ctx, rawType);
  const place: SettlerPlace = { id: workplaceId, label: buildingTitle(ctx, rawType) };
  if (!chooses) return { place, production: null, lesson: null };
  // The gather list wins over the craft list: such a job runs the sim's gather drive, never the craft
  // loop.
  const harvestable = harvestableGoodsFor(ctx, jobType);
  if (harvestable.length > 0) {
    const stocks = gatheredGoodFilter(ctx, def);
    const stocked = harvestable.filter((good) => stocks(good.typeId));
    const production = gatherProduction(ctx, stocked, experienceGate, counters);
    if (production !== null) return { place, production, lesson: null };
  }
  const craftGate: GoodGate = (goodType) => {
    const gate = experienceGate(goodType);
    if (gate === HIDDEN) return HIDDEN;
    return ctx.technologyReason?.(snapshot, 'good', goodType, tribe, owner) ?? gate;
  };
  return { place, production: craftProduction(ctx, def, jobType, counters, craftGate), lesson: null };
}

type GoodEntry = UnitPanelModelContext['goods'][number];

function productRow(
  ctx: UnitPanelModelContext,
  goodType: number,
  locked: string | null,
  count: number,
): SettlerProductionRow {
  const id = goodDef(ctx, goodType)?.id;
  return {
    goodType,
    label: goodLabel(ctx, goodType),
    locked,
    count,
    ...(id !== undefined ? { goodId: id } : {}),
  };
}

/** A gatherer's goods with their counters (a good without an entry never stops), or null for none. */
function gatherProduction(
  ctx: UnitPanelModelContext,
  goods: readonly GoodEntry[],
  gate: GoodGate,
  counters: ReadonlyMap<number, number>,
): SettlerProductionModel | null {
  const rows = goods.flatMap((good) => {
    const locked = gate(good.typeId);
    if (locked === HIDDEN) return [];
    return [productRow(ctx, good.typeId, locked, counters.get(good.typeId) ?? PRODUCTION_UNLIMITED)];
  });
  return rows.length === 0 ? null : { kind: 'gather', rows };
}

/**
 * The sim's forage filter for a gatherer employed at a house of this type: a good the house stocks, a
 * dish through its edible form. A type without stock slots leaves its gatherer unrestricted.
 */
export function gatheredGoodFilter(
  ctx: UnitPanelModelContext,
  def: BuildingDef | undefined,
): (goodType: number) => boolean {
  const slots = def?.stock ?? [];
  if (slots.length === 0) return () => true;
  const stored = new Set(slots.map((slot) => slot.goodType));
  return (goodType) => stored.has(goodType) || stored.has(ctx.edibleGoodForm?.(goodType) ?? goodType);
}

/** Whether `jobType` runs the craft at a house of this type, by the sim's `operatorJobSets`: a slot
 *  trade that is neither a carrier nor a gatherer, or any slot trade when that leaves none. */
export function operatesCraft(ctx: UnitPanelModelContext, def: BuildingDef, jobType: number): boolean {
  const operators = def.workers.filter(
    (slot) => !isCarrierJob(ctx, slot.jobType) && harvestableGoodsFor(ctx, slot.jobType).length === 0,
  );
  return (operators.length > 0 ? operators : def.workers).some((slot) => slot.jobType === jobType);
}

/** The products of a house's recipes in recipe order: each recipe's first output, the one the sim's
 *  production cycle names. */
export function craftedGoodTypes(def: BuildingDef): number[] {
  return def.recipes.flatMap((recipe) => recipe.outputs[0]?.goodType ?? []);
}

/**
 * A craft operator's products with their counters, or null when there is nothing to choose. A product
 * missing from `ProductionCounters` never stops, as does every product of an operator without the
 * component.
 */
function craftProduction(
  ctx: UnitPanelModelContext,
  def: ReturnType<typeof buildingDef>,
  jobType: number | undefined,
  counters: ReadonlyMap<number, number>,
  gate: GoodGate,
): SettlerProductionModel | null {
  if (def === undefined || jobType === undefined || !operatesCraft(ctx, def, jobType)) return null;
  const rows = craftedGoodTypes(def).flatMap((goodType) => {
    const locked = gate(goodType);
    if (locked === HIDDEN) return [];
    return [productRow(ctx, goodType, locked, counters.get(goodType) ?? PRODUCTION_UNLIMITED)];
  });
  return rows.length === 0 ? null : { kind: 'craft', rows };
}

/** `ProductionCounters.counters` as the snapshot serializes it: [goodType, count] pairs. */
function productionCounters(comps: Comp): ReadonlyMap<number, number> {
  const raw = (comps.ProductionCounters as { counters?: unknown } | undefined)?.counters;
  const counters = new Map<number, number>();
  if (!Array.isArray(raw)) return counters;
  for (const pair of raw) {
    if (!Array.isArray(pair)) continue;
    const goodType = num(pair[0]);
    const count = num(pair[1]);
    if (goodType !== undefined && count !== undefined) counters.set(goodType, count);
  }
  return counters;
}
