import {
  type FootprintCell,
  footprintCellDx,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';

/** A node of the half-cell lattice. */
export interface StartNode {
  readonly hx: number;
  readonly hy: number;
}

/** The nodes a building takes with its anchor on a node: the ground it keeps clear, its walls included,
 *  and the walls it stands on; its door, which no settler may stand on; the nodes of which one must be
 *  grass, for a building that needs grass under its walls; and for a building without a footprint its
 *  anchor, which a script may have closed to building. They may lie off the map. */
export interface BuildingGround {
  readonly kept: readonly StartNode[];
  readonly walls: readonly StartNode[];
  readonly door?: StartNode;
  readonly grass: readonly StartNode[];
  readonly anchor?: StartNode;
}

/**
 * What the map lets a start's units stand on, as the world the view draws answers it, the units of the
 * seat whose start an edit changes left out: what stays of them is put back by the placement itself.
 */
export interface StartGround {
  /** The nodes across and down. */
  readonly width: number;
  readonly height: number;
  /** The ground building `house` at `level` takes with its anchor at `at`; null for a building the
   *  content gives no footprint, which stands anywhere on the map. */
  footprint(house: string, level: number, at: StartNode): BuildingGround | null;
  /** Whether a building may keep node `(hx, hy)` clear: ground that takes one, which nothing else keeps
   *  clear or stands on. */
  keeps(hx: number, hy: number): boolean;
  /** Whether a building's walls may stand on the node. */
  walls(hx: number, hy: number): boolean;
  /** Whether a person, an animal, a cart or a signpost may stand on the node. */
  stands(hx: number, hy: number): boolean;
  /** Whether a settler may walk over the node, whoever stands on it. */
  walks(hx: number, hy: number): boolean;
  /** Whether the node is open water, where a ship sails. */
  water(hx: number, hy: number): boolean;
  /** Whether the node's ground is grass, which a well or a hive needs. */
  plants(hx: number, hy: number): boolean;
  /** Whether a script closed the node to building. */
  closed(hx: number, hy: number): boolean;
}

/** What placing a unit asks of the ground: a building's house and level, whether a vehicle sails. */
export type PlacedShape =
  | { readonly kind: 'building'; readonly house: string; readonly level: number }
  | { readonly kind: 'vehicle'; readonly sails: boolean }
  | { readonly kind: 'person' | 'animal' | 'signpost' };

/** A unit to stand as near `at` as the ground lets it. */
export interface PlaceRequest {
  readonly shape: PlacedShape;
  readonly at: StartNode;
}

/** How many rings round its own node a unit looks for a node to stand on before the edit is refused. An
 *  editor design value: the ring the rich kit keeps buildable. */
const FREE_NODE_RINGS = 16;

/** The taker of a node an edit placed a unit on, beside the indexes of the units that stand. */
const PLACED = -1;

/** What the nodes an edit sees hold: the ground buildings keep clear, which no other building's may
 *  share, and the nodes buildings' walls and other units stand on, each by its taker, the index of a
 *  unit that stands or {@link PLACED}; which of those are walls and which nodes are doors; the standing
 *  settlers by node; and the units that stand which the edit may push aside. */
interface Taken {
  readonly kept: Map<number, number>;
  readonly stood: Map<number, number>;
  readonly walls: Set<number>;
  readonly doors: Set<number>;
  readonly settlers: Map<number, number>;
  readonly pushable: ReadonlySet<number>;
}

/** What a unit takes where it fits, a building its walls and door, and the standing units it pushes
 *  aside. */
interface Held {
  readonly kept: readonly number[];
  readonly stood: readonly number[];
  readonly walls?: boolean;
  readonly door?: number;
  readonly pushed?: readonly number[];
}

/** A unit the edit leaves where it stands, unless a building it places stands its walls on it: then
 *  a `pushable` one moves to the nearest free node, and any other refuses the building. */
export interface StandingUnit extends PlaceRequest {
  readonly pushable: boolean;
}

const inMap = (ground: StartGround, hx: number, hy: number): boolean =>
  hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;

/** Whether a settler on `(hx, hy)` has a neighbour to walk off to past the walls that stand and
 *  `rising`, which the game's load wants of where it spawns: else it stands the settler elsewhere. */
function hasWayOut(
  ground: StartGround,
  hx: number,
  hy: number,
  taken: Taken,
  rising: readonly number[] = [],
): boolean {
  for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
    const x = hexEdgeNeighbourX(hx, hy, edge);
    const y = hexEdgeNeighbourY(hy, edge);
    const node = y * ground.width + x;
    if (inMap(ground, x, y) && ground.walks(x, y) && !taken.walls.has(node) && !rising.includes(node))
      return true;
  }
  return false;
}

/** The standing settlers beside `walls` whom the walls close into a nook, by index. */
function closedIn(ground: StartGround, walls: readonly number[], taken: Taken): number[] {
  const closed: number[] = [];
  for (const wall of walls) {
    const hx = wall % ground.width;
    const hy = Math.floor(wall / ground.width);
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const x = hexEdgeNeighbourX(hx, hy, edge);
      const y = hexEdgeNeighbourY(hy, edge);
      if (!inMap(ground, x, y)) continue;
      const settler = taken.settlers.get(y * ground.width + x);
      if (settler === undefined || closed.includes(settler) || walls.includes(y * ground.width + x)) continue;
      if (!hasWayOut(ground, x, y, taken, walls)) closed.push(settler);
    }
  }
  return closed;
}

/** What `shape` takes on `(hx, hy)` beside what `taken` holds; where it does not fit, the standing unit
 *  in its way, or null for the ground or the edit's own units. */
function fit(
  ground: StartGround,
  shape: PlacedShape,
  hx: number,
  hy: number,
  taken: Taken,
): { readonly held: Held } | { readonly blocker: number | null } {
  const shut = { blocker: null };
  if (!inMap(ground, hx, hy)) return shut;
  const node = hy * ground.width + hx;
  if (shape.kind !== 'building') {
    const taker = taken.stood.get(node);
    if (taker !== undefined) return { blocker: taker === PLACED ? null : taker };
    const open = shape.kind === 'vehicle' && shape.sails ? ground.water(hx, hy) : ground.stands(hx, hy);
    // The game's load stands a settler off a door and out of a nook the walls close.
    const settles = shape.kind === 'person' || shape.kind === 'animal';
    if (settles && (taken.doors.has(node) || !hasWayOut(ground, hx, hy, taken))) return shut;
    return open ? { held: { kept: [], stood: [node] } } : shut;
  }
  const footprint = ground.footprint(shape.house, shape.level, { hx, hy });
  if (footprint === null) return { held: { kept: [], stood: [node] } };
  const kept: number[] = [];
  for (const at of footprint.kept) {
    if (!inMap(ground, at.hx, at.hy)) return shut;
    const index = at.hy * ground.width + at.hx;
    const taker = taken.kept.get(index);
    if (taker !== undefined) return { blocker: taker === PLACED ? null : taker };
    if (!ground.keeps(at.hx, at.hy)) return shut;
    kept.push(index);
  }
  const stood: number[] = [];
  const pushed: number[] = [];
  for (const at of footprint.walls) {
    if (!inMap(ground, at.hx, at.hy) || !ground.walls(at.hx, at.hy)) return shut;
    const index = at.hy * ground.width + at.hx;
    // Neither the edit nor the game's load moves a unit from under walls: the edit pushes its own seat's.
    const under = taken.stood.get(index);
    if (under !== undefined && !taken.pushable.has(under))
      return { blocker: under === PLACED ? null : under };
    if (under !== undefined) pushed.push(under);
    stood.push(index);
  }
  // A settler on the door is stood elsewhere by the game's load, as one under the walls would be.
  const { door } = footprint;
  const doorIndex =
    door !== undefined && inMap(ground, door.hx, door.hy) ? door.hy * ground.width + door.hx : undefined;
  const atDoor =
    doorIndex === undefined || taken.walls.has(doorIndex) ? undefined : taken.stood.get(doorIndex);
  if (atDoor !== undefined && !taken.pushable.has(atDoor))
    return { blocker: atDoor === PLACED ? null : atDoor };
  if (atDoor !== undefined) pushed.push(atDoor);
  // And one the walls close into a nook, as the game's load stands it elsewhere.
  for (const settler of closedIn(ground, stood, taken)) {
    if (!taken.pushable.has(settler)) return { blocker: settler };
    if (!pushed.includes(settler)) pushed.push(settler);
  }
  // The game's rule: one node of grass under the walls of a building that needs it is enough.
  const { grass, anchor } = footprint;
  if (grass.length > 0 && !grass.some((at) => inMap(ground, at.hx, at.hy) && ground.plants(at.hx, at.hy)))
    return shut;
  if (anchor !== undefined) {
    // Without a footprint a building blocks nothing; its anchor only must stay its own.
    const index = anchor.hy * ground.width + anchor.hx;
    if (ground.closed(anchor.hx, anchor.hy)) return shut;
    const taker = taken.kept.get(index);
    if (taker !== undefined) return { blocker: taker === PLACED ? null : taker };
    return { held: { kept: [index], stood: [] } };
  }
  return {
    held: { kept, stood, walls: true, ...(doorIndex === undefined ? {} : { door: doorIndex }), pushed },
  };
}

/** The node `cell` names from `anchor`: a footprint cell's offset, in the even-row frame. */
export function offsetNode(anchor: StartNode, cell: FootprintCell): StartNode {
  return { hx: anchor.hx + footprintCellDx(anchor.hy, cell), hy: anchor.hy + cell.dy };
}

/** The nodes of a `width` x `height` lattice within `range` hexes of `centre`, as `hy * width + hx`:
 *  the rings of the six neighbours out from it, which is how a script's range counts hexes. */
export function nodesWithin(centre: StartNode, range: number, width: number, height: number): Set<number> {
  const inside = (hx: number, hy: number) => hx >= 0 && hy >= 0 && hx < width && hy < height;
  const within = new Set<number>();
  let ring: StartNode[] = [centre];
  const seen = new Set<number>([centre.hy * width + centre.hx]);
  for (let rings = 0; rings <= range && ring.length > 0; rings++) {
    const next: StartNode[] = [];
    for (const node of ring) {
      if (inside(node.hx, node.hy)) within.add(node.hy * width + node.hx);
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const hx = hexEdgeNeighbourX(node.hx, node.hy, edge);
        const hy = hexEdgeNeighbourY(node.hy, edge);
        const key = hy * width + hx;
        if (!inside(hx, hy) || seen.has(key)) continue;
        seen.add(key);
        next.push({ hx, hy });
      }
    }
    ring = next;
  }
  return within;
}

/** `node` moved as `from` moves to `to`, the lattice's shape kept: odd rows sit half a node east. */
export function shiftedNode(node: StartNode, from: StartNode, to: StartNode): StartNode {
  const across = (at: StartNode) => 2 * at.hx + (at.hy & 1);
  const hy = node.hy + to.hy - from.hy;
  return { hx: (across(node) + across(to) - across(from) - (hy & 1)) / 2, hy };
}

/**
 * The node each of `requests` stands on, in their order: its own node where the ground, the units that
 * stand and the requests before it let it, else the nearest node that does, searched outward ring by
 * ring over the six neighbours from its own node, or from the nearest node of the map where its own lies
 * off it. Give the buildings first, so the people find the ground round them. `standing` are the units
 * the edit leaves where they are, whose ground no request takes, but for a pushable one under the walls
 * of a building the edit places, which moves to the nearest free node and is told in `pushed` by its
 * index. With `exactFirst` the first request takes its own node or none. A refusal names the first
 * request that found no node within {@link FREE_NODE_RINGS}, and for an exact first one the standing unit
 * in its way.
 */
export function placeShapes(
  ground: StartGround,
  requests: readonly PlaceRequest[],
  standing: readonly StandingUnit[],
  exactFirst = false,
):
  | { readonly nodes: readonly StartNode[]; readonly pushed: ReadonlyMap<number, StartNode> }
  | { readonly unplaced: number; readonly blocker: number | null } {
  const pushable = new Set(
    standing.flatMap((unit, at) => (unit.pushable && unit.shape.kind !== 'building' ? [at] : [])),
  );
  const taken: Taken = {
    kept: new Map(),
    stood: new Map(),
    walls: new Set(),
    doors: new Set(),
    settlers: new Map(),
    pushable,
  };
  const take = (held: Held, taker: number): void => {
    for (const node of held.kept) taken.kept.set(node, taker);
    for (const node of held.stood) taken.stood.set(node, taker);
    if (held.walls === true) for (const node of held.stood) taken.walls.add(node);
    if (held.door !== undefined) taken.doors.add(held.door);
  };
  const index = (node: StartNode) => node.hy * ground.width + node.hx;
  // What stands is put back as it stands, whatever the ground says of it now.
  for (const [at, unit] of standing.entries()) {
    if (!inMap(ground, unit.at.hx, unit.at.hy)) continue;
    const { shape } = unit;
    const footprint = shape.kind === 'building' ? ground.footprint(shape.house, shape.level, unit.at) : null;
    const onMap = (node: StartNode) => inMap(ground, node.hx, node.hy);
    const door = footprint?.door;
    take(
      {
        kept: footprint?.kept.filter(onMap).map(index) ?? [],
        stood: footprint?.walls.filter(onMap).map(index) ?? [index(unit.at)],
        walls: footprint !== null && footprint !== undefined,
        ...(door !== undefined && onMap(door) ? { door: index(door) } : {}),
      },
      at,
    );
    if (shape.kind === 'person' || shape.kind === 'animal') taken.settlers.set(index(unit.at), at);
  }
  const nodes: StartNode[] = [];
  const shoved: number[] = [];
  for (const [at, request] of requests.entries()) {
    const found = nearest(ground, request, taken, exactFirst && at === 0);
    if ('blocker' in found) return { unplaced: at, blocker: found.blocker };
    take(found.held, PLACED);
    shoved.push(...(found.held.pushed ?? []));
    nodes.push(found.node);
  }
  // The units the walls pushed stand anew once every request stands.
  const pushed = new Map<number, StartNode>();
  for (const at of shoved) {
    const unit = standing[at];
    if (unit === undefined || pushed.has(at)) continue;
    const found = nearest(ground, unit, taken, false);
    if ('blocker' in found) return { unplaced: requests.length, blocker: null };
    take(found.held, at);
    pushed.set(at, found.node);
  }
  return { nodes, pushed };
}

/** The nearest node to `request.at` its shape fits on, with what it takes there; only its own node when
 *  `exact`, else the standing unit in the way of that one. */
function nearest(
  ground: StartGround,
  { shape, at }: PlaceRequest,
  taken: Taken,
  exact: boolean,
): { readonly node: StartNode; readonly held: Held } | { readonly blocker: number | null } {
  if (exact) {
    const tried = fit(ground, shape, at.hx, at.hy, taken);
    return 'held' in tried ? { node: at, held: tried.held } : tried;
  }
  const from = {
    hx: Math.min(Math.max(at.hx, 0), ground.width - 1),
    hy: Math.min(Math.max(at.hy, 0), ground.height - 1),
  };
  const seen = new Set<number>([from.hy * ground.width + from.hx]);
  let ring: StartNode[] = [from];
  for (let rings = 0; rings <= FREE_NODE_RINGS && ring.length > 0; rings++) {
    const next: StartNode[] = [];
    for (const node of ring) {
      const tried = fit(ground, shape, node.hx, node.hy, taken);
      if ('held' in tried) return { node, held: tried.held };
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const hx = hexEdgeNeighbourX(node.hx, node.hy, edge);
        const hy = hexEdgeNeighbourY(node.hy, edge);
        const index = hy * ground.width + hx;
        if (!inMap(ground, hx, hy) || seen.has(index)) continue;
        seen.add(index);
        next.push({ hx, hy });
      }
    }
    ring = next;
  }
  return { blocker: null };
}
