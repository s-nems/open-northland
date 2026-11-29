import type { ScriptDocument, Seat, UnitId } from '@open-northland/data/map-format';
import { freeId } from '../model/index.js';
import type { LatticeNode } from './nodes.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { kind: 'person' }>;
type Family = ScriptDocument['families'][number];

/** What the pasted copies of units leave out, all of which rules or other units name: homes and
 *  workplaces, crews and family links to units not copied with them, and their groups, with them the names
 *  of the people the game names by their group; and what belonged to a seat the map no longer has: its
 *  units, not pasted, and the owner of its walls and gates, which stand without one. */
export interface LeftOut {
  readonly homes: number;
  readonly crews: number;
  readonly families: number;
  readonly groups: number;
  readonly names: number;
  readonly seatless: number;
  readonly unowned: number;
}

export const NOTHING_LEFT_OUT: LeftOut = {
  homes: 0,
  crews: 0,
  families: 0,
  groups: 0,
  names: 0,
  seatless: 0,
  unowned: 0,
};

/** Whether a unit of `seat` stands on a map of the seats `seats`: the wild's do, and a seat's it has. */
export const seatedOn = (seats: ReadonlySet<Seat>, seat: Unit['seat']): boolean =>
  seat === 'wild' || seats.has(seat);

/** The entries of `units` a map of the seats `seats` takes ({@link seatedOn}), with the family links
 *  between them, and how many units it left out; the very lists where it leaves out none. */
export function seatedUnits<Entry extends { readonly unit: Unit }>(
  units: readonly Entry[],
  families: readonly Family[],
  seats: ReadonlySet<Seat>,
): { readonly units: readonly Entry[]; readonly families: readonly Family[]; readonly seatless: number } {
  const kept = units.filter(({ unit }) => seatedOn(seats, unit.seat));
  if (kept.length === units.length) return { units, families, seatless: 0 };
  const ids = new Set<string>(kept.map(({ unit }) => unit.id));
  return {
    units: kept,
    families: families.filter((link) =>
      link.kind === 'marry'
        ? ids.has(link.woman) && ids.has(link.man)
        : ids.has(link.child) && ids.has(link.woman),
    ),
    seatless: units.length - kept.length,
  };
}

/** `unit` outside every group, which a rule's line names. */
function ungrouped(unit: Unit): Unit {
  switch (unit.kind) {
    case 'signpost':
      return unit;
    case 'building': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'person': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'animal': {
      const { group: _, ...rest } = unit;
      return rest;
    }
    case 'vehicle': {
      const { group: _, ...rest } = unit;
      return rest;
    }
  }
}

/** A person's homes, workplaces and crew taken over to the copies `copies` names, the others left out,
 *  and how many of each were. */
function relinked(
  person: Person,
  copies: ReadonlyMap<string, UnitId>,
): { readonly person: Person; readonly homes: number; readonly crews: number } {
  const { attachedTo, crews, ...rest } = person;
  const attached = (attachedTo ?? []).flatMap((id) => {
    const copy = copies.get(id);
    return copy === undefined ? [] : [copy];
  });
  const vehicle = crews === undefined ? undefined : copies.get(crews.vehicle);
  const next: Person = { ...rest };
  if (attached.length > 0) next.attachedTo = attached;
  if (crews !== undefined && vehicle !== undefined) next.crews = { ...crews, vehicle };
  return {
    person: next,
    homes: (attachedTo?.length ?? 0) - attached.length,
    crews: crews !== undefined && vehicle === undefined ? 1 : 0,
  };
}

/**
 * Copies of `copied`, each on its node, under ids past every id of `taken`, so no copy takes the id of a
 * unit the map holds or a paste puts out of the way: each outside every group, a person of `named` without
 * the name his group gave him, its homes, workplaces and crew taken over to the copies of the units they
 * name and the others left out; and `families`, links between copied units, as links between their
 * copies. What a field of the format stores and no link names stays. Null once the ids run out.
 */
export function pastedUnits(
  copied: readonly { readonly unit: Unit; readonly at: LatticeNode }[],
  families: readonly Family[],
  taken: readonly string[],
  named: ReadonlySet<string> = new Set(),
): {
  readonly units: Unit[];
  readonly families: Family[];
  readonly left: Pick<LeftOut, 'homes' | 'crews' | 'groups' | 'names'>;
} | null {
  const copies = new Map<string, UnitId>();
  let last: UnitId | null = null;
  for (const { unit } of copied) {
    last = freeId('u', last === null ? taken : [last]);
    if (last === null) return null;
    copies.set(unit.id, last);
  }
  let [homes, crews, groups, names] = [0, 0, 0, 0];
  const units = copied.map(({ at, unit }) => {
    if (unit.kind !== 'signpost' && unit.group !== undefined) groups++;
    if (named.has(unit.id)) names++;
    const placed = { ...ungrouped(unit), id: copies.get(unit.id) ?? unit.id, hx: at.hx, hy: at.hy };
    if (placed.kind !== 'person') return placed;
    const linked = relinked(placed, copies);
    homes += linked.homes;
    crews += linked.crews;
    return linked.person;
  });
  const copyOf = (id: string): UnitId => copies.get(id) ?? (id as UnitId);
  return {
    units,
    families: families.map(
      (link): Family =>
        link.kind === 'marry'
          ? { kind: 'marry', woman: copyOf(link.woman), man: copyOf(link.man) }
          : { kind: 'childOf', child: copyOf(link.child), woman: copyOf(link.woman) },
    ),
    left: { homes, crews, groups, names },
  };
}
