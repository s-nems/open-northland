import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;

/** What the crews read of the content. */
export interface CrewRules {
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
export type CrewRefusal = 'notVehicle' | 'noSeats' | 'otherOwner' | 'job' | 'full';

/** One of a vehicle's crew as the map names them, and why the game leaves him off it, null where it
 *  seats him. */
export interface CrewMember {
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
  const type = rules.vehicle(vehicle.vehicle);
  if (type === undefined) return 'noSeats';
  if (person.seat !== vehicle.seat) return 'otherOwner';
  if (!type.admits(person.job)) return 'job';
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
  const inside = rules.vehicle(target.vehicle)?.boarded === true;
  return { script: editPerson(script, person, (each) => ({ ...each, crews: { vehicle, inside } })) };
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
    person.crews === undefined || person.crews.inside === inside
      ? person
      : { ...person, crews: { ...person.crews, inside } },
  );
}
