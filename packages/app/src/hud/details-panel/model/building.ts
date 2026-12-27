import { JOB_TRADER } from '@open-northland/content/catalog/jobs';
import type { HomeQualityUse } from '@open-northland/data';
import { messages, tribeName } from '@open-northland/i18n';
import {
  countedBy,
  homeFamilyCapacityView,
  homeQualityView,
  homeWareStock,
  householdGoodPolicyView,
  indexesOf,
  lodgingPiecesView,
  storageMinimumsView,
  systems,
  type WorldSnapshot,
} from '@open-northland/sim';
import { buildingDef, buildingTitleAndTier, jobDisplayName } from '@open-northland/world/game/names';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import { entitiesUnder, idsGroupedBy } from '@open-northland/world/game/snapshot/id-index';
import {
  buildingTypeOf,
  customRulesIn,
  healthOf,
  homeFamiliesOf,
  houseOf,
  isBuilding,
  num,
  ownerPlayerOf,
  type SnapshotEntity,
  shelterClaimCount,
  staffOf,
  storePriorityGoodsOf,
  storeSharedWithOf,
} from '@open-northland/world/game/snapshot/index';
import { ownedByAnotherSeat, pickableSeat } from '@open-northland/world/game/viewer-seat';
import { pct } from './bars.js';
import {
  type ConstructionModel,
  constructionModel,
  type StockAlert,
  type StockRow,
  shelfFactorOf,
  stockRows,
  type UpgradeCostRow,
  upgradeCostRows,
  upgradeTargetOf,
} from './building-materials.js';
import { batchShare, type ProductionModel, productionModel } from './building-production.js';
import { type BuildingStaffModel, buildingStaff, garrisonPosts, siteCrew } from './building-staff.js';
import { type BuildingStatusInputs, type BuildingStatusModel, buildingStatus } from './building-status.js';
import {
  type BuildingDef,
  contentTribeName,
  foreignOwnerLine,
  goodDef,
  goodLabel,
  playedJobIn,
  type SettlerWorkStatus,
  type StoreSharingPartner,
  type UnitPanelModelContext,
} from './context.js';
import type { RefusableOrders, SeatControl } from './settler-household.js';
import { type TempleFireModel, templeBlessing, templeFireModel } from './temple-fire.js';
import { offerSide, type TradeOfferSide } from './trade.js';
import { workStatusDetail } from './work-status.js';

export * from './building-materials.js';
export * from './building-production.js';
export * from './building-staff.js';
export * from './building-status.js';
export * from './temple-fire.js';

export type HouseholdEffect = 'cooking' | 'lodging' | 'piety';

export interface HomeQualityRow {
  readonly effect: HouseholdEffect;
  readonly goodId: string;
  readonly label: string;
  readonly value: number;
  readonly capacity: number;
  readonly allowed: boolean;
  /** Remaining household actions of a ware spent per action: crockery. */
  readonly uses?: number;
  /** Only the holy-oil row carries this live finished-home status. */
  readonly holyFireActive?: boolean;
  /** Only the furniture row: the spare pieces the store holds, in tenths and never none while some is
   *  left, the extra families the home has room for now (0 while it serves none), and the percent left of
   *  the piece each extra family lives on. */
  readonly furniture?: {
    readonly pieces: number;
    readonly extraFamilies: number;
    readonly inUse: readonly number[];
  };
}

/** Household: the household wares a finished home keeps, and the owner's policy over every home. */
export interface HomeQualityModel {
  readonly rows: readonly HomeQualityRow[];
  /** The seat whose policy the toggles set. */
  readonly player: number;
  /** True while the viewer may set that seat's policy, else the reason. */
  readonly control: SeatControl;
}

/** The owner's storage minimums, set from a storehouse for any good it lists or from a self-filling house
 *  for its own good: the units every storehouse of the owner keeps between them. */
export interface StorageMinimumModel {
  readonly player: number;
  /** Good type -> units; a good without one keeps none. A plain record, so the panel's JSON rebuild key
   *  sees a change. */
  readonly minimums: Readonly<Record<number, number>>;
  /** A self-filling house's own good, which its row sets; null for a storehouse, whose stock row picks it. */
  readonly good: {
    readonly goodType: number;
    readonly goodId: string | undefined;
    readonly label: string;
  } | null;
  /** True while the viewer may set that seat's minimums, else the reason. */
  readonly control: SeatControl;
}

/** The goods an own store with porters marks as priority: its porters fetch them from the owner's other
 *  storehouses while it has room. */
export interface StorePriorityModel {
  readonly building: number;
  /** Good types, ascending. */
  readonly goods: readonly number[];
  /** True while the viewer may mark goods here, else the reason. */
  readonly control: SeatControl;
}

/** A tier an Upgrade order can raise the building to. */
export interface UpgradeLevelModel {
  readonly typeId: number;
  /** Counted from 1, as the panel's header names levels. */
  readonly level: number;
  /** True, or the refusal: an unfinished site, or a technology some tier up to this one lacks. */
  readonly control: SeatControl;
  /** Every raised tier's bill together. */
  readonly cost: readonly UpgradeCostRow[];
}

/** The orders beside the portrait. A null order is not offered for this house. */
export interface BuildingOrdersModel {
  /** Upgrade to the next tier, with the tiers above it the order can skip to; null for a type with no
   *  higher tier. */
  readonly upgrade: (UpgradeLevelModel & { readonly further: readonly UpgradeLevelModel[] }) | null;
  /** Cancel upgrade, while a tier is being raised; it stands in Upgrade's place. */
  readonly cancelUpgrade: boolean;
  /** The alarm toggle of a house that shelters civilians, and whether it is up. */
  readonly alarm: { readonly on: boolean } | null;
  /** The rally flag of a finished barracks, and whether one stands; null for any other house. */
  readonly rally: { readonly set: boolean } | null;
  /** Workers: the trade the residents window lists candidates for; null for a house employing
   *  nobody. */
  readonly hire: { readonly jobType: number; readonly label: string } | null;
}

/** How Storage lists the shelves: a store and the barracks' armory under category tabs, a workshop
 *  its inputs over its products, anything else one list. */
export type StockLayout = 'tabs' | 'split' | 'list';

/** An offer this house lists for a visiting trader: a map agreement or a player's posted offer. In the
 *  owner's panel a posted offer shows the owner's sides, reversed from the visitor's view. */
export interface BuildingOfferModel {
  readonly source: 'map' | 'player';
  readonly id: number;
  readonly house: number;
  readonly owner: number;
  /** Full exchanges left; null for an unlimited offer or a map agreement. */
  readonly remaining: number | null;
  readonly give: TradeOfferSide;
  readonly take: TradeOfferSide;
  readonly canWithdraw: boolean;
}

/** The selected building's panel. A null or empty section is not shown; another seat's house shows its name,
 *  owner, health, state and agreements only. */
export interface BuildingPanelModel extends RefusableOrders {
  readonly kind: 'building';
  readonly entityId: number;
  readonly typeId: number;
  /** The type's name without its tier. */
  readonly title: string;
  /** The type's full name, which Knowledge and the demolition question use. */
  readonly name: string;
  /** The tier in the type's upgrade chain from 1, the line under the title; null for a single tier. */
  readonly tier: number | null;
  readonly foreign: boolean;
  /** Another seat's owner line, or the civilization while the seat keeps houses of several. */
  readonly meta: string | null;
  /** Null for a type declaring no hitpoints. */
  readonly health: { readonly hitpoints: number; readonly max: number } | null;
  readonly status: BuildingStatusModel;
  readonly orders: BuildingOrdersModel | null;
  /** Present while the building is a site, raised from nothing or a tier up. */
  /** `upgradeTo`: the level, counted from 1, an upgrade raises the building to; null for a plain site. */
  readonly construction:
    | (ConstructionModel & { readonly pct: number; readonly upgradeTo: number | null })
    | null;
  readonly staff: BuildingStaffModel | null;
  /** A site's builders, beside the staff it already has; null once it stands. */
  readonly crew: BuildingStaffModel | null;
  readonly production: ProductionModel | null;
  /** A fuelled temple's burning unit of oil, null for any other house and a foreign one. */
  readonly templeFire: TempleFireModel | null;
  readonly stock: readonly StockRow[];
  readonly stockLayout: StockLayout;
  readonly homeQuality: HomeQualityModel | null;
  readonly storageMinimum: StorageMinimumModel | null;
  readonly storePriority: StorePriorityModel | null;
  /** An own finished storehouse's allies, each open or closed; null with nobody to share it with. */
  readonly sharing: StoreSharingModel | null;
  readonly offers: readonly BuildingOfferModel[];
  /** The house may receive a new posted offer: own finished storehouse, not upgrading and not shared. */
  readonly tradeOfferPostable: boolean;
  /** An own storehouse open to an ally, which keeps it from carrying trade offers. */
  readonly sharedOut: boolean;
}

/** The allies an own storehouse may be opened to. */
export interface StoreSharingModel {
  readonly building: number;
  readonly player: number;
  readonly partners: readonly (StoreSharingPartner & { readonly shared: boolean })[];
}

/** Composite index keys: an owner times the span, plus a type or look id under it. */
const OWNER_KEY_SPAN = 1 << 16;
const NO_OWNER = OWNER_KEY_SPAN - 1;

function ownerKey(owner: number | undefined, id: number): number {
  return (owner ?? NO_OWNER) * OWNER_KEY_SPAN + id;
}

/** What the two building indexes place a building by. */
const BUILDING_OWNER_READS = { values: ['Building', 'Owner'] };

const BUILDINGS_BY_OWNER_TYPE = idsGroupedBy(
  (e) => {
    if (!isBuilding(e)) return undefined;
    const type = buildingTypeOf(e);
    return type === undefined ? undefined : ownerKey(ownerPlayerOf(e), type);
  },
  'buildings by owner and type',
  BUILDING_OWNER_READS,
);

/** The nation whose rules a building's house follows, which its panel names. */
function nationOf(ctx: Pick<UnitPanelModelContext, 'houseNation'>, e: SnapshotEntity): number | undefined {
  const house = houseOf(e);
  return house === undefined ? undefined : ctx.houseNation(house);
}

const BUILDINGS_BY_OWNER_LOOK = countedBy(
  (e) => {
    if (!isBuilding(e)) return undefined;
    const house = houseOf(e);
    return house === undefined ? undefined : ownerKey(ownerPlayerOf(e), house.look);
  },
  'buildings by owner and look',
  BUILDING_OWNER_READS,
);

/** The owner's buildings of `ent`'s type, ascending: the head's browse. */
export function buildingPeersOf(snapshot: WorldSnapshot, ent: SnapshotEntity): readonly number[] {
  const type = buildingTypeOf(ent);
  if (type === undefined) return [];
  return (
    indexesOf(snapshot)
      .get(BUILDINGS_BY_OWNER_TYPE)
      .get(ownerKey(ownerPlayerOf(ent), type)) ?? []
  );
}

/** `owner`'s buildings of type `type`, ascending by id. An index read. */
export function ownedBuildingsOfType(
  snapshot: WorldSnapshot,
  owner: number,
  type: number,
): readonly SnapshotEntity[] {
  return entitiesUnder(snapshot, BUILDINGS_BY_OWNER_TYPE, ownerKey(owner, type));
}

/** Whether `owner` keeps buildings of more than one civilization, so each house names its own. A house
 *  of a set every nation shares is no civilization's. */
function ownsSeveralTribes(
  ctx: Pick<UnitPanelModelContext, 'houseNation'>,
  snapshot: WorldSnapshot,
  owner: number | undefined,
): boolean {
  const low = ownerKey(owner, 0);
  const nations = new Set<number>();
  for (const key of indexesOf(snapshot).get(BUILDINGS_BY_OWNER_LOOK).keys()) {
    if (key < low || key >= low + OWNER_KEY_SPAN) continue;
    const nation = ctx.houseNation({ look: key - low });
    if (nation !== undefined) nations.add(nation);
  }
  return nations.size > 1;
}

const HOUSEHOLD_ORDER: Readonly<Record<HouseholdEffect, number>> = { cooking: 0, lodging: 1, piety: 2 };

const TENTHS = 10;
const PERCENT = 100;

/** `points` of a ware delivered `deliveryValue` points a piece, in tenths of a piece; some left never
 *  reads as none. */
function piecesOf(points: number, deliveryValue: number): number {
  const tenths = Math.round((points * TENTHS) / deliveryValue);
  return (points > 0 ? Math.max(1, tenths) : tenths) / TENTHS;
}

/** What a ware's row says of its pool of `value` points: the uses left, the holy fire, or the furniture
 *  in store, the `extraFamilies` the home has room for and the pieces `inUse`, in points left. */
function wareState(
  use: HomeQualityUse,
  value: number,
  extraFamilies: number,
  inUse: readonly number[],
): Pick<HomeQualityRow, 'uses' | 'holyFireActive' | 'furniture'> {
  switch (use.effect) {
    case 'piety':
      return { holyFireActive: value > 0 };
    case 'lodging':
      return {
        furniture: {
          pieces: piecesOf(value, use.deliveryValue),
          extraFamilies,
          inUse: inUse.map((left) => Math.ceil((left * PERCENT) / use.deliveryValue)),
        },
      };
    case 'cooking':
      return { uses: Math.floor(value / use.useCost) };
  }
}

function homeQuality(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  def: BuildingDef,
  ent: SnapshotEntity,
  level: number,
): HomeQualityModel | null {
  const player = ownerPlayerOf(ent);
  if (player === undefined || def.kind !== 'home') return null;
  const pools = homeQualityView(snapshot, ent.id) ?? { cooking: 0, lodging: 0, piety: 0 };
  const policy = householdGoodPolicyView(snapshot, player);
  const extraFamilies = homeFamilyCapacityView(snapshot, ent.id, def, ctx.goods) - def.homeSize;
  const inUse = lodgingPiecesView(snapshot, ent.id);
  const rows = ctx.goods
    .flatMap((good): HomeQualityRow[] => {
      const use = good.homeQuality;
      if (use === undefined || level < use.minimumHomeLevel) return [];
      const value = pools[use.effect];
      return [
        {
          effect: use.effect,
          goodId: good.id,
          label: goodLabel(ctx, good.typeId),
          value,
          capacity: homeWareStock(use, def).capacity,
          allowed: policy[use.effect],
          ...wareState(use, value, extraFamilies, inUse),
        },
      ];
    })
    .sort((a, b) => HOUSEHOLD_ORDER[a.effect] - HOUSEHOLD_ORDER[b.effect]);
  if (rows.length === 0) return null;
  return {
    rows,
    player,
    control: player === ctx.viewer?.seat() ? true : messages().hud.buildingPanel.policyForeign,
  };
}

function storageMinimum(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  def: BuildingDef,
  ent: SnapshotEntity,
): StorageMinimumModel | null {
  const player = ownerPlayerOf(ent);
  if (player === undefined) return null;
  const own = def.refillsOwnStock === true ? def.produces[0] : undefined;
  if (def.kind !== 'storage' && own === undefined) return null;
  return {
    player,
    minimums: Object.fromEntries(storageMinimumsView(snapshot, player)),
    good:
      own === undefined ? null : { goodType: own, goodId: goodDef(ctx, own)?.id, label: goodLabel(ctx, own) },
    control: player === ctx.viewer?.seat() ? true : messages().hud.buildingPanel.policyForeign,
  };
}

function storePriority(
  ctx: UnitPanelModelContext,
  def: BuildingDef,
  ent: SnapshotEntity,
): StorePriorityModel | null {
  const player = ownerPlayerOf(ent);
  if (player === undefined) return null;
  if (!systems.buildingRowKeepsPriority(def, (jobType) => ctx.jobs.find((job) => job.typeId === jobType)))
    return null;
  return {
    building: ent.id,
    goods: storePriorityGoodsOf(ent),
    control: player === ctx.viewer?.seat() ? true : messages().hud.buildingPanel.policyForeign,
  };
}

function storeSharing(
  ctx: UnitPanelModelContext,
  def: BuildingDef,
  ent: SnapshotEntity,
): StoreSharingModel | null {
  const player = ownerPlayerOf(ent);
  if (player === undefined || player !== ctx.viewer?.seat()) return null;
  if (!systems.buildingRowIsShareableStore(def)) return null;
  const partners = ctx.storeSharingPartners?.() ?? [];
  if (partners.length === 0) return null;
  const open = storeSharedWithOf(ent);
  return {
    building: ent.id,
    player,
    partners: partners.map((partner) => ({ ...partner, shared: (open & (1 << partner.player)) !== 0 })),
  };
}

/** The trade Workers looks for: a store's traders, else the house's own craft,
 *  one with a free seat first. The carriers and gatherers (collectors) a workshop keeps are never it. */
function hireJob(def: BuildingDef | undefined, staff: BuildingStaffModel | null): number | null {
  if (def?.kind === 'storage') return JOB_TRADER;
  if (staff?.kind !== 'workers') return null;
  const helper = (jobType: number): boolean => ['carrier', 'gatherer'].includes(workerRoleOf(jobType));
  const crafts = staff.groups.flatMap((group) =>
    group.jobType === null || group.capacity === null || helper(group.jobType)
      ? []
      : [{ jobType: group.jobType, free: group.people.length < group.capacity }],
  );
  return (crafts.find((slot) => slot.free) ?? crafts[0])?.jobType ?? null;
}

function ordersModel(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  def: BuildingDef | undefined,
  ent: SnapshotEntity,
  finished: boolean,
  hire: number | null,
): BuildingOrdersModel {
  const [next, ...further] = upgradeLevels(ctx, snapshot, def, ent, finished);
  const shelters = (def?.shelterCapacity ?? 0) > 0;
  return {
    upgrade: next === undefined ? null : { ...next, further },
    cancelUpgrade: ent.components.Upgrading !== undefined,
    // `shelterCapacity` is the gate the sim's `setDefenceMode` reads, so the toggle is never refused.
    alarm: shelters && finished ? { on: ent.components.DefenceMode !== undefined } : null,
    rally:
      def !== undefined && finished && systems.isBarracksType(def)
        ? { set: ent.components.RallyPoint !== undefined }
        : null,
    hire: hire === null ? null : { jobType: hire, label: jobDisplayName(ctx, hire) },
  };
}

/** The tiers above `def` on its upgrade chain, nearest first. */
function tiersAbove(ctx: UnitPanelModelContext, def: BuildingDef): number[] {
  const tiers: number[] = [];
  const visited = new Set([def.typeId]);
  for (
    let at = def.upgradeTarget;
    at !== undefined && !visited.has(at);
    at = buildingDef(ctx, at)?.upgradeTarget
  ) {
    visited.add(at);
    tiers.push(at);
  }
  return tiers;
}

/** The building's own level, counted from 1. */
function shownLevel(ent: SnapshotEntity): number {
  return (num((ent.components.Building as { level?: unknown } | undefined)?.level) ?? 0) + 1;
}

/** Every tier above the building's own, in chain order; a tier past a refused one inherits its refusal. */
function upgradeLevels(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  def: BuildingDef | undefined,
  ent: SnapshotEntity,
  finished: boolean,
): UpgradeLevelModel[] {
  if (def === undefined) return [];
  // A house of a set every nation shares names no nation whose technology an upgrade would wait on.
  const tribe = nationOf(ctx, ent);
  const own = shownLevel(ent);
  const costFactor = customRulesIn(snapshot).buildingCostFactor;
  const copy = messages().hud.buildingPanel;
  // A house its map holds to its tier offers its tiers with the reason none can be ordered.
  let refusal: SeatControl =
    ent.components.UpgradeLocked !== undefined
      ? copy.upgradeLocked
      : finished
        ? true
        : copy.upgradeUnfinished;
  return tiersAbove(ctx, def).map((typeId, i) => {
    if (refusal === true && tribe !== undefined)
      refusal = ctx.technologyReason?.(snapshot, 'house', typeId, tribe, ownerPlayerOf(ent)) ?? true;
    return {
      typeId,
      level: own + i + 1,
      control: refusal,
      cost: upgradeCostRows(ctx, def.typeId, typeId, costFactor),
    };
  });
}

/** The level, counted from 1, an upgrading building rises to; null when it is not upgrading. */
function upgradeToLevel(
  ctx: UnitPanelModelContext,
  def: BuildingDef | undefined,
  ent: SnapshotEntity,
): number | null {
  const target = upgradeTargetOf(ent);
  if (def === undefined || target === undefined) return null;
  const step = tiersAbove(ctx, def).indexOf(target);
  return step < 0 ? null : shownLevel(ent) + step + 1;
}

/** The shelves marked for Storage: the inputs its posted workers wait for, its products' full shelves,
 *  and the products themselves, listed after the inputs. */
function markedStock(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  def: BuildingDef | undefined,
  building: number,
  rows: readonly StockRow[],
): StockRow[] {
  const waiting = new Set<number>();
  for (const worker of staffOf(snapshot, building)) {
    const status = ctx.workStatus?.(worker.id);
    if (status?.kind === 'waitingInput') {
      for (const input of status.missingInputs) waiting.add(input.goodType);
    }
  }
  // A workplace makes what it does not consume; any other house only keeps or eats its goods. A full
  // product shelf holds the house up, unless the house tops its shelf up itself (a well, a hive).
  const makes = def?.kind === 'workplace';
  const stalls = def?.refillsOwnStock !== true;
  const marked = rows.map((row): StockRow => {
    const product = makes && !row.input;
    const full = product && stalls && row.capacity !== undefined && row.amount >= row.capacity;
    const alert: StockAlert | null = waiting.has(row.goodType) ? 'waiting' : full ? 'full' : null;
    return { ...row, ...(alert === null ? {} : { alert }), ...(product ? { product } : {}) };
  });
  return [...marked.filter((row) => row.product !== true), ...marked.filter((row) => row.product === true)];
}

function stockLayoutOf(def: BuildingDef | undefined, rows: readonly StockRow[]): StockLayout {
  if (def?.kind === 'storage' || def?.kind === 'training') return 'tabs';
  const products = rows.filter((row) => row.product === true).length;
  return products > 0 && products < rows.length ? 'split' : 'list';
}

/** Prefer the craftsman's diagnosis to a collector's errand, and either to a carrier's unrelated activity. */
function firstWorkerStatus(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  building: number,
): SettlerWorkStatus | undefined {
  const workers = staffOf(snapshot, building);
  const roleOf = (worker: SnapshotEntity) => {
    const job = playedJobIn(ctx, worker);
    return job === undefined ? undefined : workerRoleOf(job);
  };
  const worker =
    workers.find((w) => roleOf(w) === 'craftsman') ??
    workers.find((w) => roleOf(w) !== undefined && roleOf(w) !== 'carrier') ??
    workers[0];
  return worker === undefined ? undefined : ctx.workStatus?.(worker.id);
}

/** The product of the craft cycle furthest along, labelled; null while none runs. */
function craftingNow(ctx: UnitPanelModelContext, ent: SnapshotEntity, tick: number): string | null {
  const production = ent.components.Production as { cycles?: unknown } | undefined;
  let best: { good: number; share: number } | null = null;
  for (const c of Array.isArray(production?.cycles) ? production.cycles : []) {
    const cycle = c as { goodType?: unknown } | null;
    const good = num(cycle?.goodType);
    const share = batchShare(cycle, tick);
    if (good === undefined || share === undefined) continue;
    if (best === null || share > best.share) best = { good, share };
  }
  return best === null ? null : goodLabel(ctx, best.good);
}

/** A building's status strip with what it was read from: the strip's inputs and the posted worker's
 *  diagnosis, for a view that words the status its own way. */
export interface BuildingStatusRead {
  readonly status: BuildingStatusModel;
  readonly inputs: BuildingStatusInputs;
  readonly work: SettlerWorkStatus | undefined;
}

interface BuildingFacts {
  readonly def: BuildingDef | undefined;
  readonly foreign: boolean;
  readonly builtPct: number;
  readonly site: boolean;
  readonly construction: ConstructionModel | null;
  readonly staff: BuildingStaffModel | null;
}

function buildingFacts(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
): BuildingFacts {
  const b = (ent.components.Building ?? {}) as { buildingType?: unknown; built?: unknown };
  const def = buildingDef(ctx, num(b.buildingType));
  const seat = ctx.viewer === undefined ? null : pickableSeat(ctx.viewer);
  const foreign = ownedByAnotherSeat(ownerPlayerOf(ent), seat);
  return {
    def,
    foreign,
    builtPct: pct(num(b.built)),
    site: ent.components.UnderConstruction !== undefined,
    construction: constructionModel(ctx, snapshot, def, ent),
    staff: foreign ? null : buildingStaff(ctx, snapshot, def, ent),
  };
}

function statusReadOf(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
  facts: BuildingFacts,
): BuildingStatusRead {
  const { def, foreign, site, construction, staff } = facts;
  const shelterCapacity = def?.shelterCapacity ?? 0;
  const sheltered = shelterClaimCount(snapshot, ent.id);
  const work = foreign || site ? undefined : firstWorkerStatus(ctx, snapshot, ent.id);
  const inputs: BuildingStatusInputs = {
    site:
      construction === null
        ? null
        : {
            upgrade: ent.components.Upgrading !== undefined,
            pct: facts.builtPct,
            stall: foreign ? null : construction.status,
          },
    alarm: ent.components.DefenceMode !== undefined ? { sheltered, capacity: shelterCapacity } : null,
    crafting: site ? null : craftingNow(ctx, ent, snapshot.tick),
    seats: !site && staff?.kind === 'workers' && staff.count !== null ? staff.count.filled : null,
    garrison: site ? null : garrisonPosts(ctx, snapshot, def, ent.id),
    workDetail: work === undefined ? null : workStatusDetail(ctx, work),
    families: def?.kind === 'home' && !site ? (homeFamiliesOf(snapshot, ent.id)?.length ?? 0) : null,
    blessing: foreign || site ? null : templeBlessing(ent),
  };
  return { status: buildingStatus(inputs), inputs, work };
}

/** The status strip `ent`'s window shows, with what it was read from. */
export function buildingStatusRead(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
): BuildingStatusRead {
  return statusReadOf(ctx, snapshot, ent, buildingFacts(ctx, snapshot, ent));
}

export function buildingPanelModel(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
): BuildingPanelModel {
  const b = (ent.components.Building ?? {}) as { buildingType?: unknown; level?: unknown };
  const rawType = num(b.buildingType);
  const facts = buildingFacts(ctx, snapshot, ent);
  const { def, foreign, builtPct, site, construction, staff } = facts;
  const tribeId = nationOf(ctx, ent);
  const owner = ownerPlayerOf(ent);
  const seat = ctx.viewer === undefined ? null : pickableSeat(ctx.viewer);
  // An ally's storehouse opened to the viewer shows its shelves, which the viewer's people use.
  const sharedOut = !foreign && storeSharedWithOf(ent) !== 0;
  const sharedWithViewer = foreign && seat !== null && (storeSharedWithOf(ent) & (1 << seat)) !== 0;
  const finished = !site && builtPct >= 100;
  const crew = foreign || !site ? null : siteCrew(ctx, snapshot, def, ent.id);
  const health = healthOf(ent);
  const { status } = statusReadOf(ctx, snapshot, ent, facts);
  const level = num(b.level) ?? 0;
  const { name, title, tier } = buildingTitleAndTier(ctx, ent);
  const stock = sharedWithViewer
    ? stockRows(
        ctx,
        def,
        shelfFactorOf(def, snapshot, ent),
        ent.components.Stockpile,
        ent.components.ProductionBonus,
      )
    : foreign || site
      ? []
      : markedStock(
          ctx,
          snapshot,
          def,
          ent.id,
          stockRows(
            ctx,
            def,
            shelfFactorOf(def, snapshot, ent),
            ent.components.Stockpile,
            ent.components.ProductionBonus,
          ),
        );
  const meta = foreign
    ? [
        foreignOwnerLine(ctx, owner, tribeId),
        sharedWithViewer ? messages().hud.buildingPanel.sharedWithYou : null,
      ]
        .filter((line) => line !== null)
        .join(' · ')
    : ownsSeveralTribes(ctx, snapshot, owner) && tribeId !== undefined
      ? tribeName(tribeId, contentTribeName(ctx, tribeId))
      : null;
  return {
    kind: 'building',
    entityId: ent.id,
    typeId: rawType ?? -1,
    title,
    name,
    tier,
    foreign,
    meta,
    health: health === undefined || health.max <= 0 ? null : health,
    status,
    orders: foreign ? null : ordersModel(ctx, snapshot, def, ent, finished, hireJob(def, staff)),
    construction:
      construction === null || foreign
        ? null
        : { ...construction, pct: builtPct, upgradeTo: upgradeToLevel(ctx, def, ent) },
    staff,
    crew,
    production: foreign || site ? null : productionModel(ctx, snapshot, def, ent),
    templeFire: foreign || site ? null : templeFireModel(ctx, ent),
    stock,
    stockLayout: stockLayoutOf(def, stock),
    homeQuality:
      foreign || def === undefined || !finished ? null : homeQuality(ctx, snapshot, def, ent, level),
    storageMinimum:
      foreign || def === undefined || !finished ? null : storageMinimum(ctx, snapshot, def, ent),
    storePriority: foreign || def === undefined || !finished ? null : storePriority(ctx, def, ent),
    sharing: foreign || def === undefined || !finished ? null : storeSharing(ctx, def, ent),
    offers: (ctx.tradeOffersAt?.(ent.id) ?? []).map((offer) => {
      const poster = !foreign && offer.source === 'player';
      return {
        source: offer.source,
        id: offer.id,
        house: offer.house,
        owner: offer.owner,
        remaining: offer.remaining,
        give: offerSide(
          ctx,
          poster ? offer.takeAmount : offer.giveAmount,
          poster ? offer.takeGood : offer.giveGood,
        ),
        take: offerSide(
          ctx,
          poster ? offer.giveAmount : offer.takeAmount,
          poster ? offer.giveGood : offer.takeGood,
        ),
        canWithdraw: !foreign && offer.source === 'player',
      };
    }),
    tradeOfferPostable:
      !foreign && finished && ent.components.Upgrading === undefined && def?.kind === 'storage' && !sharedOut,
    sharedOut,
  };
}
