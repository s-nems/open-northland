import { houseKey } from '@open-northland/editor/objects';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import {
  type Fixed,
  fx,
  nodeOfPosition,
  positionOfNode,
  systems,
  type WorldSnapshot,
} from '@open-northland/sim';
import { num, positionOf } from '../../../game/snapshot/index.js';
import { unitKindOfEntity } from '../world-units.js';

type Unit = ScriptDocument['units'][number];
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
  /** The entity each unit the world placed stands as. */
  readonly entities: ReadonlyMap<UnitId, Entity>;
  /** For each look ({@link lookOf}), the first unit of it the world placed. */
  readonly templates: ReadonlyMap<string, Placed>;
  /** One past the highest id of the world's entities. */
  readonly nextId: number;
}

/** A built world's snapshot with the documents' later unit edits drawn in. */
export interface DrawnUnits {
  readonly snapshot: WorldSnapshot;
  /** The units the snapshot draws by those edits rather than as the world placed them. */
  readonly edited: ReadonlySet<UnitId>;
}

const placeKey = (kind: Unit['kind'], hx: number, hy: number): string => `${kind}:${hx},${hy}`;

function listed<Item>(lists: Map<string, Item[]>, key: string): Item[] {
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
 * of it, since a wild unit's entity holds none.
 */
function lookOf(unit: Unit): string {
  const wild = unit.seat === 'wild';
  switch (unit.kind) {
    case 'building':
      return JSON.stringify([unit.kind, wild, houseKey(unit)]);
    case 'person':
      return JSON.stringify([
        unit.kind,
        wild,
        unit.tribe,
        unit.job,
        unit.behavior,
        unit.home,
        unit.work,
        unit.crews ?? null,
        unit.experience,
      ]);
    case 'animal':
      return JSON.stringify([unit.kind, wild, unit.species, unit.behavior]);
    case 'vehicle':
      return JSON.stringify([unit.kind, wild, unit.tribe, unit.vehicleType]);
    case 'signpost':
      return JSON.stringify([unit.kind, wild]);
  }
}

/**
 * The entity each of `units` stands as in `snapshot`, the world built from them. The world places a unit
 * on its node, and the units of one kind on one node as its entities of that kind in id order, as it
 * spawns them; a node where the counts differ, as where the world refused a unit, joins none of them.
 */
export function joinUnits(snapshot: WorldSnapshot, units: readonly Unit[]): UnitJoin {
  const standing = new Map<string, Entity[]>();
  let nextId = 0;
  for (const entity of snapshot.entities) {
    nextId = Math.max(nextId, entity.id + 1);
    const kind = unitKindOfEntity(entity);
    const position = positionOf(entity);
    if (kind === null || position === undefined) continue;
    const { hx, hy } = nodeOfPosition(position.x, position.y);
    listed(standing, placeKey(kind, hx, hy)).push(entity);
  }
  const onNodes = new Map<string, Unit[]>();
  for (const unit of units) listed(onNodes, placeKey(unit.kind, unit.hx, unit.hy)).push(unit);
  const entities = new Map<UnitId, Entity>();
  const templates = new Map<string, Placed>();
  for (const [key, here] of onNodes) {
    const there = standing.get(key);
    if (there?.length !== here.length) continue;
    for (const [at, unit] of here.entries()) {
      const entity = there[at];
      if (entity === undefined) continue;
      entities.set(unit.id, entity);
      const look = lookOf(unit);
      if (!templates.has(look)) templates.set(look, { unit, entity });
    }
  }
  return { snapshot, units: new Map(units.map((unit) => [unit.id, unit])), entities, templates, nextId };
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
  const position = positionOf(entity);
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
 * The snapshot of `join`'s world with `units`, the documents' units now, drawn in: a unit the documents moved
 * or gave another owner or condition stands where, as whose and as hurt as they say, one they took away is
 * gone, and one they added or gave another look stands as a unit of that look the world placed, under a new
 * id for an added one. A unit whose look the world holds no unit of keeps its entity's look, or is not drawn
 * when added; the rebuilt world draws it. The same snapshot when nothing the world placed changed.
 */
export function drawUnitEdits(join: UnitJoin, units: readonly Unit[]): DrawnUnits {
  /** Each entity the edits change, by id: its new form, or null for one taken away. */
  const replaced = new Map<number, Entity | null>();
  const added: Entity[] = [];
  const edited = new Set<UnitId>();
  const held = new Set<UnitId>();
  let nextId = join.nextId;
  for (const unit of units) {
    held.add(unit.id);
    const built = join.units.get(unit.id);
    if (built === unit) continue;
    const entity = join.entities.get(unit.id);
    const look = lookOf(unit);
    const template = join.templates.get(look);
    if (built !== undefined && entity !== undefined) {
      const sameLook = lookOf(built) === look;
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
