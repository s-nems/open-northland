import { hexDistanceBetween, type MapNode, type Seat } from '@open-northland/data';
import { type OwnedScope, type OwnedUnit, ownedRefusal, unitsNear } from '@open-northland/editor/objects';
import type { BuildingGround } from '@open-northland/editor/players';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import type { ContentPort, PlacementGround, PlacementPort } from '../ports/index.js';
import { blockAt, type NamedBlock } from './blocks.js';
import type { ScopeLattice } from './lattice.js';

/** Which side of the shore a point or an area lies on. */
export type Side = 'land' | 'water';

/** What must fit on a node: a person, a building of a house record, a vehicle, any node of a side, or an
 *  area whose every node is on its side round a centre that fits a person or a ship. */
export type Fitting =
  | { readonly kind: 'person' }
  | { readonly kind: 'building'; readonly house: string; readonly level: number; readonly seat: Seat }
  | { readonly kind: 'vehicle'; readonly vehicle: string; readonly seat: Seat }
  | { readonly kind: 'point'; readonly on: Side | null }
  | { readonly kind: 'area'; readonly range: number; readonly on: Side };

/** Why a node does not fit; a search counts a node under the first it finds, the cheap checks first and
 *  the walk last. */
export const MISSES = [
  'avoided',
  'otherContinent',
  'smallBody',
  'spacing',
  'sparse',
  'edge',
  'water',
  'notWater',
  'tooSteep',
  'noBuild',
  'blocked',
  'notReachable',
] as const;
export type Miss = (typeof MISSES)[number];

export const MISS_WORDS: Readonly<Record<Miss, string>> = {
  avoided: 'avoided',
  otherContinent: 'other continent',
  smallBody: 'smaller body',
  edge: 'off the map',
  water: 'water',
  notWater: 'not water',
  tooSteep: 'too steep',
  noBuild: 'ground that takes no building',
  blocked: 'blocked',
  notReachable: 'not reachable',
  spacing: 'spacing',
  sparse: 'too few of the objects round it',
};

/** What a fit reads: the scope's placement ground and terrain, the editor's own placement scope, and
 *  what each landscape object is, which names what blocks a node. */
export interface FitContext {
  readonly ground: PlacementGround;
  readonly lattice: ScopeLattice;
  readonly owned: OwnedScope;
  readonly objectKind?: ContentPort['objectKind'];
}

/** A probe never stands in for a stored unit, so its id leaves none out. */
const PROBE_ID: UnitId = 'u0';
/** The seat a probe of no seat's unit stands for; placement never reads it. */
export const ANY_SEAT: Seat = 0;

/** What a person's fit reads, which needs no terrain read. */
export type PersonFit = Pick<FitContext, 'ground' | 'owned'>;

/** The fit of a person over `ground` among `units`. */
export function personFit(
  ground: PlacementGround,
  units: ScriptDocument['units'],
  placement: Pick<PlacementPort, 'sails'>,
): PersonFit {
  return {
    ground,
    owned: { ground: ground.start, start: null, sails: placement.sails, near: unitsNear(units) },
  };
}

export function fitContext(
  ground: PlacementGround,
  lattice: ScopeLattice,
  units: ScriptDocument['units'],
  placement: Pick<PlacementPort, 'sails'>,
  objectKind?: ContentPort['objectKind'],
): FitContext {
  return {
    ...personFit(ground, units, placement),
    lattice,
    ...(objectKind === undefined ? {} : { objectKind }),
  };
}

/** Whether the editor would stand `probe` exactly on its node. */
const placed = (context: PersonFit, probe: OwnedUnit): boolean =>
  ownedRefusal(probe, null, context.owned) === null;

export const personProbe = ({ hx, hy }: MapNode): OwnedUnit => ({
  id: PROBE_ID,
  kind: 'person',
  hx,
  hy,
  seat: ANY_SEAT,
  tribe: '',
  job: '',
});

/** Why a person or a cart may not stand on `at` by its ground, or null where the editor's placement
 *  asks the units near it; the editor shuts a node its ground says nothing stands on before that. */
function landMiss({ start, bare }: PlacementGround, at: MapNode): Miss | null {
  if (start.water(at.hx, at.hy)) return 'water';
  if (!bare.walks(at.hx, at.hy)) return 'tooSteep';
  return start.stands(at.hx, at.hy) ? null : 'blocked';
}

/** Why a person may not stand on `at`, or null where the editor would place one there. */
export function personMiss(context: PersonFit, at: MapNode): Miss | null {
  const miss = landMiss(context.ground, at);
  if (miss !== null) return miss;
  return placed(context, personProbe(at)) ? null : 'blocked';
}

export const vehicleProbe = (
  fitting: Extract<Fitting, { readonly kind: 'vehicle' }>,
  { hx, hy }: MapNode,
): OwnedUnit => ({
  id: PROBE_ID,
  kind: 'vehicle',
  hx,
  hy,
  seat: fitting.seat,
  tribe: '',
  vehicleType: fitting.vehicle,
});

/** Why a vehicle may not stand on `at`, or null where the editor would place it there: a ship on water,
 *  a cart on land. */
function vehicleMiss(
  context: FitContext,
  fitting: Extract<Fitting, { readonly kind: 'vehicle' }>,
  at: MapNode,
) {
  const probe = vehicleProbe(fitting, at);
  const { start } = context.ground;
  const miss = context.owned.sails(fitting.vehicle)
    ? start.water(at.hx, at.hy)
      ? null
      : 'notWater'
    : landMiss(context.ground, at);
  if (miss !== null) return miss;
  return placed(context, probe) ? null : 'blocked';
}

/** A building at `at` and what it takes, or why it may not stand there. */
export type BuildingFit =
  | { readonly fits: true; readonly footprint: BuildingGround | null }
  | { readonly fits: false; readonly miss: Miss; readonly block?: NamedBlock };

/** How a search asks buildings to fit: whether their walls take their anchor, as every node's do where
 *  any does, and whether a node is taken by a spot found before. */
export interface BuildingSearch {
  readonly anchorTaken: boolean;
  overlaps(nodes: readonly MapNode[]): boolean;
}

/** The search of `fitting` from `near`: a building's walls take its anchor wherever it stands, since
 *  its footprint is the same cells round any anchor. */
export function buildingSearch(
  context: FitContext,
  fitting: Extract<Fitting, { readonly kind: 'building' }>,
  near: MapNode,
  overlaps: (nodes: readonly MapNode[]) => boolean,
): BuildingSearch {
  const walls = context.ground.start.footprint(fitting.house, fitting.level, near)?.walls ?? [];
  return { anchorTaken: walls.some(({ hx, hy }) => hx === near.hx && hy === near.hy), overlaps };
}

const ALONE: BuildingSearch = { anchorTaken: false, overlaps: () => false };

/**
 * Whether a building of `fitting` may stand on `at`, and why not: its anchor's own ground where its walls
 * take it, then its ground taking a spot already found, the cheap reasons over the whole footprint, so a
 * refusal says which, the ground the editor shuts its walls or margin on, and last the editor's
 * placement among the units near it.
 */
export function buildingFit(
  context: FitContext,
  fitting: Extract<Fitting, { readonly kind: 'building' }>,
  at: MapNode,
  search: BuildingSearch = ALONE,
): BuildingFit {
  const { start, bare } = context.ground;
  const { lattice } = context;
  const blocked = (node: MapNode, by?: OwnedUnit | ScriptDocument['units'][number]): BuildingFit => ({
    fits: false,
    miss: 'blocked',
    block: blockAt(context, node, by),
  });
  if (search.anchorTaken) {
    if (start.water(at.hx, at.hy)) return { fits: false, miss: 'water' };
    if (!bare.builds(at.hx, at.hy)) return { fits: false, miss: 'noBuild' };
    if (!start.walls(at.hx, at.hy)) return blocked(at);
  }
  const footprint = start.footprint(fitting.house, fitting.level, at);
  const nodes = footprint === null ? [at] : [...footprint.kept, ...footprint.walls];
  if (search.overlaps(nodes)) return { fits: false, miss: 'spacing' };
  if (nodes.some(({ hx, hy }) => !lattice.onMap(hx, hy))) return { fits: false, miss: 'edge' };
  if (nodes.some(({ hx, hy }) => start.water(hx, hy))) return { fits: false, miss: 'water' };
  if (footprint !== null && nodes.some(({ hx, hy }) => !bare.builds(hx, hy)))
    return { fits: false, miss: 'noBuild' };
  const shut =
    footprint === null
      ? undefined
      : (footprint.kept.find(({ hx, hy }) => !start.keeps(hx, hy)) ??
        footprint.walls.find(({ hx, hy }) => !start.walls(hx, hy)));
  if (shut !== undefined) return blocked(shut);
  const probe: OwnedUnit = {
    id: PROBE_ID,
    kind: 'building',
    hx: at.hx,
    hy: at.hy,
    seat: fitting.seat,
    house: fitting.house,
    level: fitting.level,
  };
  const refusal = ownedRefusal(probe, null, context.owned);
  if (refusal === null) return { fits: true, footprint };
  return refusal.by === undefined
    ? { fits: false, miss: 'blocked', block: { block: 'rule', name: null, unit: null } }
    : blocked(at, refusal.by);
}

/** Whether `test` holds for every node within `range` hexes of `centre`, stopping at the first that
 *  fails; a node off the lattice is passed to `test` too. */
function everyInRange(centre: MapNode, range: number, test: (hx: number, hy: number) => boolean): boolean {
  for (let hy = centre.hy - range; hy <= centre.hy + range; hy++) {
    for (let hx = centre.hx - range; hx <= centre.hx + range; hx++) {
      if (hexDistanceBetween(centre.hx, centre.hy, hx, hy) <= range && !test(hx, hy)) return false;
    }
  }
  return true;
}

/** Why an area of `fitting.range` round `at` may not lie there: an edge, the wrong side, or a centre a
 *  person may not stand on. The centre is read first, then the rest stops at the first wrong node. */
function areaMiss(context: FitContext, fitting: Extract<Fitting, { readonly kind: 'area' }>, at: MapNode) {
  const { lattice } = context;
  const { start } = context.ground;
  const { range } = fitting;
  const inBox = lattice.onMap(at.hx - range, at.hy - range) && lattice.onMap(at.hx + range, at.hy + range);
  if (!inBox && !everyInRange(at, range, (hx, hy) => lattice.onMap(hx, hy))) return 'edge';
  const wet = fitting.on === 'water';
  const wrong = wet ? 'notWater' : 'water';
  if (start.water(at.hx, at.hy) !== wet) return wrong;
  if (!everyInRange(at, range, (hx, hy) => start.water(hx, hy) === wet)) return wrong;
  return wet ? null : personMiss(context, at);
}

/** What blocks a person or a vehicle of `fitting` on `at`, where {@link nodeMiss} says it is blocked:
 *  what takes the node, else the unit the editor's placement names, else its rule. */
export function nodeBlock(
  context: FitContext,
  fitting: Extract<Fitting, { readonly kind: 'person' | 'vehicle' | 'area' }>,
  at: MapNode,
): NamedBlock {
  const { start } = context.ground;
  const sails = fitting.kind === 'vehicle' && context.owned.sails(fitting.vehicle);
  if (!sails && !start.stands(at.hx, at.hy)) return blockAt(context, at);
  const probe = fitting.kind === 'vehicle' ? vehicleProbe(fitting, at) : personProbe(at);
  const by = ownedRefusal(probe, null, context.owned)?.by;
  return by === undefined ? { block: 'rule', name: null, unit: null } : blockAt(context, at, by);
}

/** Why `fitting` may not stand on `at`, or null where it may; a building's fit is {@link buildingFit}. */
export function nodeMiss(
  context: FitContext,
  fitting: Exclude<Fitting, { readonly kind: 'building' }>,
  at: MapNode,
): Miss | null {
  const { start } = context.ground;
  switch (fitting.kind) {
    case 'person':
      return personMiss(context, at);
    case 'vehicle':
      return vehicleMiss(context, fitting, at);
    case 'point':
      if (fitting.on === 'land' && start.water(at.hx, at.hy)) return 'water';
      if (fitting.on === 'water' && !start.water(at.hx, at.hy)) return 'notWater';
      return null;
    case 'area':
      return areaMiss(context, fitting, at);
  }
}
