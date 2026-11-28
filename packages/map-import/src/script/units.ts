import type { TerrainEntities } from '@open-northland/data';
import {
  type Family,
  FIRST_FIGHT_TRACK,
  type GroupId,
  LAST_FIGHT_TRACK,
  MAX_LONG_LIST_ENTRIES,
  NAMED_SEAT_PLAYER,
  NO_PEOPLE_NAME,
  Unit,
  type UnitId,
} from '@open-northland/data/map-format';
import type { ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type DropReason, type LiftTally, ScriptRefused, Unstorable, withinCap } from './report.js';
import { isAmount, isSeat } from './values.js';

/** The size of a map's lattice, in nodes. */
export interface Lattice {
  readonly width: number;
  readonly height: number;
}

export interface UnitContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  readonly lattice: Lattice;
}

type Stock = NonNullable<Extract<Unit, { kind: 'building' }>['stock']>;
type Person = Extract<Unit, { kind: 'person' }>;
type Experience = NonNullable<Person['experience']>;
type GroupKind = 'people' | 'vehicles' | 'buildings' | 'animals';
type UnitFields = Unit extends infer U ? (U extends Unit ? Omit<U, 'id'> : never) : never;

/** A placement the world build skips, and why. */
class Dropped extends Error {
  constructor(readonly reason: DropReason) {
    super(reason);
  }
}

const nodeKey = (hx: number, hy: number): string => `${hx},${hy}`;

const isBlankName = (name: string): boolean => name.trim() === '';

/**
 * A map's authored placements as units, in kind order: buildings, vehicles, people, animals,
 * signposts, each kind in source order. Units name each other by id where the source names a node:
 * a person's buildings and vehicle, a family's people, each the first unit placed on that node. A
 * placement the world build skips is left out: a name that joins to no record, a node off the map,
 * a second building on a node, a vehicle or signpost of no seat. A settler the content plays as
 * another tribe and trade is stored as that one, and one of blank tribe and job names as a man of no
 * people (`NO_PEOPLE_NAME`), the one unresolved shape the world build places.
 */
export function liftUnits(
  context: UnitContext,
  entities: TerrainEntities | undefined,
): { readonly units: Unit[]; readonly families: Family[] } {
  const { names, registry, tally, lattice } = context;
  const units: Unit[] = [];
  const buildingAt = new Map<string, UnitId>();
  const vehicleAt = new Map<string, UnitId>();
  const personAt = new Map<string, UnitId>();

  const onMap = (hx: number, hy: number): boolean =>
    hx >= 0 && hy >= 0 && hx < lattice.width && hy < lattice.height;
  const placed = (hx: number, hy: number): { readonly hx: number; readonly hy: number } => {
    if (!onMap(hx, hy)) throw new Dropped('unitOffMap');
    return { hx, hy };
  };
  /** The owner the game gives a placement: a seat, or none for any other player. */
  const owner = (player: number): number | 'wild' => {
    if (isSeat(player)) return player;
    if (player !== NAMED_SEAT_PLAYER) tally.changed('ownerless');
    return 'wild';
  };
  const seat = (player: number): number => {
    if (!isSeat(player)) throw new Dropped('unitOfNoSeat');
    return player;
  };
  const named = <Name>(name: Name | undefined): Name => {
    if (name === undefined) throw new Dropped('unitNameUnresolved');
    return name;
  };
  /** The tribe and trade a settler of names `tribe` and `job` is stored as. */
  const playedAs = (tribe: string, job: string): { readonly tribe: string; readonly job: string } => {
    if (isBlankName(tribe) && isBlankName(job)) return { tribe: NO_PEOPLE_NAME, job: NO_PEOPLE_NAME };
    const authoredJob = named(names.job.named(job));
    const authoredTribe = named(names.placedTribe.named(tribe));
    const played = names.unit(authoredTribe, authoredJob);
    if (played.tribe !== authoredTribe.slug || played.job !== authoredJob.slug) tally.changed('legacyUnit');
    return played;
  };
  const group = (kind: GroupKind, number: number | undefined): { readonly group?: GroupId } => {
    if (number === undefined || number === 0) return {};
    // Buildings and animals share their numbers, and a unit joins only a group of its own kind.
    if (kind === 'animals' && registry.objectGroupKind(number) === 'buildings')
      throw new ScriptRefused(`an animal carries ${number}, the number of a buildings group`);
    return { group: registry.group(kind, number) };
  };
  const stock = (goods: readonly { readonly name: string; readonly count: number }[] | undefined) => {
    const counts = new Map<string, number>();
    for (const { name, count } of goods ?? []) {
      const good = names.good.named(name)?.slug;
      if (good === undefined) tally.dropped('unitDetailUnresolved');
      else counts.set(good, amount((counts.get(good) ?? 0) + count));
    }
    const rows: Stock = [...counts].map(([good, count]) => ({ good, count }));
    return rows.length === 0 ? {} : { stock: rows };
  };
  /**
   * Adds the unit `make` gives, unless it is one the world build skips. A unit the game places and
   * the document cannot hold refuses the map: a unit has no place to keep a source line in. So
   * `make` checks what makes the world build skip a unit, its node, seat and name, before anything
   * that only a placed unit must hold.
   */
  const place = (kind: Unit['kind'], make: () => UnitFields): UnitId | undefined => {
    const id: UnitId = `u${units.length + 1}`;
    try {
      const fields = make();
      const parsed = Unit.safeParse({ id, ...fields });
      if (!parsed.success) throw new Unstorable('valueOutOfRange');
      withinCap(units.length + 1, MAX_LONG_LIST_ENTRIES, 'the units');
      units.push(parsed.data);
      return id;
    } catch (error) {
      if (error instanceof Unstorable)
        throw new ScriptRefused(
          `placed ${kind} ${units.length + 1} holds what no unit stores (${error.reason})`,
        );
      if (!(error instanceof Dropped)) throw error;
      tally.dropped(error.reason);
      return undefined;
    }
  };
  /** `value`, an amount a unit stores; any other the game still counts, so it is no drop. */
  const amount = (value: number): number => {
    if (!isAmount(value)) throw new Unstorable('valueOutOfRange');
    return value;
  };
  const remember = (at: Map<string, UnitId>, hx: number, hy: number, id: UnitId | undefined): void => {
    const key = nodeKey(hx, hy);
    if (id !== undefined && !at.has(key)) at.set(key, id);
  };

  for (const b of entities?.buildings ?? []) {
    const id = place('building', () => {
      const node = placed(b.hx, b.hy);
      if (buildingAt.has(nodeKey(b.hx, b.hy))) throw new Dropped('buildingOnTakenNode');
      const house = named(names.house(b.name, b.level));
      return {
        kind: 'building',
        ...node,
        seat: owner(b.player),
        house,
        level: b.level,
        ...group('buildings', b.missionId),
        ...stock(b.goods),
      };
    });
    remember(buildingAt, b.hx, b.hy, id);
  }
  for (const v of entities?.vehicles ?? []) {
    const id = place('vehicle', () => ({
      kind: 'vehicle',
      ...placed(v.hx, v.hy),
      seat: seat(v.player),
      vehicle: named(names.vehicleType.named(v.type)).slug,
      tribe: named(names.placedTribe.named(v.tribe)).slug,
      ...group('vehicles', v.missionId),
      ...stock(v.goods),
    }));
    remember(vehicleAt, v.hx, v.hy, id);
  }
  for (const h of entities?.humans ?? []) {
    const id = place('person', () => {
      const node = placed(h.hx, h.hy);
      const played = playedAs(h.tribe, h.role);
      const gathers = h.producedGood === undefined ? undefined : names.good.named(h.producedGood)?.slug;
      if (h.producedGood !== undefined && gathers === undefined) tally.dropped('unitDetailUnresolved');
      const attachedTo = (h.attach ?? []).flatMap((anchor) => {
        const building = buildingAt.get(nodeKey(anchor.hx, anchor.hy));
        if (building === undefined) tally.dropped('linkToNothing');
        return building === undefined ? [] : [building];
      });
      const boarded = h.boardVehicleAt;
      const vehicle = boarded === undefined ? undefined : vehicleAt.get(nodeKey(boarded.hx, boarded.hy));
      if (boarded !== undefined && vehicle === undefined) tally.dropped('linkToNothing');
      const experience: Experience = (h.experience ?? []).map(({ track, amount: gained }) => {
        const fight = track >= FIRST_FIGHT_TRACK && track <= LAST_FIGHT_TRACK;
        const stored = fight ? track : names.experienceTrack(track);
        // The game counts a track without a record too, so such a line cannot be left out.
        if (stored === undefined) throw new Unstorable('nameUnresolved');
        return { track: stored, amount: amount(gained) };
      });
      return {
        kind: 'person',
        ...node,
        seat: owner(h.player),
        tribe: played.tribe,
        job: played.job,
        ...group('people', h.missionId),
        ...(h.behaviourFlags === undefined || h.behaviourFlags === 0 ? {} : { behaviour: h.behaviourFlags }),
        ...(gathers === undefined ? {} : { gathers }),
        ...(attachedTo.length === 0 ? {} : { attachedTo }),
        ...(boarded === undefined || vehicle === undefined
          ? {}
          : { crews: { vehicle, inside: boarded.inside } }),
        ...(experience.length === 0 ? {} : { experience }),
      };
    });
    remember(personAt, h.hx, h.hy, id);
  }
  for (const a of entities?.animals ?? []) {
    place('animal', () => ({
      kind: 'animal',
      ...placed(a.hx, a.hy),
      species: named(names.species(a.species)),
      seat: owner(a.player),
      ...group('animals', a.missionId),
      ...(a.behaviour === undefined || a.behaviour === 0 ? {} : { behaviour: a.behaviour }),
    }));
  }
  for (const guide of entities?.guides ?? []) {
    place('signpost', () => ({ kind: 'signpost', seat: seat(guide.player), ...placed(guide.hx, guide.hy) }));
  }

  const families: Family[] = [];
  for (const link of entities?.familyLinks ?? []) {
    const woman = personAt.get(nodeKey(link.woman.hx, link.woman.hy));
    const other = link.kind === 'marry' ? link.man : link.child;
    const second = personAt.get(nodeKey(other.hx, other.hy));
    if (woman === undefined || second === undefined) tally.dropped('linkToNothing');
    else if (link.kind === 'marry') families.push({ kind: 'marry', woman, man: second });
    else families.push({ kind: 'childOf', child: second, woman });
  }
  return { units, families };
}
