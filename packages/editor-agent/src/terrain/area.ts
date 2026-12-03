import { hexDistanceBetween, type MapNode, type NodeBox } from '@open-northland/data';
import { NO_CONTINENT } from '@open-northland/map-format';
import { unitWhat } from '../reads/thing-rows.js';
import { type NodeState, nodeState, nodeText, placeText, type TerrainView } from './view.js';

/** The nodes a read covers: a box, or the hexes within a distance of a centre, cut to the map. */
export interface Region {
  /** The box the region fills, on the map. */
  readonly box: NodeBox;
  /** How the answer names it. */
  readonly text: string;
  /** Whether it fills its box. */
  readonly boxed: boolean;
  contains(hx: number, hy: number): boolean;
}

/** How many continents, kinds of object, buildings and places an area read names; the rest are
 *  counted. Agent design values. */
export const MAX_AREA_CONTINENTS = 8;
export const MAX_AREA_OBJECT_KINDS = 8;
export const MAX_AREA_BUILDINGS = 20;
export const MAX_AREA_PLACES = 30;
/** How many kinds of unit one seat's count names. An agent design value. */
const MAX_UNIT_KINDS = 6;

const PERCENT = 100;

/** `box` cut to the map's nodes; null where it lies off them. */
export function onMapBox(view: TerrainView, box: NodeBox): NodeBox | null {
  const { nodeWidth, nodeHeight } = view.lattice;
  const cut = {
    minHx: Math.max(0, box.minHx),
    maxHx: Math.min(nodeWidth - 1, box.maxHx),
    minHy: Math.max(0, box.minHy),
    maxHy: Math.min(nodeHeight - 1, box.maxHy),
  };
  return cut.minHx > cut.maxHx || cut.minHy > cut.maxHy ? null : cut;
}

export function boxRegion(box: NodeBox): Region {
  return {
    box,
    boxed: true,
    text: `box ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}`,
    contains: (hx, hy) => hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy,
  };
}

/** The hexes within `distance` of `centre`, named `around`; null where they lie off the map. */
export function aroundRegion(
  view: TerrainView,
  centre: MapNode,
  distance: number,
  around: string,
): Region | null {
  const box = onMapBox(view, {
    minHx: centre.hx - distance,
    maxHx: centre.hx + distance,
    minHy: centre.hy - distance,
    maxHy: centre.hy + distance,
  });
  if (box === null) return null;
  return {
    box,
    boxed: false,
    text: `within ${distance} hexes of ${around}`,
    contains: (hx, hy) => hexDistanceBetween(centre.hx, centre.hy, hx, hy) <= distance,
  };
}

const share = (count: number, total: number): string =>
  `${count} (${Math.round((count * PERCENT) / Math.max(1, total))}%)`;

/** `a ×4, b ×2 and 3 more kinds (5 in all)`: counts most first, ties by name, the first `limit` named. */
function counts(tally: ReadonlyMap<string, number>, limit: number, noun: string): string {
  const sorted = [...tally].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const named = sorted.slice(0, limit).map(([name, count]) => `${name} ×${count}`);
  const rest = sorted.slice(limit);
  const left = rest.reduce((sum, [, count]) => sum + count, 0);
  return `${named.join(', ')}${rest.length > 0 ? ` and ${rest.length} more ${noun} (${left} in all)` : ''}`;
}

const STATE_WORDS: Readonly<Record<NodeState, string>> = {
  open: 'a person may stand',
  blocked: 'blocked',
  steep: 'too steep',
  water: 'water',
};

/** What an area holds: its size, how much a person may stand on, its heights, continents, objects,
 *  units by seat, buildings and places. One pass over its nodes and one over the units and places. */
export function areaText(view: TerrainView, region: Region): string {
  const { lattice, scope } = view;
  const { box } = region;
  const states: Record<NodeState, number> = { open: 0, blocked: 0, steep: 0, water: 0 };
  const continents = new Map<number, number>();
  const kindOf = new Map<number, string>();
  const objects = new Map<string, number>();
  let nodes = 0;
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let roads = 0;
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    for (let hx = box.minHx; hx <= box.maxHx; hx++) {
      if (!region.contains(hx, hy)) continue;
      nodes++;
      states[nodeState(view, hx, hy)]++;
      const height = lattice.height(hx, hy);
      low = Math.min(low, height);
      high = Math.max(high, height);
      const label = lattice.continent(hx, hy);
      if (label !== NO_CONTINENT) {
        continents.set(label, (continents.get(label) ?? 0) + 1);
        if (!kindOf.has(label)) kindOf.set(label, lattice.kind(hx, hy));
      }
      const object = lattice.object(hx, hy);
      if (object !== null) objects.set(object.name, (objects.get(object.name) ?? 0) + 1);
      if (lattice.road(hx, hy) !== null) roads++;
    }
  }
  const continentRows = [...continents]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, MAX_AREA_CONTINENTS)
    .map(([label, count]) => `${view.qualified(`c${label}`)} ${kindOf.get(label) ?? ''} ${count}`);
  const unitsBySeat = new Map<string, Map<string, number>>();
  const buildings: string[] = [];
  for (const unit of scope.script.units) {
    if (!region.contains(unit.hx, unit.hy)) continue;
    const seat = unit.seat === 'wild' ? 'wild' : `seat ${unit.seat}`;
    if (unit.kind === 'building') {
      buildings.push(`${view.qualified(unit.id)} ${seat} ${unitWhat(unit)} at ${nodeText(unit)}`);
    }
    const tally = unitsBySeat.get(seat) ?? new Map<string, number>();
    const what = `${unit.kind} ${unitWhat(unit)}`;
    tally.set(what, (tally.get(what) ?? 0) + 1);
    unitsBySeat.set(seat, tally);
  }
  const places = scope.script.places.filter((place) => region.contains(place.hx, place.hy));
  const stateText = (Object.keys(states) as NodeState[])
    .filter((state) => states[state] > 0)
    .map((state) => `${STATE_WORDS[state]} ${share(states[state], nodes)}`)
    .join(', ');
  const lines = [
    `area ${region.text}: ${nodes} nodes${region.boxed ? '' : `, in the box ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}`}`,
    `ground: ${stateText}; road on ${roads}`,
    `height ${low} to ${high}`,
    `continents here: ${continentRows.length === 0 ? 'none' : continentRows.join(', ')}${continents.size > MAX_AREA_CONTINENTS ? ` and ${continents.size - MAX_AREA_CONTINENTS} more` : ''}`,
    `objects anchored here: ${objects.size === 0 ? 'none' : counts(objects, MAX_AREA_OBJECT_KINDS, 'kinds')}`,
  ];
  if (unitsBySeat.size === 0) lines.push('units: none');
  for (const [seat, tally] of [...unitsBySeat].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const total = [...tally.values()].reduce((sum, count) => sum + count, 0);
    lines.push(`units of ${seat} (${total}): ${counts(tally, MAX_UNIT_KINDS, 'kinds')}`);
  }
  const shownBuildings = buildings.slice(0, MAX_AREA_BUILDINGS);
  if (shownBuildings.length > 0)
    lines.push(
      `buildings: ${shownBuildings.join('; ')}${buildings.length > shownBuildings.length ? `; and ${buildings.length - shownBuildings.length} more` : ''}`,
    );
  const shownPlaces = places.slice(0, MAX_AREA_PLACES).map((place) => placeText(view, place));
  lines.push(
    `places with their node here: ${shownPlaces.length === 0 ? 'none' : shownPlaces.join('; ')}${places.length > shownPlaces.length ? `; and ${places.length - shownPlaces.length} more (find_things within)` : ''}`,
  );
  return lines.join('\n');
}
