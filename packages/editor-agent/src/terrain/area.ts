import { hexDistanceBetween, type MapNode, type NodeBox } from '@open-northland/data';
import { NO_CONTINENT } from '@open-northland/map-format';
import type { ObjectKind } from '../ports/index.js';
import { unitWhat } from '../reads/thing-rows.js';
import { type Block, blockAt, blockCounts } from './blocks.js';
import { DEFAULT_DENSITY_HEXES, densest, densityField } from './density.js';
import { type NodeState, nodeState, nodeText, ownNodes, placeText, type TerrainView } from './view.js';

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

/** What a building's walls or margin find on the nodes of an area: the nodes each takes, water, ground
 *  that takes no building, and what takes the rest. */
interface BuildingGround {
  walls: number;
  margin: number;
  water: number;
  noBuild: number;
  readonly blocks: Map<Block, number>;
}

const add = <Key>(counts: Map<Key, number>, key: Key): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
};

/** `building ground: walls may stand on 300 (40%), a margin only on 20 (3%); none on: ...`: the nodes
 *  as find_spots reads each node of a footprint. */
function buildingGroundText(ground: BuildingGround, nodes: number): string {
  const none = [
    ...(ground.water === 0 ? [] : [`water ${ground.water}`]),
    ...(ground.noBuild === 0 ? [] : [`ground that takes no building ${ground.noBuild}`]),
    ...(ground.blocks.size === 0 ? [] : [blockCounts(ground.blocks)]),
  ];
  const margin = ground.margin === 0 ? '' : `, a margin only on ${share(ground.margin, nodes)}`;
  return `building ground: walls may stand on ${share(ground.walls, nodes)}${margin}${none.length === 0 ? '' : `; none on: ${none.join(', ')}`} (a building fits where every node of its footprint takes it: find_spots)`;
}

/** What an area holds: its size, how much a person and a building may stand on and what blocks them,
 *  its heights, continents, objects and densest grove, units by seat, buildings and places. One pass
 *  over its nodes and one over the units and places. */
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
  const personBlocks = new Map<Block, number>();
  const building: BuildingGround = { walls: 0, margin: 0, water: 0, noBuild: 0, blocks: new Map() };
  const { start, bare } = view.ground;
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    for (let hx = box.minHx; hx <= box.maxHx; hx++) {
      if (!region.contains(hx, hy)) continue;
      nodes++;
      const state = nodeState(view, hx, hy);
      states[state]++;
      if (state === 'blocked') add(personBlocks, blockAt(view.fit, { hx, hy }).block);
      if (start.water(hx, hy)) building.water++;
      else if (!bare.builds(hx, hy)) building.noBuild++;
      else if (start.walls(hx, hy)) building.walls++;
      else if (start.keeps(hx, hy)) building.margin++;
      else add(building.blocks, blockAt(view.fit, { hx, hy }).block);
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
  const places = scope.script.places.filter((place) =>
    ownNodes(place).some(({ hx, hy }) => region.contains(hx, hy)),
  );
  const stateText = (Object.keys(states) as NodeState[])
    .filter((state) => states[state] > 0)
    .map((state) => {
      const shown = share(states[state], nodes);
      const named =
        state === 'blocked' && personBlocks.size > 0
          ? shown.replace(/\)$/, `; ${blockCounts(personBlocks)})`)
          : shown;
      return `${STATE_WORDS[state]} ${named}`;
    })
    .join(', ');
  const objectKind = view.call.ports.content.objectKind;
  const grove = objectKind === undefined ? null : densestGrove(view, region, objectKind);
  const lines = [
    `area ${region.text}: ${nodes} nodes${region.boxed ? '' : `, in the box ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}`}`,
    `ground for a person: ${stateText}; road on ${roads}`,
    buildingGroundText(building, nodes),
    `height ${low} to ${high}`,
    `continents here: ${continentRows.length === 0 ? 'none' : continentRows.join(', ')}${continents.size > MAX_AREA_CONTINENTS ? ` and ${continents.size - MAX_AREA_CONTINENTS} more` : ''}`,
    `objects anchored here: ${objects.size === 0 ? 'none' : counts(objects, MAX_AREA_OBJECT_KINDS, 'kinds')}`,
    ...(grove === null ? [] : [grove]),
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
    `places with a node here: ${shownPlaces.length === 0 ? 'none' : shownPlaces.join('; ')}${places.length > shownPlaces.length ? `; and ${places.length - shownPlaces.length} more (find_things within)` : ''}`,
  );
  return lines.join('\n');
}

/** `densest trees: 23 of the 91 nodes within 5 hexes of 240,330 anchor one (25%)`, or that none stands
 *  here: where find_spots among {"objects": "tree"} looks first. */
function densestGrove(
  view: TerrainView,
  region: Region,
  kindOf: (name: string) => ObjectKind | undefined,
): string {
  const field = densityField(view.lattice, kindOf, 'tree', region.box, DEFAULT_DENSITY_HEXES);
  const best = densest(field, region.box, region.contains);
  if (best === null) return 'densest trees: no tree stands here';
  return `densest trees: ${best.count} of the ${field.disc} nodes within ${DEFAULT_DENSITY_HEXES} hexes of ${nodeText(best.node)} anchor one (${Math.round((best.count * PERCENT) / field.disc)}%)`;
}
