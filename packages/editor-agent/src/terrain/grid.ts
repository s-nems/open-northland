import { MAP_PLAYER_SLOTS, type MapNode } from '@open-northland/data';
import type { Place } from '@open-northland/map-format';
import { unitWhat } from '../reads/thing-rows.js';
import type { Region } from './area.js';
import {
  type Building,
  buildingParts,
  type NodeState,
  nodeState,
  nodeText,
  ownNodes,
  placeText,
  type TerrainView,
} from './view.js';

/** The most characters across and rows down a grid draws. Agent design values: a grid of this size and
 *  its keys stay well inside the response budget. */
export const GRID_COLUMNS = 64;
export const GRID_ROWS = 40;
/** Characters between two column labels. */
export const GRID_LABEL_EVERY = 10;
/** The most buildings the key under a grid names. An agent design value. */
const MAX_KEY_BUILDINGS = 20;

const STATE_MARKS: Readonly<Record<NodeState, string>> = { open: '.', blocked: '#', steep: '^', water: '~' };
/** The order the commonest state of a block is picked in when two tie. */
const STATE_ORDER: readonly NodeState[] = ['open', 'water', 'blocked', 'steep'];
/** A block shows water where at least this share of its nodes is water, and the shore mark where at least
 *  {@link SHORE_SHARE} is: a lake or a river a few nodes wide stays drawn on a coarse grid. Agent design
 *  values. */
const WATER_SHARE = 0.5;
const SHORE_SHARE = 0.2;
const SHORE = ':';
const PERCENT = 100;
const ROAD = '=';
const WALLS = 'H';
const DOOR = '+';
const WILD = '!';
const OFF_MAP = ' ';
/** Each seat prints as one digit of this radix, 0-9 then A-J; the rank past them is a wild unit's. */
const SEAT_RADIX = MAP_PLAYER_SLOTS;
const LAST_SEAT_DIGIT = (SEAT_RADIX - 1).toString(SEAT_RADIX).toUpperCase();
const PLACE_MARKS = 'abcdefghijklmnopqrstuvwxyz';
const MORE_PLACES = '*';

const legend = (step: number): string =>
  [
    `Legend: . land a person may stand on, = road a person may stand on, # blocked (an object, a building's ground or a unit stands there), ^ too steep (or ground nobody walks), ~ water, ${step === 1 ? '' : `${SHORE} land and water, `}0-9 A-${LAST_SEAT_DIGIT} a unit of that seat, ${WILD} a wild unit, ${WALLS} a building's walls, ${DOOR} its door, a-z a place's node (key below), ${MORE_PLACES} more places, a space off the map.`,
    step === 1
      ? `One character per node, the first of: a seat's unit, a building, a place, a wild unit, a road, else the ground. Each row starts with its hy; the column labels give hx every ${GRID_LABEL_EVERY} characters. Rows are drawn unshifted, but on the map an odd row sits half a node east: on an odd row hx,hy touches hx and hx+1 on the rows above and below, on an even row hx-1 and hx.`
      : `Each character is the ${step} x ${step} nodes eastward and southward from the node its row label and column give, the first of: a seat's unit, a building's walls or door, a place, ~ where at least ${WATER_SHARE * PERCENT}% of them is water, a wild unit, a road, ${SHORE} where at least ${SHORE_SHARE * PERCENT}% is water, else what most of them are. Read single nodes with at.`,
    'Check a node read off the grid with at, or take it from find_spots, before writing it.',
  ].join('\n');

/** A character map of `region`'s box, at most {@link GRID_COLUMNS} by {@link GRID_ROWS}, with its axis
 *  labels and the keys of its places and buildings. */
export function gridText(view: TerrainView, region: Region): string {
  const { box } = region;
  const width = box.maxHx - box.minHx + 1;
  const height = box.maxHy - box.minHy + 1;
  const step = Math.max(1, Math.ceil(width / GRID_COLUMNS), Math.ceil(height / GRID_ROWS));
  const columns = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  const { nodeWidth } = view.lattice;
  const key = (hx: number, hy: number) => hy * nodeWidth + hx;

  const inBox = ({ hx, hy }: MapNode) =>
    hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy;
  const places = view.scope.script.places.flatMap((place) => {
    const nodes = ownNodes(place).filter(inBox);
    return nodes.length === 0 ? [] : [{ place, nodes }];
  });
  const placeMarks = new Map<number, string>();
  const keyed: { readonly mark: string; readonly place: Place }[] = [];
  for (const [at, { place, nodes }] of places.entries()) {
    const mark = PLACE_MARKS[at] ?? MORE_PLACES;
    keyed.push({ mark, place });
    for (const node of nodes)
      if (!placeMarks.has(key(node.hx, node.hy))) placeMarks.set(key(node.hx, node.hy), mark);
  }
  // A node or block with units of several seats shows the lowest seat, a wild unit last.
  const unitRanks = new Map<number, number>();
  for (const unit of view.scope.script.units) {
    if (unit.kind === 'building') continue;
    const rank = unit.seat === 'wild' ? SEAT_RADIX : unit.seat;
    const at = key(unit.hx, unit.hy);
    unitRanks.set(at, Math.min(rank, unitRanks.get(at) ?? rank));
  }
  const parts = buildingParts(view, box);

  const drawnPlaces = new Set<string>();
  const blockMark = (fromHx: number, fromHy: number): string => {
    const tally: Record<NodeState, number> = { open: 0, blocked: 0, steep: 0, water: 0 };
    let unit: number | undefined;
    let place: string | undefined;
    let walls = false;
    let door = false;
    let road = false;
    let nodes = 0;
    for (let hy = fromHy; hy < fromHy + step && hy <= box.maxHy; hy++) {
      for (let hx = fromHx; hx < fromHx + step && hx <= box.maxHx; hx++) {
        nodes++;
        const at = key(hx, hy);
        place ??= placeMarks.get(at);
        const rank = unitRanks.get(at);
        if (rank !== undefined && (unit === undefined || rank < unit)) unit = rank;
        const part = parts.get(at)?.part;
        walls ||= part === 'walls';
        door ||= part === 'door';
        const state = nodeState(view, hx, hy);
        tally[state]++;
        road ||= state === 'open' && view.lattice.road(hx, hy) !== null;
      }
    }
    if (nodes === 0) return OFF_MAP;
    if (unit !== undefined && unit !== SEAT_RADIX) return unit.toString(SEAT_RADIX).toUpperCase();
    if (walls) return WALLS;
    if (door) return DOOR;
    if (place !== undefined) {
      drawnPlaces.add(place);
      return place;
    }
    const water = tally.water / nodes;
    if (step > 1 && water >= WATER_SHARE) return STATE_MARKS.water;
    if (unit === SEAT_RADIX) return WILD;
    if (road) return ROAD;
    if (step > 1 && water >= SHORE_SHARE) return SHORE;
    const most = STATE_ORDER.reduce((best, state) => (tally[state] > tally[best] ? state : best));
    return STATE_MARKS[most];
  };

  const labelWidth = String(box.minHy + (rows - 1) * step).length;
  const indent = ' '.repeat(labelWidth + 1);
  const labels: string[] = [];
  const ticks: string[] = [];
  for (let column = 0; column < columns; column += GRID_LABEL_EVERY) {
    const text = String(box.minHx + column * step);
    labels.push(text.padEnd(GRID_LABEL_EVERY));
    ticks.push('|'.padEnd(GRID_LABEL_EVERY));
  }
  const lines = [
    `grid: nodes ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}, ${columns} x ${rows} characters, ${step === 1 ? '1 node' : `${step} x ${step} nodes`} each`,
    legend(step),
    `${indent}${labels.join('').trimEnd()}`,
    `${indent}${ticks.join('').trimEnd()}`,
  ];
  for (let row = 0; row < rows; row++) {
    const hy = box.minHy + row * step;
    let text = '';
    for (let column = 0; column < columns; column++) text += blockMark(box.minHx + column * step, hy);
    lines.push(`${String(hy).padStart(labelWidth)} ${text}`);
  }
  const keyText = ({ mark, place }: (typeof keyed)[number]) =>
    `${mark} ${placeText(view, place)}${mark !== MORE_PLACES && !drawnPlaces.has(mark) ? ' (under a unit or building)' : ''}`;
  lines.push(`places: ${keyed.length === 0 ? 'none' : keyed.map(keyText).join('; ')}`);
  const buildings = [...new Set([...parts.values()].map(({ building }) => building))];
  if (buildings.length > 0) lines.push(`buildings: ${buildingsKey(view, buildings)}`);
  return lines.join('\n');
}

function buildingsKey(view: TerrainView, buildings: readonly Building[]): string {
  const shown = buildings.slice(0, MAX_KEY_BUILDINGS).map((building) => {
    const door = view.ground.start.footprint(building, building)?.door;
    const doorText = door === undefined ? '' : `, door ${nodeText(door)}`;
    return `${view.qualified(building.id)} seat ${building.seat} ${unitWhat(building)} at ${nodeText(building)}${doorText}`;
  });
  const rest = buildings.length - shown.length;
  return `${shown.join('; ')}${rest > 0 ? `; and ${rest} more` : ''}`;
}
