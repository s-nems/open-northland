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
 *  and the walls it stands on. They may lie off the map. */
export interface BuildingGround {
  readonly kept: readonly StartNode[];
  readonly walls: readonly StartNode[];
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
  /** Whether the node is open water, where a ship sails. */
  water(hx: number, hy: number): boolean;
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
export const FREE_NODE_RINGS = 16;

/** The nodes one edit's units take: the ground its buildings keep clear, which no other building's may
 *  share, and the nodes its buildings' walls and its other units stand on. A building pushes the others
 *  aside, as the game's placement does. */
interface Taken {
  readonly kept: Set<number>;
  readonly stood: Set<number>;
}

const inMap = (ground: StartGround, hx: number, hy: number): boolean =>
  hx >= 0 && hy >= 0 && hx < ground.width && hy < ground.height;

/** Whether `shape` may stand on `(hx, hy)` beside what `taken` holds, and what it then takes. */
function fit(
  ground: StartGround,
  shape: PlacedShape,
  hx: number,
  hy: number,
  taken: Taken,
): { readonly kept: readonly number[]; readonly stood: readonly number[] } | null {
  if (!inMap(ground, hx, hy)) return null;
  const node = hy * ground.width + hx;
  if (shape.kind !== 'building') {
    if (taken.stood.has(node)) return null;
    const open = shape.kind === 'vehicle' && shape.sails ? ground.water(hx, hy) : ground.stands(hx, hy);
    return open ? { kept: [], stood: [node] } : null;
  }
  const footprint = ground.footprint(shape.house, shape.level, { hx, hy });
  if (footprint === null) return { kept: [], stood: [node] };
  const kept: number[] = [];
  for (const at of footprint.kept) {
    const index = at.hy * ground.width + at.hx;
    if (!inMap(ground, at.hx, at.hy) || !ground.keeps(at.hx, at.hy) || taken.kept.has(index)) return null;
    kept.push(index);
  }
  const stood: number[] = [];
  for (const at of footprint.walls) {
    if (!inMap(ground, at.hx, at.hy) || !ground.walls(at.hx, at.hy)) return null;
    stood.push(at.hy * ground.width + at.hx);
  }
  return { kept, stood };
}

/** Whether building `house` at `level` may stand with its anchor at `at` on `ground`, alone. */
export function buildingFits(ground: StartGround, house: string, level: number, at: StartNode): boolean {
  return (
    fit(ground, { kind: 'building', house, level }, at.hx, at.hy, { kept: new Set(), stood: new Set() }) !==
    null
  );
}

/** The node `cell` names from `anchor`: a footprint cell's offset, in the even-row frame. */
export function offsetNode(anchor: StartNode, cell: FootprintCell): StartNode {
  return { hx: anchor.hx + footprintCellDx(anchor.hy, cell), hy: anchor.hy + cell.dy };
}

/** `node` moved as `from` moves to `to`, the lattice's shape kept: odd rows sit half a node east. */
export function shiftedNode(node: StartNode, from: StartNode, to: StartNode): StartNode {
  const across = (at: StartNode) => 2 * at.hx + (at.hy & 1);
  const hy = node.hy + to.hy - from.hy;
  return { hx: (across(node) + across(to) - across(from) - (hy & 1)) / 2, hy };
}

/**
 * The node each of `requests` stands on, in their order: its own node where the ground and the requests
 * before it let it, else the nearest node that does, searched outward ring by ring over the six
 * neighbours from its own node, or from the nearest node of the map where its own lies off it. Give the
 * buildings first, so the people find the ground round them. `staying` are units of the edit that keep
 * their nodes, whose ground no request takes. A refusal names the first request that found no node
 * within {@link FREE_NODE_RINGS}.
 */
export function placeShapes(
  ground: StartGround,
  requests: readonly PlaceRequest[],
  staying: readonly PlaceRequest[] = [],
): { readonly nodes: readonly StartNode[] } | { readonly unplaced: number } {
  const taken: Taken = { kept: new Set(), stood: new Set() };
  const take = (held: { readonly kept: readonly number[]; readonly stood: readonly number[] }): void => {
    for (const node of held.kept) taken.kept.add(node);
    for (const node of held.stood) taken.stood.add(node);
  };
  const index = (node: StartNode) => node.hy * ground.width + node.hx;
  // What stays is put back as it stands, whatever the ground says of it now.
  for (const { shape, at } of staying) {
    const footprint = shape.kind === 'building' ? ground.footprint(shape.house, shape.level, at) : null;
    take({ kept: footprint?.kept.map(index) ?? [], stood: footprint?.walls.map(index) ?? [index(at)] });
  }
  const nodes: StartNode[] = [];
  for (const [at, request] of requests.entries()) {
    const found = nearest(ground, request, taken);
    if (found === null) return { unplaced: at };
    take(found.held);
    nodes.push(found.node);
  }
  return { nodes };
}

/** The nearest node to `request.at` its shape fits on, with what it takes there. */
function nearest(
  ground: StartGround,
  { shape, at }: PlaceRequest,
  taken: Taken,
): { readonly node: StartNode; readonly held: NonNullable<ReturnType<typeof fit>> } | null {
  const from = {
    hx: Math.min(Math.max(at.hx, 0), ground.width - 1),
    hy: Math.min(Math.max(at.hy, 0), ground.height - 1),
  };
  const seen = new Set<number>([from.hy * ground.width + from.hx]);
  let ring: StartNode[] = [from];
  for (let rings = 0; rings <= FREE_NODE_RINGS && ring.length > 0; rings++) {
    const next: StartNode[] = [];
    for (const node of ring) {
      const held = fit(ground, shape, node.hx, node.hy, taken);
      if (held !== null) return { node, held };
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
  return null;
}
