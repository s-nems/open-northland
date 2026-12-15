import type { Seat } from '@open-northland/data';
import type { GroupId, ScriptDocument } from '@open-northland/map-format';
import { relinked, storedLinks } from '../objects/links.js';
import type { HeadquartersTest } from './starts.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { kind: 'person' }>;
type Group = ScriptDocument['groups'][number];

/** The group `unit` belongs to; a signpost belongs to none. */
export const groupOf = (unit: Unit): GroupId | undefined =>
  unit.kind === 'signpost' ? undefined : unit.group;

/** What taking the units of `ids` off the map takes with them, which the author is told before: the
 *  groups left without a member, and the lines that name them (family links, homes, workplaces, crews). */
export function removalEffects(
  script: ScriptDocument,
  ids: ReadonlySet<string>,
): { readonly emptied: readonly Group[]; readonly links: number } {
  const members = new Map<string, number>();
  for (const unit of script.units) {
    const group = groupOf(unit);
    if (group !== undefined && !ids.has(unit.id)) members.set(group, (members.get(group) ?? 0) + 1);
  }
  const held = new Set(
    script.units.flatMap((unit) => {
      const group = groupOf(unit);
      return ids.has(unit.id) && group !== undefined ? [group] : [];
    }),
  );
  const emptied = script.groups.filter((group) => held.has(group.id) && !members.has(group.id));
  let links = script.families.filter((link) =>
    link.kind === 'couple'
      ? ids.has(link.woman) || ids.has(link.man)
      : ids.has(link.child) || ids.has(link.mother),
  ).length;
  for (const unit of script.units) {
    if (unit.kind !== 'person' || ids.has(unit.id)) continue;
    links += storedLinks(unit).filter(({ building }) => ids.has(building)).length;
    if (unit.crews !== undefined && ids.has(unit.crews.vehicle)) links += 1;
  }
  return { emptied, links };
}

/** A seat a removal leaves without a headquarters, so without a start. */
interface LostStart {
  readonly seat: Seat;
  /** How many goods the stores of its removed headquarters hold. */
  readonly goods: number;
}

/** The seats, in seat order, whose every headquarters is among `ids`, each with the goods those hold. */
export function startsLost(
  script: ScriptDocument,
  ids: ReadonlySet<string>,
  isHeadquarters: HeadquartersTest,
): readonly LostStart[] {
  const removed = new Map<Seat, number>();
  const kept = new Set<Seat>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || !isHeadquarters(unit)) {
      continue;
    }
    if (!ids.has(unit.id)) kept.add(unit.seat);
    else {
      const goods = (unit.stock ?? []).reduce((sum, row) => sum + row.amount, 0);
      removed.set(unit.seat, (removed.get(unit.seat) ?? 0) + goods);
    }
  }
  return [...removed]
    .filter(([seat]) => !kept.has(seat))
    .sort(([a], [b]) => a - b)
    .map(([seat, goods]) => ({ seat, goods }));
}

/**
 * `script` without the units of `ids`, and without what names them: the family links, a person's home
 * or workplace and the vehicle a person crews.
 */
export function withoutUnits(script: ScriptDocument, ids: ReadonlySet<string>): ScriptDocument {
  if (!script.units.some((unit) => ids.has(unit.id))) return script;
  const units = script.units.flatMap((unit): Unit[] => {
    if (ids.has(unit.id)) return [];
    if (unit.kind !== 'person') return [unit];
    const linksGone = storedLinks(unit).some(({ building }) => ids.has(building));
    const crewsGone = unit.crews !== undefined && ids.has(unit.crews.vehicle);
    if (!linksGone && !crewsGone) return [unit];
    const { crews, ...rest } = relinked(unit, (building) => (ids.has(building) ? undefined : building));
    const kept: Person = { ...rest };
    if (crews !== undefined && !crewsGone) kept.crews = crews;
    return [kept];
  });
  const families = script.families.filter((link) =>
    link.kind === 'couple'
      ? !ids.has(link.woman) && !ids.has(link.man)
      : !ids.has(link.child) && !ids.has(link.mother),
  );
  return { ...script, units, families };
}

/** The groups of buildings with trade offers that hold a building of `ids` and none besides. */
export function tradedGroupsLeft(script: ScriptDocument, ids: ReadonlySet<string>): ReadonlySet<string> {
  const left = new Set<string>();
  const kept = new Set<string>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || unit.group === undefined) continue;
    (ids.has(unit.id) ? left : kept).add(unit.group);
  }
  const traded = script.groups.filter(
    (group) =>
      group.kind === 'buildings' &&
      (group.trades?.length ?? 0) > 0 &&
      left.has(group.id) &&
      !kept.has(group.id),
  );
  return new Set(traded.map((group) => group.id));
}

/**
 * `script` without the units of `ids` and what names them, as {@link withoutUnits} takes them, and
 * without the trade offers of the groups of buildings they leave without a building: the game trades
 * only at a building. The groups stay, since rules may name them.
 */
export function withoutUnitsAndTrades(script: ScriptDocument, ids: ReadonlySet<string>): ScriptDocument {
  // No unit to take off, as a placement over bare ground has: no pass over the map's units.
  if (ids.size === 0) return script;
  const traded = tradedGroupsLeft(script, ids);
  const kept = withoutUnits(script, ids);
  if (traded.size === 0) return kept;
  const groups = kept.groups.map((group): Group => {
    if (group.kind !== 'buildings' || !traded.has(group.id)) return group;
    const { trades: _, ...rest } = group;
    return rest;
  });
  return { ...kept, groups };
}
