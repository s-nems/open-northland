import { GROUND_VOID, HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';

const EVEN_ROW = 0;
const ODD_ROW = 1;
/** Each edge's column step from an even and from an odd row, and its row step. */
const EDGE_DX_EVEN = Int8Array.from({ length: HEX_EDGE_COUNT }, (_, edge) =>
  hexEdgeNeighbourX(0, EVEN_ROW, edge),
);
const EDGE_DX_ODD = Int8Array.from({ length: HEX_EDGE_COUNT }, (_, edge) =>
  hexEdgeNeighbourX(0, ODD_ROW, edge),
);
const EDGE_DY = Int8Array.from({ length: HEX_EDGE_COUNT }, (_, edge) => hexEdgeNeighbourY(0, edge));

/** The continent of a void node and of a region too small to be one. */
export const NO_CONTINENT = 0;

/**
 * The fewest nodes a continent holds. Observation on the content maps: with it the labels split the
 * nodes as `lmco` does on 151 of 179 maps and agree on at least 98.97% of nodes on the rest.
 */
export const MIN_CONTINENT_NODES = 20;

/**
 * The continent of each node of a `nodeWidth x nodeHeight` lattice whose node kinds are `kinds`
 * (`groundLattice`): nodes of one kind joined across the six lattice neighbours, without the edge
 * rule and without the map frame. Void and regions under {@link MIN_CONTINENT_NODES} nodes are
 * {@link NO_CONTINENT}; the others are numbered from 1 in row-major order of their first node.
 */
export function continentLabels(
  kinds: ArrayLike<number>,
  nodeWidth: number,
  nodeHeight: number,
): Uint32Array {
  const count = nodeWidth * nodeHeight;
  const offsetsOf = (dxs: Int8Array) =>
    Int32Array.from(dxs, (dx, edge) => (EDGE_DY[edge] ?? 0) * nodeWidth + dx);
  const evenOffsets = offsetsOf(EDGE_DX_EVEN);
  const oddOffsets = offsetsOf(EDGE_DX_ODD);
  // Each node's region, 1-based, renumbered into continents once every region's size is known.
  const labels = new Uint32Array(count);
  const stack = new Uint32Array(count);
  const continentOfRegion: number[] = [NO_CONTINENT];
  let continents = 0;
  for (let first = 0; first < count; first++) {
    if (labels[first] !== 0) continue;
    const kind = kinds[first];
    const region = continentOfRegion.length;
    labels[first] = region;
    stack[0] = first;
    let top = 1;
    let size = 0;
    while (top > 0) {
      top--;
      const node = stack[top] ?? 0;
      size++;
      const hx = node % nodeWidth;
      const hy = (node - hx) / nodeWidth;
      const even = (hy & 1) === 0;
      // Off the border every neighbour lies on the map, a fixed offset away.
      const inner = hx > 0 && hy > 0 && hx < nodeWidth - 1 && hy < nodeHeight - 1;
      const dxs = even ? EDGE_DX_EVEN : EDGE_DX_ODD;
      const offsets = even ? evenOffsets : oddOffsets;
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        let next = node + (offsets[edge] ?? 0);
        if (!inner) {
          const x = hx + (dxs[edge] ?? 0);
          const y = hy + (EDGE_DY[edge] ?? 0);
          if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
          next = y * nodeWidth + x;
        }
        if (labels[next] !== 0 || kinds[next] !== kind) continue;
        labels[next] = region;
        stack[top] = next;
        top++;
      }
    }
    const isContinent = kind !== GROUND_VOID && size >= MIN_CONTINENT_NODES;
    if (isContinent) continents++;
    continentOfRegion.push(isContinent ? continents : NO_CONTINENT);
  }
  for (let node = 0; node < count; node++)
    labels[node] = continentOfRegion[labels[node] ?? 0] ?? NO_CONTINENT;
  return labels;
}

/** No search side has visited a node. */
const UNVISITED = 0;

/** One side of a search across a region: the nodes it reached, the next ones nearest its target. */
interface SearchSide {
  readonly id: number;
  /** A start of the group the side searches from. */
  readonly from: number;
  readonly targetX: number;
  readonly targetY: number;
  /** The frontier by distance to the target, the nearest first. */
  readonly buckets: number[][];
  nearest: number;
  waiting: number;
  reached: number;
}

/**
 * The continent of each of `nodes` (lattice indices) as {@link continentLabels} gives it, up to the
 * numbering: two nodes get one number exactly when their labels are one continent, and
 * {@link NO_CONTINENT} exactly when theirs is. It searches only as far as it must to tell the nodes'
 * regions apart and their size from {@link MIN_CONTINENT_NODES}: two regions of nodes are searched
 * toward each other until they meet or one runs out, so nodes of one large continent cost about the
 * ground between them, not the continent.
 */
export function nodeContinents(
  kinds: ArrayLike<number>,
  nodeWidth: number,
  nodeHeight: number,
  nodes: readonly number[],
): Uint32Array {
  const count = nodeWidth * nodeHeight;
  const inLattice = (node: number): boolean => Number.isInteger(node) && node >= 0 && node < count;
  // The nodes' groups, joined as searches find their regions joined; a root knows whether its region
  // was searched to its end, and how many of its nodes one side reached.
  const parent = nodes.map((_, at) => at);
  const rootOf = (at: number): number => {
    let root = at;
    while (parent[root] !== root) root = parent[root] ?? root;
    parent[at] = root;
    return root;
  };
  const whole = nodes.map(() => false);
  const reached = nodes.map(() => 0);
  const join = (a: number, b: number): void => {
    const ra = rootOf(a);
    const rb = rootOf(b);
    if (ra === rb) return;
    parent[rb] = ra;
    whole[ra] = (whole[ra] ?? false) || (whole[rb] ?? false);
    reached[ra] = Math.max(reached[ra] ?? 0, reached[rb] ?? 0);
  };
  const marks = new Int32Array(count);
  /** The group of each side's id, by id. */
  const sideFrom: number[] = [UNVISITED];
  const counted = (at: number): boolean => {
    const node = nodes[at] ?? -1;
    return inLattice(node) && kinds[node] !== GROUND_VOID;
  };
  // Nodes on one node share a group from the start.
  const first = new Map<number, number>();
  nodes.forEach((node, at) => {
    const earlier = first.get(node);
    if (earlier === undefined) first.set(node, at);
    else join(earlier, at);
  });

  const sideOf = (from: number, toward: number): SearchSide => {
    const start = nodes[from] ?? 0;
    const target = nodes[toward] ?? 0;
    const side: SearchSide = {
      id: sideFrom.length,
      from,
      targetX: target % nodeWidth,
      targetY: Math.floor(target / nodeWidth),
      buckets: [],
      nearest: 0,
      waiting: 0,
      reached: 0,
    };
    sideFrom.push(from);
    visit(side, start);
    return side;
  };
  const visit = (side: SearchSide, node: number): void => {
    const earlier = marks[node] ?? UNVISITED;
    if (earlier !== UNVISITED) join(side.from, sideFrom[earlier] ?? side.from);
    const startAt = first.get(node);
    if (startAt !== undefined) join(side.from, startAt);
    marks[node] = side.id;
    side.reached++;
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    const distance = Math.abs(hx - side.targetX) + Math.abs(hy - side.targetY);
    let bucket = side.buckets[distance];
    if (bucket === undefined) {
      bucket = [];
      side.buckets[distance] = bucket;
    }
    bucket.push(node);
    side.waiting++;
    if (distance < side.nearest) side.nearest = distance;
    const root = rootOf(side.from);
    reached[root] = Math.max(reached[root] ?? 0, side.reached);
  };
  /** Takes one node off the side's frontier and reaches its unreached neighbours of its kind; false
   *  once the side has reached its whole region. */
  const step = (side: SearchSide): boolean => {
    if (side.waiting === 0) return false;
    let bucket = side.buckets[side.nearest];
    while (bucket === undefined || bucket.length === 0) {
      side.nearest++;
      bucket = side.buckets[side.nearest];
    }
    const node = bucket.pop() ?? 0;
    side.waiting--;
    const kind = kinds[node];
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const x = hexEdgeNeighbourX(hx, hy, edge);
      const y = hexEdgeNeighbourY(hy, edge);
      if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
      const next = y * nodeWidth + x;
      if (kinds[next] === kind && marks[next] !== side.id) visit(side, next);
    }
    return true;
  };
  const ranOut = (side: SearchSide): void => {
    const root = rootOf(side.from);
    whole[root] = true;
    reached[root] = side.reached;
  };

  // Two groups are apart once one of them was searched to its end; until then, search them toward
  // each other.
  for (;;) {
    const open = [
      ...new Set(
        nodes
          .map((_, at) => at)
          .filter(counted)
          .map(rootOf),
      ),
    ].filter((root) => !whole[root]);
    const [a, b] = open;
    if (a === undefined || b === undefined) break;
    const sideA = sideOf(a, b);
    const sideB = sideOf(b, a);
    // A group joined to one searched to its end is apart from every group it was not joined to.
    while (rootOf(a) !== rootOf(b) && !whole[rootOf(a)] && !whole[rootOf(b)]) {
      if (!step(sideA)) {
        ranOut(sideA);
        break;
      }
      if (!step(sideB)) {
        ranOut(sideB);
        break;
      }
    }
  }
  // A group whose region may be smaller than a continent is searched on until it is not, or ends.
  for (let at = 0; at < nodes.length; at++) {
    if (!counted(at)) continue;
    const root = rootOf(at);
    if (whole[root] || (reached[root] ?? 0) >= MIN_CONTINENT_NODES) continue;
    const side = sideOf(root, root);
    while ((reached[rootOf(root)] ?? 0) < MIN_CONTINENT_NODES)
      if (!step(side)) {
        ranOut(side);
        break;
      }
  }
  const numbers = new Map<number, number>();
  return Uint32Array.from(nodes, (_, at) => {
    if (!counted(at)) return NO_CONTINENT;
    const root = rootOf(at);
    if ((reached[root] ?? 0) < MIN_CONTINENT_NODES) return NO_CONTINENT;
    let number = numbers.get(root);
    if (number === undefined) {
      number = numbers.size + 1;
      numbers.set(root, number);
    }
    return number;
  });
}
