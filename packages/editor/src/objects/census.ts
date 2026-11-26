import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { type EditorTerrain, type MapScopeModel, NO_OBJECT } from '../model/index.js';
import type { LandscapeKind, ObjectCategory } from './landscape.js';
import { type LatticeNode, nodeIndex, onLattice } from './nodes.js';

type Unit = ScriptDocument['units'][number];

/** One kind of object the map holds: a landscape kind by name, an animal species by slug, or the shoal. */
export type CensusKind =
  | { readonly thing: 'landscape'; readonly name: string }
  | { readonly thing: 'herd'; readonly species: string }
  | { readonly thing: 'shoal' };

/** What the map holds (UI.md "Eraser, find, count line"): how many objects of each category, animals by
 *  head, and each kind with its count, the kinds of buildings and people aside. */
export interface ObjectCensus {
  readonly categories: ReadonlyMap<ObjectCategory, number>;
  readonly kinds: readonly { readonly kind: CensusKind; readonly count: number }[];
}

/** What „Znajdź na mapie” looks for: every object of a category, or of one kind. */
export type FindTarget =
  | { readonly by: 'category'; readonly category: ObjectCategory }
  | { readonly by: 'kind'; readonly kind: CensusKind };

/** The seats whose units the view holds: every seat but a closed one, and the wild owner. */
function shownUnits(script: ScriptDocument): (unit: Unit) => boolean {
  const closed = new Set(script.seats.flatMap((entry) => (entry.type === 'none' ? [entry.seat] : [])));
  return (unit) => unit.seat === 'wild' || !closed.has(unit.seat);
}

/** The category of a landscape object named `name`: a kind the content lacks counts under „Inne”. */
function categoryOf(kinds: ReadonlyMap<string, LandscapeKind>, name: string): ObjectCategory {
  return kinds.get(name)?.category ?? 'other';
}

/**
 * The census of `scope` as the view holds it: its landscape objects by kind and category, its shoals, its
 * animals by species, and its buildings, people, vehicles and signposts as one category; a closed seat's
 * units and what stands off the lattice are left out, as the view leaves them, and shoals sharing a node
 * count once. It costs a pass over the node lane of the objects.
 */
export function objectCensus(scope: MapScopeModel, kinds: ReadonlyMap<string, LandscapeKind>): ObjectCensus {
  const { terrain, script } = scope;
  const byType = new Uint32Array(terrain.names.objects.length);
  for (const type of terrain.lanes.objectType) if (type !== NO_OBJECT) byType[type] = (byType[type] ?? 0) + 1;
  const categories = new Map<ObjectCategory, number>();
  const add = (category: ObjectCategory, count: number): void => {
    if (count > 0) categories.set(category, (categories.get(category) ?? 0) + count);
  };
  const counted: { kind: CensusKind; count: number }[] = [];
  for (const [type, count] of byType.entries()) {
    const name = terrain.names.objects[type];
    if (count === 0 || name === undefined) continue;
    counted.push({ kind: { thing: 'landscape', name }, count });
    add(categoryOf(kinds, name), count);
  }
  const shoals = shoalNodes(terrain).length;
  if (shoals > 0) counted.push({ kind: { thing: 'shoal' }, count: shoals });
  add('fish', shoals);
  const species = new Map<string, number>();
  const shown = shownUnits(script);
  for (const unit of script.units) {
    if (!shown(unit) || !onLattice(terrain, unit.hx, unit.hy)) continue;
    if (unit.kind === 'animal') species.set(unit.species, (species.get(unit.species) ?? 0) + 1);
    else add('owned', 1);
  }
  for (const [slug, count] of species) {
    counted.push({ kind: { thing: 'herd', species: slug }, count });
    add('animals', count);
  }
  return { categories, kinds: counted };
}

/**
 * The nodes of every object `target` names on `scope`, each once, in reading order, row by row from the
 * north and west to east in a row; a closed seat's units and what stands off the lattice are left out. It
 * costs a pass over the node lane of the objects.
 */
export function findHits(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  target: FindTarget,
): LatticeNode[] {
  const { terrain, script } = scope;
  const hits: LatticeNode[] = [];
  const takes = (category: ObjectCategory, kind: CensusKind): boolean =>
    target.by === 'category' ? target.category === category : sameKind(target.kind, kind);
  landscapeHits(terrain, (name) => takes(categoryOf(kinds, name), { thing: 'landscape', name }), hits);
  if (takes('fish', { thing: 'shoal' })) hits.push(...shoalNodes(terrain));
  const shown = shownUnits(script);
  for (const unit of script.units) {
    if (!shown(unit) || !onLattice(terrain, unit.hx, unit.hy)) continue;
    const found =
      unit.kind === 'animal'
        ? takes('animals', { thing: 'herd', species: unit.species })
        : target.by === 'category' && target.category === 'owned';
    if (found) hits.push({ hx: unit.hx, hy: unit.hy });
  }
  // A node two things of the target stand on is one place to show.
  const nodes = new Map(hits.map((hit) => [nodeIndex(terrain, hit.hx, hit.hy), hit]));
  return [...nodes.values()].sort((a, b) => a.hy - b.hy || a.hx - b.hx);
}

/** The nodes of the terrain's shoals on its lattice, each once: the view holds no shoal off it, and two
 *  shoals on one node show as one. */
function shoalNodes(terrain: EditorTerrain): LatticeNode[] {
  const nodes = new Map<number, LatticeNode>();
  for (const { hx, hy } of terrain.fish)
    if (onLattice(terrain, hx, hy)) nodes.set(nodeIndex(terrain, hx, hy), { hx, hy });
  return [...nodes.values()];
}

/** Puts the node of each landscape object whose name `takes` into `hits`. */
function landscapeHits(terrain: EditorTerrain, takes: (name: string) => boolean, hits: LatticeNode[]): void {
  const taken = terrain.names.objects.map(takes);
  if (!taken.includes(true)) return;
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const { objectType } = terrain.lanes;
  for (let node = 0; node < objectType.length; node++) {
    const type = objectType[node] ?? NO_OBJECT;
    if (type !== NO_OBJECT && taken[type] === true)
      hits.push({ hx: node % width, hy: Math.floor(node / width) });
  }
}

/** Whether two census kinds are one. */
function sameKind(a: CensusKind, b: CensusKind): boolean {
  if (a.thing === 'landscape') return b.thing === 'landscape' && a.name === b.name;
  if (a.thing === 'herd') return b.thing === 'herd' && a.species === b.species;
  return b.thing === 'shoal';
}
