import { type FootprintCell, footprintCellDx, HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import { type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type ErasedObjects,
  isOwnedUnit,
  type LandscapeKind,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  shownUnits,
  unitCategory,
} from '@open-northland/editor/objects';
import { entityById, GROUND_FACT, nodeOfPosition } from '@open-northland/sim';
import { positionOf } from '../../../../game/snapshot/index.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../i18n/index.js';
import { hexAt } from '../../layers/hexes.js';
import type { HexNames } from '../../view/hex-names.js';
import type { StartWorld } from '../players/start-ground.js';

type Unit = ScriptDocument['units'][number];

/** A thing of the documents that takes a node: a unit by id, or the landscape object standing on a node
 *  of the lanes, by its index. */
export type MapThing =
  | { readonly kind: 'unit'; readonly id: UnitId }
  | { readonly kind: 'object'; readonly node: number };

/** What of the documents takes node `(hx, hy)` in the world the view shows, as „Zastępuj” takes it off;
 *  null for nothing, or for a take the documents name nothing of. */
export type ThingOn = (hx: number, hy: number) => MapThing | null;

/** What a placement takes off in the same step: nothing. */
export const NOTHING_CLEARED: ErasedObjects = { nodes: new Set(), shoals: new Set(), units: new Set() };

export interface WorldThingsDeps {
  readonly scope: MapScopeModel;
  /** The world the view shows, and what names its things. */
  readonly world: () => StartWorld & { readonly hexNames: Pick<HexNames, 'graphic'> };
  /** The unit of the documents entity `id` of that world stands as; null for an entity no unit places. */
  readonly unitOfEntity: (id: number) => UnitId | null;
  /** The name of the landscape graphic of content index `index`; null for none. */
  readonly graphicName: (index: number) => string | null;
  /** The cells a placement of that graphic at `level` blocks or keeps clear, as steps from its node. */
  readonly graphicCells: (index: number, level: number) => readonly FootprintCell[];
  /** How far, in nodes, any landscape graphic's walk or build cells reach from its own node. */
  readonly reach: number;
}

/**
 * Names what takes a node in the world the view shows as a thing of the documents: a unit's entity as that
 * unit, a chest, a pile, a field or a palisade post the world holds as an entity as the landscape object on
 * its own node, and a landscape placement or a resource node, which the world names by its graphic alone,
 * as the nearest object of that graphic within the graphics' reach whose cells at its level take the node.
 */
export function worldThings(deps: WorldThingsDeps): ThingOn {
  const objectOn = (hx: number, hy: number): MapThing | null => {
    const { terrain } = deps.scope;
    const width = terrain.width * HALF_CELLS_PER_CELL;
    if (hx < 0 || hy < 0 || hx >= width || hy >= terrain.height * HALF_CELLS_PER_CELL) return null;
    const node = hy * width + hx;
    return terrain.lanes.objectType[node] === NO_OBJECT ? null : { kind: 'object', node };
  };
  /** The object of graphic `graphic` nearest node `(hx, hy)` whose cells take that node; null for none. */
  const nearestOf = (graphic: number, hx: number, hy: number): MapThing | null => {
    const name = deps.graphicName(graphic);
    if (name === null) return null;
    const { terrain } = deps.scope;
    const takes = (x: number, y: number, node: number): boolean =>
      deps
        .graphicCells(graphic, terrain.lanes.objectLevel[node] ?? 0)
        .some((cell) => x + footprintCellDx(y, cell) === hx && y + cell.dy === hy);
    for (let ring = 0; ring <= deps.reach; ring++) {
      for (let y = hy - ring; y <= hy + ring; y++) {
        const edge = y === hy - ring || y === hy + ring;
        for (let x = hx - ring; x <= hx + ring; x += edge || ring === 0 ? 1 : 2 * ring) {
          const thing = objectOn(x, y);
          if (thing?.kind !== 'object') continue;
          const named = terrain.names.objects[terrain.lanes.objectType[thing.node] ?? NO_OBJECT] === name;
          if (named && takes(x, y, thing.node)) return thing;
        }
      }
    }
    return null;
  };
  return (hx, hy) => {
    const { hexes, snapshot, hexNames } = deps.world();
    const taker = hexAt(hexes, hx, hy)?.taker;
    if (taker === null || taker === undefined) return null;
    if (taker.kind === 'entity') {
      const unit = deps.unitOfEntity(taker.id);
      if (unit !== null) return { kind: 'unit', id: unit };
      const entity = entityById(snapshot, taker.id);
      const position = entity === undefined ? undefined : positionOf(entity);
      if (position !== undefined) {
        const node = nodeOfPosition(position.x, position.y);
        return objectOn(node.hx, node.hy);
      }
    }
    const graphic = hexNames.graphic(taker);
    return graphic === null ? null : nearestOf(graphic, hx, hy);
  };
}

/** Whether the ground of node `(hx, hy)` of `world` lets a settler stand once what takes it is gone. */
export function groundWalks(world: StartWorld, hx: number, hy: number): boolean {
  const { hexes } = world;
  if (hx < 0 || hy < 0 || hx >= hexes.width || hy >= hexes.height) return false;
  return ((hexes.ground[hy * hexes.width + hx] ?? 0) & GROUND_FACT.walk) !== 0;
}

/** `cleared` with `thing` added; the same object where it holds it already. */
export function withThing(cleared: ErasedObjects, thing: MapThing): ErasedObjects {
  if (thing.kind === 'unit')
    return cleared.units.has(thing.id)
      ? cleared
      : { ...cleared, units: new Set([...cleared.units, thing.id]) };
  return cleared.nodes.has(thing.node)
    ? cleared
    : { ...cleared, nodes: new Set([...cleared.nodes, thing.node]) };
}

/** Whether `cleared` takes `thing` off. */
export const clears = (cleared: ErasedObjects, thing: MapThing): boolean =>
  thing.kind === 'unit' ? cleared.units.has(thing.id) : cleared.nodes.has(thing.node);

/** The units the view shows on a node, which „Zastępuj” takes off under a landscape object; and whether a
 *  unit it does not show, a closed player's, stands there too. */
export interface UnitsOnNode {
  readonly shown: readonly UnitId[];
  readonly hidden: boolean;
}

/** A node no unit stands on. */
export const NO_UNITS: UnitsOnNode = { shown: [], hidden: false };

/** The units of `scope` on node `(hx, hy)`. Its cost is a pass over the units. */
export function unitsOnNode(scope: MapScopeModel, hx: number, hy: number): UnitsOnNode {
  const shown = shownUnits(scope.script);
  const here = scope.script.units.filter((unit) => unit.hx === hx && unit.hy === hy);
  return {
    shown: here.flatMap((unit) => (shown(unit) ? [unit.id] : [])),
    hidden: here.some((unit) => !shown(unit)),
  };
}

/** What a placement stands in place of: the landscape objects by their graphic's name, the shoals and the
 *  units. */
export interface Replaced {
  readonly objects: readonly string[];
  readonly shoals: number;
  readonly units: readonly Unit[];
}

/** How the words of a replacement name a thing. */
export interface ReplacedNames {
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** The label of a landscape graphic by its name. */
  readonly object: (name: string) => string;
  readonly unit: (unit: Unit) => string;
}

/** The things of `cleared` as `scope` holds them, with `over`, what the placement takes off its own node. */
export function replacedOf(
  scope: MapScopeModel,
  cleared: ErasedObjects,
  over: Partial<Replaced> = {},
): Replaced {
  const { terrain, script } = scope;
  const objects = [...cleared.nodes].flatMap((node) => {
    const name = terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
    return name === undefined ? [] : [name];
  });
  return {
    objects: [...(over.objects ?? []), ...objects],
    shoals: (over.shoals ?? 0) + cleared.shoals.size,
    units: [
      ...(over.units ?? []),
      ...(cleared.units.size === 0 ? [] : script.units.filter((unit) => cleared.units.has(unit.id))),
    ],
  };
}

/**
 * What a placement replaces, in words: one thing by its name, several by how many of each category in
 * the catalogue's order („3 rośliny, 1 złoże”); and whether it warns, as it does where a building, a
 * person, a vehicle or a signpost goes. Null for nothing.
 */
export function replacedWords(
  words: EditorMessages['objects'],
  tag: string,
  replaced: Replaced,
  names: ReplacedNames,
): { readonly text: string; readonly warns: boolean } | null {
  const { objects, shoals, units } = replaced;
  const warns = units.some(isOwnedUnit);
  const total = objects.length + shoals + units.length;
  if (total === 0) return null;
  if (total === 1) {
    const [object] = objects;
    const [unit] = units;
    const text =
      object !== undefined ? names.object(object) : unit !== undefined ? names.unit(unit) : words.shoal;
    return { text, warns };
  }
  const counts = new Map<ObjectCategory, number>();
  const count = (category: ObjectCategory): void => {
    counts.set(category, (counts.get(category) ?? 0) + 1);
  };
  for (const name of objects) count(names.kinds.get(name)?.category ?? 'other');
  for (const unit of units) count(unitCategory(unit.kind));
  if (shoals > 0) counts.set('fish', (counts.get('fish') ?? 0) + shoals);
  const list = OBJECT_CATEGORIES.flatMap((category) => {
    const many = counts.get(category);
    return many === undefined
      ? []
      : [formatMessage(pluralForm(many, words.count[category], tag), { count: many })];
  });
  return { text: list.join(words.count.separator), warns };
}
