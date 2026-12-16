import { peopleOnSeat } from '@open-northland/data';
import { houseKey } from '@open-northland/editor/objects';
import { type ScriptDocument, type SeatTribe, seatTribes, type UnitId } from '@open-northland/map-format';
import {
  type Fixed,
  fx,
  nodeOfPosition,
  positionOfNode,
  systems,
  type WorldSnapshot,
} from '@open-northland/sim';
import { num, placedPositionOf } from '@open-northland/world/game/snapshot/index';
import { type PlacedKind, placedKindOf, unitKindOfEntity } from '../world-units.js';

type Unit = ScriptDocument['units'][number];

/** The documents' units with the seats whose people those that name none are of. */
export type PlacedUnits = Pick<ScriptDocument, 'units' | 'seats'>;
type Entity = WorldSnapshot['entities'][number];

/** A unit the world placed, and the entity it stands as. */
interface Placed {
  readonly unit: Unit;
  readonly entity: Entity;
}

/** A built world's entities joined to the documents' units it was built from. */
export interface UnitJoin {
  readonly snapshot: WorldSnapshot;
  /** The units the world was built from, by id. */
  readonly units: ReadonlyMap<UnitId, Unit>;
  /** The people of each seat the world was built with. */
  readonly tribes: SeatTribe;
  /** The entity each unit the world placed stands as. */
  readonly entities: ReadonlyMap<UnitId, Entity>;
  /** The first unit of look `look` ({@link lookOf}) the world placed. Read the first time an edit asks,
   *  since a world drawn as built asks none. */
  template(look: string): Placed | undefined;
  /** One past the highest id of the world's entities. */
  readonly nextId: number;
}

/** A built world's snapshot with the documents' later unit edits drawn in. */
export interface DrawnUnits {
  readonly snapshot: WorldSnapshot;
  /** The units the snapshot draws by those edits rather than as the world placed them. */
  readonly edited: ReadonlySet<UnitId>;
}

/** Each placed kind's place in a {@link placeKey}. */
const KIND_CODES: Readonly<Record<PlacedKind, number>> = {
  building: 0,
  person: 1,
  vehicle: 2,
  signpost: 3,
  animal: 4,
};
/** Past every node coordinate a map's units and entities stand on, either side of 0, so a kind, a row
 *  and a column pack into one exact number: a map is at most a few thousand nodes a side. */
const NODE_SPAN = 2 ** 20;
const NODE_OFFSET = NODE_SPAN / 2;

/** A kind on a node as one number, which a map keys faster than a text. */
const placeKey = (kind: PlacedKind, hx: number, hy: number): number =>
  (KIND_CODES[kind] * NODE_SPAN + hy + NODE_OFFSET) * NODE_SPAN + hx + NODE_OFFSET;

function listed<Item>(lists: Map<number, Item[]>, key: number): Item[] {
  let list = lists.get(key);
  if (list === undefined) {
    list = [];
    lists.set(key, list);
  }
  return list;
}

/**
 * What a unit's entity draws as, apart from its node, its owner's colour, its group and its stock: two
 * units of one look stand as entities that differ only in those. Whether it has an owner at all is part
 * of it, since a wild unit's entity holds none, and so is the people of its seat for a unit that names
 * none of its own.
 */
function lookOf(unit: Unit, tribes: SeatTribe): string {
  const wild = unit.seat === 'wild';
  switch (unit.kind) {
    case 'building':
      return JSON.stringify([unit.kind, wild, houseKey(unit)]);
    case 'person':
      return JSON.stringify([
        unit.kind,
        unit.noPeople === true ? null : peopleOnSeat(unit.tribe, tribes(unit.seat)),
        unit.profession,
        unit.hero,
        unit.stage,
        unit.sex,
        unit.equipment?.weapon,
        unit.behavior,
        unit.home,
        unit.work,
        unit.crews ?? null,
        unit.experience,
      ]);
    case 'monster':
      return JSON.stringify([unit.kind, unit.species, unit.behavior, unit.scalePct]);
    case 'animal':
      return JSON.stringify([unit.kind, wild, unit.species, unit.behavior]);
    case 'vehicle':
      return JSON.stringify([unit.kind, peopleOnSeat(unit.tribe, tribes(unit.seat)), unit.vehicleType]);
    case 'signpost':
      return JSON.stringify([unit.kind, wild]);
  }
}

/** Whether what `unit` draws as follows the people of its seat, which it names none of its own. */
const ofSeatPeople = (unit: Unit): unit is Extract<Unit, { readonly kind: 'person' | 'vehicle' }> =>
  (unit.kind === 'person' && unit.noPeople !== true && unit.tribe === undefined) ||
  (unit.kind === 'vehicle' && unit.tribe === undefined);

/**
 * The entity each unit of `placed` stands as in `snapshot`, the world built from them. The world places
 * a unit on its node, and the units of one kind on one node as its entities of that kind in id order, as
 * it spawns them; a node where the counts differ, as where the world refused a unit, joins none of them.
 */
export function joinUnits(snapshot: WorldSnapshot, placed: PlacedUnits): UnitJoin {
  const { units } = placed;
  const tribes = seatTribes(placed);
  const standing = new Map<number, Entity[]>();
  let nextId = 0;
  for (const entity of snapshot.entities) {
    nextId = Math.max(nextId, entity.id + 1);
    const kind = unitKindOfEntity(entity);
    const position = placedPositionOf(entity);
    if (kind === null || position === undefined) continue;
    const { hx, hy } = nodeOfPosition(position.x, position.y);
    listed(standing, placeKey(kind, hx, hy)).push(entity);
  }
  const onNodes = new Map<number, Unit[]>();
  for (const unit of units) listed(onNodes, placeKey(placedKindOf(unit), unit.hx, unit.hy)).push(unit);
  const entities = new Map<UnitId, Entity>();
  /** The units joined, in the order the first of each look is taken in. */
  const joined: Placed[] = [];
  for (const [key, here] of onNodes) {
    const there = standing.get(key);
    if (there?.length !== here.length) continue;
    for (const [at, unit] of here.entries()) {
      const entity = there[at];
      if (entity === undefined) continue;
      entities.set(unit.id, entity);
      joined.push({ unit, entity });
    }
  }
  let templates: Map<string, Placed> | null = null;
  return {
    snapshot,
    units: new Map(units.map((unit) => [unit.id, unit])),
    tribes,
    entities,
    template(look) {
      if (templates === null) {
        templates = new Map();
        for (const placed of joined) {
          const its = lookOf(placed.unit, tribes);
          if (!templates.has(its)) templates.set(its, placed);
        }
      }
      return templates.get(look);
    },
    nextId,
  };
}

/** A building's own condition, which only its hit points draw; undefined for full and any other unit. */
function conditionOf(unit: Unit): number | undefined {
  return unit.kind === 'building' ? unit.conditionPct : undefined;
}

/** `entity`, which stands as unit `from`, as it would stand as unit `to` under `id`: as many nodes on,
 *  walking the same way, owned by `to`'s seat, and a building at the hit points its condition gives. */
function standingAs(entity: Entity, from: Unit, to: Unit, id: number): Entity {
  const before = positionOfNode(from.hx, from.hy);
  const after = positionOfNode(to.hx, to.hy);
  const dx = fx.sub(after.x, before.x);
  const dy = fx.sub(after.y, before.y);
  const components: Record<string, unknown> = { ...entity.components };
  const position = placedPositionOf(entity);
  if (position !== undefined) components.Position = { x: fx.add(position.x, dx), y: fx.add(position.y, dy) };
  const path = entity.components.PathFollow as { towardX?: unknown; towardY?: unknown } | undefined;
  if (typeof path?.towardX === 'number' && typeof path.towardY === 'number')
    components.PathFollow = {
      ...path,
      towardX: fx.add(path.towardX as Fixed, dx),
      towardY: fx.add(path.towardY as Fixed, dy),
    };
  const owner = entity.components.Owner;
  if (typeof owner === 'object' && owner !== null && typeof to.seat === 'number')
    components.Owner = { ...owner, player: to.seat };
  const health = entity.components.Health as { readonly max?: unknown } | undefined;
  const max = num(health?.max);
  if (to.kind === 'building' && max !== undefined)
    components.Health = { ...health, hitpoints: systems.conditionHitpoints(max, conditionOf(to)) };
  return { id, components };
}

/**
 * The snapshot of `join`'s world with `placed`, the documents' units now, drawn in: a unit the documents
 * moved or gave another owner or condition stands where, as whose and as hurt as they say, one they took
 * away is gone, and one they added or gave another look, its seat's people among it, stands as a unit of
 * that look the world placed, under a new id for an added one. A unit whose look the world holds no unit
 * of keeps its entity's look, or is not drawn when added; the rebuilt world draws it. The same snapshot
 * when nothing the world placed changed.
 */
export function drawUnitEdits(join: UnitJoin, placed: PlacedUnits): DrawnUnits {
  const { units } = placed;
  const tribes = seatTribes(placed);
  /** Each entity the edits change, by id: its new form, or null for one taken away. */
  const replaced = new Map<number, Entity | null>();
  const added: Entity[] = [];
  const edited = new Set<UnitId>();
  const held = new Set<UnitId>();
  let nextId = join.nextId;
  for (const unit of units) {
    held.add(unit.id);
    const built = join.units.get(unit.id);
    if (built === unit && !(ofSeatPeople(unit) && join.tribes(unit.seat) !== tribes(unit.seat))) continue;
    const entity = join.entities.get(unit.id);
    const look = lookOf(unit, tribes);
    const template = join.template(look);
    if (built !== undefined && entity !== undefined) {
      const sameLook = lookOf(built, join.tribes) === look;
      if (
        sameLook &&
        built.hx === unit.hx &&
        built.hy === unit.hy &&
        built.seat === unit.seat &&
        conditionOf(built) === conditionOf(unit)
      )
        continue;
      const from = sameLook || template === undefined ? { unit: built, entity } : template;
      replaced.set(entity.id, standingAs(from.entity, from.unit, unit, entity.id));
      edited.add(unit.id);
    } else if (built === undefined && template !== undefined) {
      added.push(standingAs(template.entity, template.unit, unit, nextId++));
      edited.add(unit.id);
    }
  }
  for (const [id, entity] of join.entities) if (!held.has(id)) replaced.set(entity.id, null);
  if (replaced.size === 0 && added.length === 0) return { snapshot: join.snapshot, edited };
  const entities: Entity[] = [];
  for (const entity of join.snapshot.entities) {
    const next = replaced.get(entity.id);
    if (next === undefined) entities.push(entity);
    else if (next !== null) entities.push(next);
  }
  // The added ids are above every other, so the list stays in ascending id order.
  entities.push(...added);
  return { snapshot: { ...join.snapshot, entities }, edited };
}
