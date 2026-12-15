import {
  GROUND_VOID,
  HEX_EDGE,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';

const EVEN_ROW = 0;
const ODD_ROW = 1;
/** How far west and east of a node its neighbours in the row above lie, on an even and an odd row. */
const NORTH_WEST_REACH = [EVEN_ROW, ODD_ROW].map((row) => -hexEdgeNeighbourX(0, row, HEX_EDGE.NORTH_WEST));
const NORTH_EAST_REACH = [EVEN_ROW, ODD_ROW].map((row) => hexEdgeNeighbourX(0, row, HEX_EDGE.NORTH_EAST));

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
 *
 * The regions are joined over runs, the nodes of one kind side by side in a row, so the cost follows
 * the runs, not each node's six neighbours.
 */
export function continentLabels(
  kinds: ArrayLike<number>,
  nodeWidth: number,
  nodeHeight: number,
): Uint32Array {
  const runs = countRuns(kinds, nodeWidth, nodeHeight);
  // Each run's first and last node, and its union-find parent: a region's root is its first run.
  const runFirst = new Int32Array(runs);
  const runLast = new Int32Array(runs);
  const parent = new Int32Array(runs);
  const rootOf = (run: number): number => {
    let at = run;
    while ((parent[at] ?? at) !== at) {
      const up = parent[at] ?? at;
      parent[at] = parent[up] ?? up;
      at = up;
    }
    return at;
  };
  let run = 0;
  let aboveFirst = 0;
  let aboveEnd = 0;
  for (let hy = 0; hy < nodeHeight; hy++) {
    const rowStart = hy * nodeWidth;
    const rowFirst = run;
    const westReach = NORTH_WEST_REACH[hy & 1] ?? 0;
    const eastReach = NORTH_EAST_REACH[hy & 1] ?? 0;
    let probe = aboveFirst;
    for (let hx = 0; hx < nodeWidth; ) {
      const kind = kinds[rowStart + hx];
      let last = hx;
      while (last + 1 < nodeWidth && kinds[rowStart + last + 1] === kind) last++;
      runFirst[run] = rowStart + hx;
      runLast[run] = rowStart + last;
      parent[run] = run;
      if (hy > 0) {
        const from = rowStart - nodeWidth + hx - westReach;
        const to = rowStart - nodeWidth + last + eastReach;
        while (probe < aboveEnd && (runLast[probe] ?? 0) < from) probe++;
        for (let above = probe; above < aboveEnd && (runFirst[above] ?? 0) <= to; above++) {
          if (kinds[runFirst[above] ?? 0] !== kind) continue;
          const a = rootOf(above);
          const b = rootOf(run);
          if (a < b) parent[b] = a;
          else if (b < a) parent[a] = b;
        }
      }
      run++;
      hx = last + 1;
    }
    aboveFirst = rowFirst;
    aboveEnd = run;
  }
  const size = new Int32Array(runs);
  for (let at = 0; at < runs; at++) {
    const root = rootOf(at);
    parent[at] = root;
    size[root] = (size[root] ?? 0) + (runLast[at] ?? 0) - (runFirst[at] ?? 0) + 1;
  }
  // Roots come in the row-major order of their regions' first nodes, each before its region's runs.
  const continentOfRoot = new Uint32Array(runs);
  const labels = new Uint32Array(nodeWidth * nodeHeight);
  let continents = 0;
  for (let at = 0; at < runs; at++) {
    const root = parent[at] ?? at;
    if (root === at) {
      const isContinent = kinds[runFirst[at] ?? 0] !== GROUND_VOID && (size[at] ?? 0) >= MIN_CONTINENT_NODES;
      if (isContinent) continentOfRoot[at] = ++continents;
    }
    const continent = continentOfRoot[root] ?? NO_CONTINENT;
    if (continent !== NO_CONTINENT) labels.fill(continent, runFirst[at], (runLast[at] ?? 0) + 1);
  }
  return labels;
}

/** How many runs of one kind the rows of the lattice hold. */
function countRuns(kinds: ArrayLike<number>, nodeWidth: number, nodeHeight: number): number {
  let runs = 0;
  for (let hy = 0; hy < nodeHeight; hy++) {
    const rowStart = hy * nodeWidth;
    if (nodeWidth > 0) runs++;
    for (let node = rowStart + 1; node < rowStart + nodeWidth; node++)
      if (kinds[node] !== kinds[node - 1]) runs++;
  }
  return runs;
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
