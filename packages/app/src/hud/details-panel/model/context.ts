import { localizedBuildingName } from '@open-northland/content/catalog/building-i18n';
import { vikingBuildingByTypeId } from '@open-northland/content/catalog/buildings';
import { canonicalJobType } from '@open-northland/content/catalog/ids/index';
import { professionDefForJob } from '@open-northland/content/catalog/professions';
import type { ContentSet, PlayedJobRows } from '@open-northland/data';
import {
  currentLocale,
  formatMessage,
  goodName,
  messages,
  professionLabel,
  tribeName,
} from '@open-northland/i18n';
import type { SignpostReachView } from '@open-northland/sim';
import {
  type components,
  PRODUCTION_COUNT_MAX,
  PRODUCTION_UNLIMITED,
  systems,
  type TradeOffer,
  type TraderView,
  type WorkStatus,
  type WorldSnapshot,
} from '@open-northland/sim';
import {
  num,
  type PostFlagTrade,
  type SnapshotEntity,
  settlerJobType,
} from '../../../game/snapshot/index.js';
import { vehicleLabel } from '../../../game/technology.js';
import type { ViewerSeat } from '../../../game/viewer-seat.js';
import type { SettlerStateHold } from './settler.js';
import type { SettlerProductionModel } from './settler-work.js';

export type BuildingDef = ContentSet['buildings'][number];
export type GoodDef = ContentSet['goods'][number];
export type JobDef = ContentSet['jobs'][number];
export type JobExperienceDef = ContentSet['jobExperience'][number];
export type TribeDef = ContentSet['tribes'][number];
export type VehicleDef = ContentSet['vehicles'][number];
export type WeaponDef = ContentSet['weapons'][number];
export type ArmorDef = ContentSet['armor'][number];

export interface UnitPanelModelContext {
  readonly signpostReach?: ((player: number) => SignpostReachView | null) | undefined;
  /** The seat allowed to issue player-scoped orders from this panel. */
  readonly viewer?: ViewerSeat | undefined;
  readonly goodAllowed?: ((good: number, tribe: number, player?: number) => boolean) | undefined;
  /** Why the type is locked, null when open; a house's missing goods show their discovery progress among
   *  the snapshot's people. */
  readonly technologyReason?:
    | ((
        snapshot: WorldSnapshot,
        kind: 'job' | 'house' | 'good',
        typeId: number,
        tribe: number,
        player?: number,
      ) => string | null)
    | undefined;
  readonly buildings: readonly BuildingDef[];
  /** The nation whose rules a house follows; undefined for a house of a set every nation shares. */
  readonly houseNation: (house: systems.HouseKey) => number | undefined;
  readonly goods: readonly GoodDef[];
  /** The content jobs, so the panel can name a bound settler's job even when it is not in the profession
   *  catalog. */
  readonly jobs: readonly JobDef[];
  /** The content's person lanes, which fold a settler into the job he holds and the one he is played as,
   *  a monster's its species' as its trade would. */
  readonly people: PlayedJobRows;
  /** The content experience tracks: a specialization's label and its per-repeat accrual rate. */
  readonly jobExperience: readonly JobExperienceDef[];
  /** The content tribes, whose `needforjob` table the upcoming-unlock rows read. */
  readonly tribes: readonly TribeDef[];
  /** The content vehicle types: the window's title, hold list and order set come from the row. */
  readonly vehicles: readonly VehicleDef[];
  /** The content weapon and armour types, so a group names the arms a scene stamped without a worn good. */
  readonly weapons?: readonly WeaponDef[] | undefined;
  readonly armor?: readonly ArmorDef[] | undefined;
  /** The sim's livestock-workplace classification. Absent = no filtering. */
  readonly isLivestockWorkplace?: ((typeId: number) => boolean) | undefined;
  /** The sim's flag-trade test (`jobUsesWorkFlag`): a gatherer or a fisher, whose workplace pick also
   *  plants the flag. Absent = no trade works from a flag. */
  readonly usesWorkFlag?: ((jobType: number) => boolean) | undefined;
  /** The sim's gathered-goods list (`jobGatherGoods`): every good the trade harvests off the map, the
   *  fisher's catch included. Absent = no trade gathers. */
  readonly gatherGoods?: ((jobType: number) => readonly number[]) | undefined;
  /** The trade of a settler whose post takes a flag, null when its post takes none. Absent = none does. */
  readonly postFlagTrade?:
    | ((snapshot: WorldSnapshot, ent: SnapshotEntity) => PostFlagTrade | null)
    | undefined;
  /** The sim's species-good seam: the animal tribe a good is a herd of, null for an ordinary ware whose
   *  stock row holds goods rather than counting a farm's animals. */
  readonly livestockTribeOfGood?: ((goodType: number) => number | null) | undefined;
  /** The sim's dish→edible mapping: a gatherer's workplace counts as stocking a dish when it slots the
   *  edible, since the deposit converts. Absent = no conversion. */
  readonly edibleGoodForm?: ((goodType: number) => number) | undefined;
  /** The map's own string by id, which names a settler the map or its script named. Absent, or a
   *  missing id, leaves the generated name. */
  readonly mapText?: ((stringId: number) => string | undefined) | undefined;
  /** The sim's battle-alert read seam (`SessionHost.standsTo`): whether a unit is holding its ground
   *  because fighting is going on around it. Absent leaves such a unit reading as idle. */
  readonly standsTo?: ((entity: number) => boolean) | undefined;
  /** The open panel's memory across snapshots that bridges the tick between two atomics; absent reads
   *  every snapshot alone. */
  readonly holdSettlerState?: SettlerStateHold | undefined;
  /** The sim's land-trader test (`isTraderJob`); absent reads no trade as the trader. */
  readonly isTraderJob?: ((jobType: number) => boolean) | undefined;
  /** The sim's trader read seam (`SessionHost.traderView`); absent hides the Trade section. */
  readonly traderView?: ((entity: number) => TraderView | undefined) | undefined;
  /** The sim's agreement read seam (`SessionHost.tradeOffersAt`); absent lists no offers on a house. */
  readonly tradeOffersAt?: ((house: number) => readonly TradeOffer[]) | undefined;
  /** The sim's work-status read seam (`Simulation.workStatus`) for the one selected tradesman; absent
   *  leaves the status line without a product or an idle reason. */
  readonly workStatus?: ((entity: number) => SettlerWorkStatus | undefined) | undefined;
  /** The settler's Production section (`settlerWork`'s), as the worker's own panel lists it with its
   *  counters: a craft operator's products or a gatherer's goods, each with its running count. Absent
   *  leaves a staff well reading the line's pool alone. */
  readonly productionOf?:
    | ((snapshot: WorldSnapshot, ent: SnapshotEntity) => SettlerProductionModel | null)
    | undefined;
  /** The identity a settler's content lookups key by, off its components (`settlerIdentityOf`): a
   *  soldier played as the class of the weapon he wields. */
  readonly identityOf: (
    components: Readonly<Record<string, unknown>>,
  ) => components.SettlerIdentity | undefined;
  /** The job a worker post's holders are drawn as (`postPlayedJob`): a tower's archer post as the class its
   *  bow plays. */
  readonly postJob: (post: BuildingDef['workers'][number]) => number;
  /** The sim's fight-experience read (`systems.fightExperienceEffects`): what a person's fight counter
   *  buys with the weapon he holds. Absent leaves the fight row without its bonuses. */
  readonly fightEffects?:
    | ((
        settler: components.SettlerIdentity,
        heldWeaponGood: number | undefined,
        experience: ReadonlyMap<number, number>,
      ) => systems.FightExperienceEffects)
    | undefined;
  /** The viewer seat's stance toward another owner, for a foreign person's owner line. */
  readonly diplomacyStance?: ((owner: number) => DiplomacyStance) | undefined;
}

export type DiplomacyStance = 'friend' | 'neutral' | 'enemy';

/** The sim's own status union and counter range, so the panel cannot drift from `Simulation.workStatus`
 *  and `ProductionCounters.counters`. */
export type SettlerWorkStatus = WorkStatus;
export { PRODUCTION_COUNT_MAX, PRODUCTION_UNLIMITED };

/** The content slice a building's store and construction rows are read through: the surfaces that show
 *  only those rows, such as the hover card, need nothing else. */
export type BuildingStockContext = Pick<
  UnitPanelModelContext,
  'buildings' | 'goods' | 'livestockTribeOfGood'
>;

export interface Comp {
  readonly [k: string]: unknown;
}

/** A settler's profession name from the shared profession catalog, so it matches the picker's label;
 *  idle or unknown falls back to the localized idle label. */
function jobLabel(jobType: number | undefined): string {
  const def = professionDefForJob(jobType);
  if (def !== undefined) return professionLabel(def.key);
  return professionLabel('idle');
}

/** The content's own name for a tribe the locale catalogs do not translate, so a selected animal reads as
 *  its species rather than a bare id. */
export function contentTribeName(
  ctx: Pick<UnitPanelModelContext, 'tribes'>,
  tribe: number | undefined,
): string | undefined {
  if (tribe === undefined) return undefined;
  const row = ctx.tribes.find((t) => t.typeId === tribe);
  return row?.name ?? row?.id;
}

/** Another seat's unit's owner line: the player, the tribe, and the stance toward it when known. */
export function foreignOwnerLine(
  ctx: Pick<UnitPanelModelContext, 'tribes' | 'diplomacyStance'>,
  owner: number | undefined,
  tribe: number | undefined,
): string {
  const copy = messages().hud;
  const values = { player: owner ?? '-', tribe: tribeName(tribe, contentTribeName(ctx, tribe)) };
  const stance = owner === undefined ? undefined : ctx.diplomacyStance?.(owner);
  return stance === undefined
    ? formatMessage(copy.settlerPanel.foreignOwnerPlain, values)
    : formatMessage(copy.settlerPanel.foreignOwner, { ...values, stance: copy.diplomacyStances[stance] });
}

export function buildingDef(
  ctx: Pick<UnitPanelModelContext, 'buildings'>,
  typeId: number | undefined,
): BuildingDef | undefined {
  if (typeId === undefined) return undefined;
  return ctx.buildings.find((b) => b.typeId === typeId);
}

/** A building def's production outputs: its recipes' outputs minus the species goods, which the herd
 *  rows carry instead, else a unit-amount entry per `produces` good, else empty. */
export function recipeOutputs(
  ctx: UnitPanelModelContext,
  def: BuildingDef | undefined,
): { goodType: number; amount: number }[] {
  const fromRecipes = (def?.recipes ?? [])
    .flatMap((r) => r.outputs)
    .filter((o) => ctx.livestockTribeOfGood?.(o.goodType) == null);
  if (fromRecipes.length > 0) return fromRecipes;
  return def?.produces?.map((goodType) => ({ goodType, amount: 1 })) ?? [];
}

export function buildingTitle(
  ctx: Pick<UnitPanelModelContext, 'buildings'>,
  typeId: number | undefined,
): string {
  if (typeId === undefined) return messages().hud.build;
  const catalog = vikingBuildingByTypeId(typeId);
  // The same localized name the build menu shows, falling back to the English catalog label.
  if (catalog !== undefined) return localizedBuildingName(catalog.id, catalog.label, currentLocale());
  // A type outside the build catalog (a vehicle yard) is still named through the locale table.
  const id = buildingDef(ctx, typeId)?.id;
  return id === undefined ? `#${typeId}` : localizedBuildingName(id, id, currentLocale());
}

/** The authored tables name a tier of an upgrade chain "<name> (poziom N)", the game's own tables
 *  "<name> N"; the head shows the tier on its own line. */
const TIER_SUFFIX = /\s*(\([^()]*\)|\d+)$/;

/** A building's type name, that name without its tier, and its tier in the upgrade chain counted from 1,
 *  null for a type outside any chain. */
export function buildingTitleAndTier(
  ctx: Pick<UnitPanelModelContext, 'buildings'>,
  ent: SnapshotEntity,
): { readonly name: string; readonly title: string; readonly tier: number | null } {
  const b = (ent.components.Building ?? {}) as { buildingType?: unknown; level?: unknown };
  const type = num(b.buildingType);
  const level = num(b.level) ?? 0;
  const name = buildingTitle(ctx, type);
  // The sim keeps the rung of the upgrade chain; a type outside any chain has no tier to name.
  const tier = level > 0 || buildingDef(ctx, type)?.upgradeTarget !== undefined ? level + 1 : null;
  return { name, title: tier === null ? name : name.replace(TIER_SUFFIX, ''), tier };
}

export function goodDef(ctx: Pick<UnitPanelModelContext, 'goods'>, goodType: number): GoodDef | undefined {
  return ctx.goods.find((g) => g.typeId === goodType);
}

export function goodLabel(ctx: Pick<UnitPanelModelContext, 'goods'>, goodType: number): string {
  const def = goodDef(ctx, goodType);
  return def === undefined ? `#${goodType}` : goodName(def);
}

/** The type name the panel titles a vehicle by, the content's own name when the catalog lacks one. */
export function vehicleTitle(
  ctx: Pick<UnitPanelModelContext, 'vehicles'>,
  typeId: number | undefined,
): string {
  if (typeId === undefined) return messages().hud.vehicle;
  return vehicleLabel({ vehicles: ctx.vehicles }, typeId) ?? messages().hud.vehicle;
}

/** A hold as one line: "Handcart: 3 wood, 2 iron", or "Handcart: empty". */
export function holdLoadLine(
  ctx: Pick<UnitPanelModelContext, 'goods'>,
  title: string,
  goods: readonly { readonly good: number; readonly amount: number }[],
): string {
  const copy = messages().hud.settlerPanel;
  const lines = goods.map(({ good, amount }) =>
    formatMessage(copy.vehicleLoadGood, { amount, good: goodLabel(ctx, good) }),
  );
  return formatMessage(copy.vehicleLoad, {
    vehicle: title,
    goods: lines.length === 0 ? copy.vehicleEmpty : lines.join(', '),
  });
}

/** The job `ent` is played as through the context's identity seam, which names and draws him: a soldier's
 *  the class of the weapon he wields, a woman's, a girl's, a boy's or a baby's for the civilian, a hero's
 *  his hero's, a monster's its species', anyone else's his trade; undefined for a settler played as no
 *  job. */
export function playedJobIn(
  ctx: Pick<UnitPanelModelContext, 'identityOf'>,
  ent: Pick<SnapshotEntity, 'components'>,
): number | undefined {
  const identity = ctx.identityOf(ent.components);
  return identity === undefined ? settlerJobType(ent) : (identity.jobType ?? undefined);
}

/**
 * A job's display name, shared by the worker-slot rows and a settler's profession title. Roles outside the
 * profession picker (the life stages) are keyed by the content job's string id through the locale
 * catalog. Every hero role is shown as the generic role "Hero": maps reuse one hero body for different
 * named characters, so the job id is not a reliable personal name.
 */
export function jobDisplayName(
  ctx: Pick<UnitPanelModelContext, 'jobs'>,
  jobType: number | undefined,
): string {
  if (jobType === undefined) return jobLabel(undefined);
  if (professionDefForJob(jobType) !== undefined) return jobLabel(jobType);
  const job = ctx.jobs.find((j) => j.typeId === jobType);
  const roles: Readonly<Record<string, string | undefined>> = messages().roleNames;
  const role = job?.id !== undefined ? roles[job.id] : undefined;
  const hero = systems.isHeroJobOfRows(ctx.jobs, jobType) ? messages().hud.groupPanel.role.hero : undefined;
  return role ?? hero ?? job?.name ?? jobLabel(jobType);
}

/** A trade's plural, as a row of its people is headed: the profession's plural, also for a sandbox
 *  workshop's rebased slot trade, else the job's name. */
export function jobPluralName(ctx: Pick<UnitPanelModelContext, 'jobs'>, jobType: number | undefined): string {
  const profession = professionDefForJob(jobType === undefined ? undefined : canonicalJobType(jobType))?.key;
  return profession === undefined
    ? jobDisplayName(ctx, jobType)
    : messages().hud.groupPanel.professions[profession];
}

/** Whether a job slot is the transport trade, decided by the sim's own carrier rule over the panel's
 *  content slice so the HUD cannot classify it differently. */
export function isCarrierJob(ctx: Pick<UnitPanelModelContext, 'jobs'>, jobType: number): boolean {
  const job = ctx.jobs.find((j) => j.typeId === jobType);
  return job !== undefined && systems.isCarrierJobRow(job);
}
