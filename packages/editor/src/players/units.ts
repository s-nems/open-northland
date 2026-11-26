import type { ScriptDocument, Seat, UnitId } from '@open-northland/data/map-format';
import { freeId, type IdRefusal } from '../model/index.js';
import { type PlacedShape, placeShapes, type StartGround, type StartNode } from './placing.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { kind: 'person' }>;

/** A unit as the script holds it but for its id and node, each kind's own fields kept. */
export type NewUnit = Unit extends infer Each
  ? Each extends Unit
    ? Omit<Each, 'id' | 'hx' | 'hy'>
    : never
  : never;

/** A unit to add and the node it should stand on, or as near it as the ground lets it. */
export interface WantedUnit {
  readonly unit: NewUnit;
  readonly at: StartNode;
}

/** Why an edit of a start changed nothing: the units' ids ran out, or a unit found no node to stand on. */
export type StartRefusal = IdRefusal | 'noRoom';

/** A start's edit: the script it makes and the units it put on a node they did not hold, or why not. */
export type StartChange =
  | { readonly script: ScriptDocument; readonly placed: readonly Unit[] }
  | { readonly refused: StartRefusal };

/** The units of `seat`, in the script's order. */
export function seatUnits(script: ScriptDocument, seat: Seat): readonly Unit[] {
  return script.units.filter((unit) => unit.seat === seat);
}

/** What `unit` asks of the ground; a vehicle sails where it stands on water. */
export function shapeOf(unit: Unit | NewUnit, ground: StartGround, at: StartNode): PlacedShape {
  switch (unit.kind) {
    case 'building':
      return { kind: 'building', house: unit.house, level: unit.level };
    case 'vehicle':
      return { kind: 'vehicle', sails: ground.water(at.hx, at.hy) };
    default:
      return { kind: unit.kind };
  }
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
    const attached = unit.attachedTo?.filter((id) => !ids.has(id));
    const crewsGone = unit.crews !== undefined && ids.has(unit.crews.vehicle);
    if (attached?.length === unit.attachedTo?.length && !crewsGone) return [unit];
    const { attachedTo: _, crews, ...rest } = unit;
    const kept: Person = { ...rest };
    if (attached !== undefined && attached.length > 0) kept.attachedTo = attached;
    if (crews !== undefined && !crewsGone) kept.crews = crews;
    return [kept];
  });
  const families = script.families.filter((link) =>
    link.kind === 'marry'
      ? !ids.has(link.woman) && !ids.has(link.man)
      : !ids.has(link.child) && !ids.has(link.woman),
  );
  return { ...script, units, families };
}

/**
 * `script` without the units of `removed` and with `added` standing on their nodes or the nearest the
 * ground lets them, beside the units of `seat` that stay, each under a new id. Refused when the ids run
 * out or a unit finds no node.
 */
export function replaceUnits(
  script: ScriptDocument,
  seat: Seat,
  removed: ReadonlySet<string>,
  added: readonly WantedUnit[],
  ground: StartGround,
): StartChange {
  const staying = seatUnits(script, seat).filter((unit) => !removed.has(unit.id));
  const placing = placeShapes(
    ground,
    added.map(({ unit, at }) => ({ shape: shapeOf(unit, ground, at), at })),
    staying.map((unit) => ({ shape: shapeOf(unit, ground, unit), at: unit })),
  );
  if ('unplaced' in placing) return { refused: 'noRoom' };
  const kept = withoutUnits(script, removed);
  const placed: Unit[] = [];
  let last: UnitId | null = null;
  for (const [at, node] of placing.nodes.entries()) {
    const wanted = added[at];
    if (wanted === undefined) continue;
    last = freeId('u', last === null ? kept.units.map((each) => each.id) : [last]);
    if (last === null) return { refused: 'noFreeId' };
    placed.push(placedUnit(wanted.unit, last, node));
  }
  return { script: { ...kept, units: [...kept.units, ...placed] }, placed };
}

function placedUnit(unit: NewUnit, id: UnitId, { hx, hy }: StartNode): Unit {
  return { ...unit, id, hx, hy };
}
