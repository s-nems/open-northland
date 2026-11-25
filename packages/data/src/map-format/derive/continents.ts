import { GROUND_VOID, HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '../../ground-lattice.js';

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
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
        const next = y * nodeWidth + x;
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
