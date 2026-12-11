import { HALF_CELLS_PER_CELL, type MapNode, type NodeBox, type Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { type EditorTerrain, type MapScopeModel, NO_OBJECT } from '../model/index.js';
import type { LandscapeKind } from './landscape.js';
import { nodeIndex, onLattice } from './nodes.js';
import type { OwnedUnit } from './owned.js';
import { RESIDUAL_SECTION } from './sections.js';
import { filterTakes, type ObjectFilter, type ObjectSection, unitSection } from './tree.js';

type Unit = ScriptDocument['units'][number];

/** One kind of object the map holds: a landscape kind by name, an animal species by slug, the shoal, or a
 *  kind of the units a seat owns by the key {@link OwnedKindOf} gives it. */
export type CensusKind =
  | { readonly thing: 'landscape'; readonly name: string }
  | { readonly thing: 'herd'; readonly species: string }
  | { readonly thing: 'shoal' }
  | { readonly thing: 'owned'; readonly kind: string };

/** The key a building, person, vehicle or signpost is counted and found under, one per kind the game
 *  names: a building by its type, a person by trade, a vehicle by type. */
export type OwnedKindOf = (unit: OwnedUnit) => string;

/** What the map holds: how many objects of each section, animals by head, and each kind with its count. */
interface ObjectCensus {
  readonly sections: ReadonlyMap<ObjectSection, number>;
  readonly kinds: readonly { readonly kind: CensusKind; readonly count: number }[];
}

/** What „Znajdź na mapie” looks for: every object a department or a section takes, or of one kind. */
export type FindTarget =
  | { readonly by: 'filter'; readonly filter: Exclude<ObjectFilter, 'all'> }
  | { readonly by: 'kind'; readonly kind: CensusKind };

/** The seats whose units the view holds: every seat but a closed one, and the wild owner. */
export function shownUnits(script: ScriptDocument): (unit: Unit) => boolean {
  const closed = closedSeats(script);
  return (unit) => unit.seat === 'wild' || !closed.has(unit.seat);
}

const closedSeats = (script: ScriptDocument): ReadonlySet<Seat> =>
  new Set(script.seats.flatMap((entry) => (entry.control === 'none' ? [entry.seat] : [])));

/** How many units each closed seat owns, which the view does not hold, in seat
 *  order; a closed seat that owns none is left out. */
export function hiddenUnits(script: ScriptDocument): ReadonlyMap<Seat, number> {
  const closed = closedSeats(script);
  const hidden = new Map<Seat, number>();
  if (closed.size === 0) return hidden;
  for (const { seat } of script.units)
    if (seat !== 'wild' && closed.has(seat)) hidden.set(seat, (hidden.get(seat) ?? 0) + 1);
  return new Map([...hidden].sort(([a], [b]) => a - b));
}

/** The section of a landscape object named `name`: a kind the content lacks counts with what no rule
 *  files. */
export function landscapeSectionOf(kinds: ReadonlyMap<string, LandscapeKind>, name: string): ObjectSection {
  return kinds.get(name)?.section ?? RESIDUAL_SECTION;
}

/** Node rows a band of the census counts together, so an edit counts again only the bands its box meets.
 *  An editor design value: a band of a 1000 x 1000 map is 64,000 nodes, well under a millisecond. */
const BAND_ROWS = 32;

/** The census of one scope kept up to date by the boxes its edits touched. */
interface ObjectCounts {
  /** The landscape objects of the nodes of `box` changed. */
  changed(box: NodeBox): void;
  /** The census as the scope stands. It counts again the node rows of the bands changed since the last
   *  read, the shoals, and the units when the script is another document than at the last read. */
  census(): ObjectCensus;
}

/**
 * The census of `scope` as the view holds it: its landscape objects by kind and section, its shoals, its
 * animals by species, and its buildings, people, monsters, vehicles and signposts each in its section; a
 * closed seat's units and what stands off the lattice are left out, as the view leaves them, and shoals
 * sharing a node count once. The landscape objects are counted per band of node rows: the first read
 * passes over the node lane once, a later one over the bands the changed boxes met.
 */
export function createObjectCounts(
  scope: MapScopeModel,
  kinds: ReadonlyMap<string, LandscapeKind>,
  ownedKind: OwnedKindOf,
): ObjectCounts {
  // Read live: a resize puts another terrain in the scope, which `census` counts anew.
  let terrain = scope.terrain;
  let lane = terrain.lanes.objectType;
  let nodeWidth = 0;
  /** Each band's types and their counts, as pairs, and the sum of every band by type. */
  let bands: Uint32Array[] = [];
  let dirty: boolean[] = [];
  let totals: number[] = [];
  let units: { readonly script: ScriptDocument; readonly counted: UnitCounts } | null = null;
  const reset = (): void => {
    terrain = scope.terrain;
    lane = terrain.lanes.objectType;
    nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
    const rows = terrain.height * HALF_CELLS_PER_CELL;
    const count = Math.ceil(rows / BAND_ROWS);
    bands = Array.from({ length: count }, () => new Uint32Array(0));
    dirty = new Array<boolean>(count).fill(true);
    totals = [];
    units = null;
  };
  reset();
  /** The count of each type in the band being counted; zero again after each band. */
  let scratch = new Uint32Array(0);
  /** Counts band `band` again into its pairs and the totals. */
  const recount = (band: number): void => {
    const old = bands[band] ?? new Uint32Array(0);
    for (let at = 0; at < old.length; at += 2)
      totals[old[at] ?? 0] = (totals[old[at] ?? 0] ?? 0) - (old[at + 1] ?? 0);
    if (scratch.length < terrain.names.objects.length)
      scratch = new Uint32Array(terrain.names.objects.length);
    const types: number[] = [];
    const end = Math.min(lane.length, (band + 1) * BAND_ROWS * nodeWidth);
    for (let node = band * BAND_ROWS * nodeWidth; node < end; node++) {
      const type = lane[node] ?? NO_OBJECT;
      if (type === NO_OBJECT) continue;
      const count = scratch[type] ?? 0;
      if (count === 0) types.push(type);
      scratch[type] = count + 1;
    }
    const pairs = new Uint32Array(types.length * 2);
    for (const [at, type] of types.entries()) {
      const count = scratch[type] ?? 0;
      pairs[2 * at] = type;
      pairs[2 * at + 1] = count;
      totals[type] = (totals[type] ?? 0) + count;
      scratch[type] = 0;
    }
    bands[band] = pairs;
    dirty[band] = false;
  };
  return {
    changed(box) {
      if (terrain !== scope.terrain || lane !== terrain.lanes.objectType) return;
      const first = Math.max(0, Math.floor(box.minHy / BAND_ROWS));
      const last = Math.min(dirty.length - 1, Math.floor(box.maxHy / BAND_ROWS));
      for (let band = first; band <= last; band++) dirty[band] = true;
    },
    census() {
      // A resize puts another terrain in place, and its undo the old one: everything is counted again.
      if (terrain !== scope.terrain || lane !== terrain.lanes.objectType) reset();
      for (let band = 0; band < dirty.length; band++) if (dirty[band] === true) recount(band);
      const { script } = scope;
      if (units?.script !== script) units = { script, counted: unitCounts(scope, ownedKind) };
      return censusOf(terrain, kinds, totals, units.counted);
    },
  };
}

/** The animals by species and the other units by their kind's key with its section, of the units the
 *  view holds. */
interface UnitCounts {
  readonly species: ReadonlyMap<string, number>;
  readonly owned: ReadonlyMap<string, { readonly section: ObjectSection; readonly count: number }>;
}

function unitCounts({ terrain, script }: MapScopeModel, ownedKind: OwnedKindOf): UnitCounts {
  const species = new Map<string, number>();
  const owned = new Map<string, { readonly section: ObjectSection; readonly count: number }>();
  const shown = shownUnits(script);
  for (const unit of script.units) {
    if (!shown(unit) || !onLattice(terrain, unit.hx, unit.hy)) continue;
    if (unit.kind === 'animal') species.set(unit.species, (species.get(unit.species) ?? 0) + 1);
    else {
      const kind = ownedKind(unit);
      owned.set(kind, { section: unitSection(unit.kind), count: (owned.get(kind)?.count ?? 0) + 1 });
    }
  }
  return { species, owned };
}

/** The census from the landscape objects' counts by type, the terrain's shoals and the units' counts. */
function censusOf(
  terrain: EditorTerrain,
  kinds: ReadonlyMap<string, LandscapeKind>,
  byType: readonly (number | undefined)[],
  units: UnitCounts,
): ObjectCensus {
  const sections = new Map<ObjectSection, number>();
  const add = (section: ObjectSection, count: number): void => {
    if (count > 0) sections.set(section, (sections.get(section) ?? 0) + count);
  };
  const counted: { kind: CensusKind; count: number }[] = [];
  for (const [type, name] of terrain.names.objects.entries()) {
    const count = byType[type] ?? 0;
    if (count === 0) continue;
    counted.push({ kind: { thing: 'landscape', name }, count });
    add(landscapeSectionOf(kinds, name), count);
  }
  const shoals = shoalNodes(terrain).length;
  if (shoals > 0) counted.push({ kind: { thing: 'shoal' }, count: shoals });
  add('fish', shoals);
  for (const [slug, count] of units.species) {
    counted.push({ kind: { thing: 'herd', species: slug }, count });
    add('animals', count);
  }
  for (const [kind, { section, count }] of units.owned) {
    counted.push({ kind: { thing: 'owned', kind }, count });
    add(section, count);
  }
  return { sections, kinds: counted };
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
  ownedKind: OwnedKindOf,
): MapNode[] {
  const { terrain, script } = scope;
  const takes = (section: ObjectSection, kind: CensusKind): boolean =>
    target.by === 'filter' ? filterTakes(target.filter, section) : sameKind(target.kind, kind);
  // The lane runs in reading order and holds one object a node, so its hits need no sorting.
  const landscape: MapNode[] = [];
  landscapeHits(
    terrain,
    (name) => takes(landscapeSectionOf(kinds, name), { thing: 'landscape', name }),
    landscape,
  );
  const hits: MapNode[] = [];
  if (takes('fish', { thing: 'shoal' })) hits.push(...shoalNodes(terrain));
  const shown = shownUnits(script);
  for (const unit of script.units) {
    if (!shown(unit) || !onLattice(terrain, unit.hx, unit.hy)) continue;
    const found =
      unit.kind === 'animal'
        ? takes('animals', { thing: 'herd', species: unit.species })
        : takes(unitSection(unit.kind), { thing: 'owned', kind: ownedKind(unit) });
    if (found) hits.push({ hx: unit.hx, hy: unit.hy });
  }
  if (hits.length === 0) return landscape;
  // A node two things of the target stand on is one place to show.
  const nodes = new Map(hits.map((hit) => [nodeIndex(terrain, hit.hx, hit.hy), hit]));
  for (const hit of landscape) nodes.set(nodeIndex(terrain, hit.hx, hit.hy), hit);
  return [...nodes.values()].sort((a, b) => a.hy - b.hy || a.hx - b.hx);
}

/** The nodes of the terrain's shoals on its lattice, each once: the view holds no shoal off it, and two
 *  shoals on one node show as one. */
function shoalNodes(terrain: EditorTerrain): MapNode[] {
  const nodes = new Map<number, MapNode>();
  for (const { hx, hy } of terrain.fish)
    if (onLattice(terrain, hx, hy)) nodes.set(nodeIndex(terrain, hx, hy), { hx, hy });
  return [...nodes.values()];
}

/** Puts the node of each landscape object whose name `takes` into `hits`. */
function landscapeHits(terrain: EditorTerrain, takes: (name: string) => boolean, hits: MapNode[]): void {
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
  if (a.thing === 'owned') return b.thing === 'owned' && a.kind === b.kind;
  return b.thing === 'shoal';
}
