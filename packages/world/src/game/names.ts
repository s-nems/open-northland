import { localizedBuildingName } from '@open-northland/content/catalog/building-i18n';
import { vikingBuildingByTypeId } from '@open-northland/content/catalog/buildings';
import { professionDefForJob } from '@open-northland/content/catalog/professions';
import type { UiString } from '@open-northland/content/gui/gfx';
import type { ContentSet } from '@open-northland/data';
import { currentLocale, messages, professionLabel } from '@open-northland/i18n';
import { type DiplomacyState, systems } from '@open-northland/sim';
import { num, type SnapshotEntity } from './snapshot/index.js';
import { vehicleLabel } from './technology.js';

type BuildingDef = ContentSet['buildings'][number];
type JobDef = ContentSet['jobs'][number];
type VehicleDef = ContentSet['vehicles'][number];

/** A settler's profession name from the shared profession catalog, so it matches the picker's label;
 *  idle or unknown falls back to the localized idle label. */
function jobLabel(jobType: number | undefined): string {
  const def = professionDefForJob(jobType);
  if (def !== undefined) return professionLabel(def.key);
  return professionLabel('idle');
}

export function buildingDef(
  ctx: { readonly buildings: readonly BuildingDef[] },
  typeId: number | undefined,
): BuildingDef | undefined {
  if (typeId === undefined) return undefined;
  return ctx.buildings.find((b) => b.typeId === typeId);
}

export function buildingTitle(
  ctx: { readonly buildings: readonly BuildingDef[] },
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
  ctx: { readonly buildings: readonly BuildingDef[] },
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

/** The type name the panel titles a vehicle by, the content's own name when the catalog lacks one. */
export function vehicleTitle(
  ctx: { readonly vehicles: readonly VehicleDef[] },
  typeId: number | undefined,
): string {
  if (typeId === undefined) return messages().hud.vehicle;
  return vehicleLabel({ vehicles: ctx.vehicles }, typeId) ?? messages().hud.vehicle;
}

/**
 * A job's display name, shared by the worker-slot rows and a settler's profession title. Roles outside the
 * profession picker (the life stages) are keyed by the content job's string id through the locale
 * catalog. Every hero role is shown as the generic role "Hero": maps reuse one hero body for different
 * named characters, so the job id is not a reliable personal name.
 */
export function jobDisplayName(
  ctx: { readonly jobs: readonly JobDef[] },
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

/** A wall's or a gate's name. */
export function palisadeTitle(ent: SnapshotEntity): string {
  const hud = messages().hud;
  const wall = ent.components.Palisade as { gate?: unknown; piece?: unknown } | undefined;
  // The stone kit is the one wall laid piece by piece.
  if (wall?.piece === true) return wall.gate != null ? hud.stoneGate : hud.stoneWall;
  return wall?.gate != null ? hud.gate : hud.palisade;
}

/** The decoded `misclogic` rows naming each stance. */
const STANCE_STRING_ID: Readonly<Record<DiplomacyState, number>> = {
  friend: 200,
  neutral: 201,
  enemy: 202,
};

/** A stance in the player's language. */
export function diplomacyStanceText(uiString: UiString, state: DiplomacyState): string {
  return uiString('misclogic', STANCE_STRING_ID[state], messages().hud.diplomacyStances[state]);
}
