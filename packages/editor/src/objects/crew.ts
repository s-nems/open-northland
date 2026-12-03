import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import type { JobOf } from './played.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;

/** What the crews read of the content. */
export interface CrewRules {
  readonly jobOf: JobOf;
  /** What vehicle type `vehicle` seats: how many people in all, its commander among them, whether it
   *  takes a person of trade `job`, and whether its crew starts aboard as a ship's does. Undefined for a
   *  type that seats nobody or that the content lacks. */
  vehicle(
    vehicle: string,
  ):
    | { readonly seats: number; readonly admits: (job: string) => boolean; readonly boarded: boolean }
    | undefined;
}

/** Why the game leaves a person off a vehicle's crew, or why the editor refuses to seat him: the unit
 *  named is no vehicle, the vehicle seats nobody, it is another player's, its type takes no person of his
 *  trade, or everyone before him filled it. */
type CrewRefusal = 'notVehicle' | 'noSeats' | 'otherOwner' | 'job' | 'full';

/** One of a vehicle's crew as the map names them, and why the game leaves him off it, null where it
 *  seats him. */
interface CrewMember {
  readonly person: Person;
  readonly refused: CrewRefusal | null;
}

/** Why the game would leave `person` off `vehicle` with `seated` people on it already; null where it
 *  seats him. */
function refusalOf(
  person: Person,
  vehicle: Unit | undefined,
  seated: number,
  rules: CrewRules,
): CrewRefusal | null {
  if (vehicle?.kind !== 'vehicle') return 'notVehicle';
  const type = rules.vehicle(vehicle.vehicleType);
  if (type === undefined) return 'noSeats';
  if (person.seat !== vehicle.seat) return 'otherOwner';
  const job = rules.jobOf(person);
  if (job === undefined || !type.admits(job)) return 'job';
  return seated >= type.seats ? 'full' : null;
}

/**
 * The people the map puts on vehicle `id`, in placement order, each with why the game leaves him off.
 * Original behavior: the game seats a map's crew in the order of its people, the first as the commander,
 * through the same gate as a player's order: the vehicle's owner, a trade its type takes, a free seat.
 * Its cost is a pass over the units.
 */
export function crewOf(script: ScriptDocument, id: UnitId, rules: CrewRules): CrewMember[] {
  const vehicle = script.units.find((unit) => unit.id === id);
  let seated = 0;
  return script.units.flatMap((unit) => {
    if (unit.kind !== 'person' || unit.crews?.vehicle !== id) return [];
    const refused = refusalOf(unit, vehicle, seated, rules);
    if (refused === null) seated += 1;
    return [{ person: unit, refused }];
  });
}

/** `script` with person `id` made by `edit`; the very script where he does not change. */
function editPerson(script: ScriptDocument, id: UnitId, edit: (person: Person) => Person): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'person' || unit.id !== id) return unit;
    const next = edit(unit);
    if (next !== unit) changed = true;
    return next;
  });
  return changed ? { ...script, units } : script;
}

/**
 * `script` with `person` on the crew of `vehicle`, starting aboard where its type's crew does, or why the
 * game would not seat him. A person of another crew leaves it; one already on this crew changes nothing.
 */
export function seatInCrew(
  script: ScriptDocument,
  person: UnitId,
  vehicle: UnitId,
  rules: CrewRules,
): { readonly script: ScriptDocument } | { readonly refused: CrewRefusal | 'notPerson' } {
  const unit = script.units.find((each) => each.id === person);
  if (unit?.kind !== 'person') return { refused: 'notPerson' };
  if (unit.crews?.vehicle === vehicle) return { script };
  const target = script.units.find((each) => each.id === vehicle);
  const seated = crewOf(script, vehicle, rules).filter((member) => member.refused === null).length;
  const refused = refusalOf(unit, target, seated, rules);
  if (refused !== null || target?.kind !== 'vehicle') return { refused: refused ?? 'notVehicle' };
  const crews: NonNullable<Person['crews']> =
    rules.vehicle(target.vehicleType)?.boarded === true ? { vehicle, inside: true } : { vehicle };
  return { script: editPerson(script, person, (each) => ({ ...each, crews })) };
}

/** `script` with person `id` on no crew. */
export function leaveCrew(script: ScriptDocument, id: UnitId): ScriptDocument {
  return editPerson(script, id, (person) => {
    if (person.crews === undefined) return person;
    const { crews: _, ...rest } = person;
    return rest;
  });
}

/** `script` with crewman `id` starting aboard his vehicle, or beside it where the map placed him. */
export function setCrewInside(script: ScriptDocument, id: UnitId, inside: boolean): ScriptDocument {
  return editPerson(script, id, (person) =>
    person.crews === undefined || (person.crews.inside === true) === inside
      ? person
      : {
          ...person,
          crews: inside ? { vehicle: person.crews.vehicle, inside } : { vehicle: person.crews.vehicle },
        },
  );
}

/** Whether the game seats each person of `script` on the crew his map names, by his id; one of no crew is
 *  left out. Its cost is a pass over the units. */
function seatedCrews(script: ScriptDocument, rules: CrewRules): ReadonlyMap<UnitId, boolean> {
  const vehicles = new Map<UnitId, Unit>();
  for (const unit of script.units) if (unit.kind === 'vehicle') vehicles.set(unit.id, unit);
  const seated = new Map<UnitId, number>();
  const seats = new Map<UnitId, boolean>();
  for (const unit of script.units) {
    if (unit.kind !== 'person' || unit.crews === undefined) continue;
    const { vehicle } = unit.crews;
    const held = seated.get(vehicle) ?? 0;
    const taken = refusalOf(unit, vehicles.get(vehicle), held, rules) === null;
    if (taken) seated.set(vehicle, held + 1);
    seats.set(unit.id, taken);
  }
  return seats;
}

/**
 * `next`, an edit of `before`, without the crew places the game seated in `before` and leaves out in
 * `next`, and the people who lost them, in placement order: a vehicle's new type that seats fewer or none,
 * or takes no such trade, or a person's new trade his vehicle does not take.
 */
export function withoutLostCrews(
  before: ScriptDocument,
  next: ScriptDocument,
  rules: CrewRules,
): { readonly script: ScriptDocument; readonly lost: readonly UnitId[] } {
  const was = seatedCrews(before, rules);
  const now = seatedCrews(next, rules);
  const lost = [...now].flatMap(([id, taken]) => (!taken && was.get(id) === true ? [id] : []));
  return { script: lost.reduce(leaveCrew, next), lost };
}
