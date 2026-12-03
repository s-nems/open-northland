import { GROUND_LAND, GROUND_WATER, hexDistanceBetween, type NodeBox } from '@open-northland/data';
import { NO_CONTINENT } from '@open-northland/map-format';
import type { Node } from './args.js';

/** Where on the map a continent lies, by its centre among the thirds of the lattice. */
export type Compass =
  | 'north-west'
  | 'north'
  | 'north-east'
  | 'west'
  | 'middle'
  | 'east'
  | 'south-west'
  | 'south'
  | 'south-east';

/** Rows are north to south and columns west to east, by thirds of the lattice. */
const COMPASS: readonly (readonly Compass[])[] = [
  ['north-west', 'north', 'north-east'],
  ['west', 'middle', 'east'],
  ['south-west', 'south', 'south-east'],
];
const THIRDS = COMPASS.length;

export interface Continent {
  /** Its number in `continentLabels`, from 1. */
  readonly label: number;
  readonly kind: 'land' | 'water';
  readonly nodes: number;
  readonly box: NodeBox;
  /** Its node nearest the mean of its nodes, so the centre lies on it also for a ring or a crescent. */
  readonly centre: Node;
  readonly compass: Compass;
}

interface Tally {
  kind: number;
  nodes: number;
  sumHx: number;
  sumHy: number;
  box: { minHx: number; maxHx: number; minHy: number; maxHy: number };
  centre: Node;
  distance: number;
}

const third = (at: number, size: number): number => Math.min(THIRDS - 1, Math.floor((at * THIRDS) / size));

/**
 * The land and water continents of a `nodeWidth x nodeHeight` lattice whose node kinds are `kinds` and
 * whose continents are `labels` (`continentLabels`), largest first, then by label. Two passes over the
 * lattice.
 */
export function continentsOf(
  kinds: ArrayLike<number>,
  labels: ArrayLike<number>,
  nodeWidth: number,
  nodeHeight: number,
): readonly Continent[] {
  const tallies = new Map<number, Tally>();
  const count = nodeWidth * nodeHeight;
  for (let node = 0; node < count; node++) {
    const label = labels[node] ?? NO_CONTINENT;
    if (label === NO_CONTINENT) continue;
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    const tally = tallies.get(label);
    if (tally === undefined) {
      const box = { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy };
      const kind = kinds[node] ?? GROUND_LAND;
      tallies.set(label, {
        kind,
        nodes: 1,
        sumHx: hx,
        sumHy: hy,
        box,
        centre: { hx, hy },
        distance: Infinity,
      });
      continue;
    }
    tally.nodes++;
    tally.sumHx += hx;
    tally.sumHy += hy;
    tally.box.minHx = Math.min(tally.box.minHx, hx);
    tally.box.maxHx = Math.max(tally.box.maxHx, hx);
    tally.box.maxHy = hy;
  }
  const means = new Map(
    [...tallies].map(([label, t]) => [
      label,
      { hx: Math.round(t.sumHx / t.nodes), hy: Math.round(t.sumHy / t.nodes) },
    ]),
  );
  for (let node = 0; node < count; node++) {
    const label = labels[node] ?? NO_CONTINENT;
    const tally = tallies.get(label);
    const mean = means.get(label);
    if (tally === undefined || mean === undefined) continue;
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    const distance = hexDistanceBetween(mean.hx, mean.hy, hx, hy);
    if (distance < tally.distance) {
      tally.distance = distance;
      tally.centre = { hx, hy };
    }
  }
  return [...tallies]
    .map(
      ([label, t]): Continent => ({
        label,
        kind: t.kind === GROUND_WATER ? 'water' : 'land',
        nodes: t.nodes,
        box: { ...t.box },
        centre: t.centre,
        compass: COMPASS[third(t.centre.hy, nodeHeight)]?.[third(t.centre.hx, nodeWidth)] ?? 'middle',
      }),
    )
    .sort((a, b) => b.nodes - a.nodes || a.label - b.label);
}
