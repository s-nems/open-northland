import { type MapNode, SEAT_MAX, type Seat } from '@open-northland/data';
import { MIN_CONTINENT_NODES, NO_CONTINENT } from '@open-northland/map-format';
import { z } from 'zod';
import { openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { listedSchema, parseArgs } from '../reads/args.js';
import { answered } from '../reads/reply.js';
import type { AgentSession } from '../session/index.js';
import {
  ANCHOR_FORMS,
  ANY_SEAT,
  type Anchor,
  AnchorArg,
  type Fitting,
  MISS_WORDS,
  MISSES,
  nodeText,
  reachOf,
  resolveAnchor,
  type TerrainView,
  terrainView,
} from '../terrain/index.js';
import type { AgentTool } from '../tools/index.js';
import { nearestWords } from '../words/index.js';
import { type SpotSearch, searchSpots } from './search.js';

export const FIND_SPOTS_NAME = 'find_spots';

/** How far a search looks by default and at most, how many spots it gives by default and at most, the
 *  largest area it fits and the most places it avoids. Agent design values: the widest search stays
 *  well under a second on a map of 500 x 500 cells. */
export const DEFAULT_MAX_DISTANCE = 30;
export const MAX_DISTANCE = 120;
export const DEFAULT_SPOT_COUNT = 5;
export const MAX_SPOT_COUNT = 30;
export const MAX_AREA_RANGE = 20;
export const MAX_AVOIDED = 20;

const Seated = z.number().int().min(0).max(SEAT_MAX);

export const FindSpotsArgs = z.strictObject({
  scope: z.string().optional(),
  for: z.union([
    z.enum(['person', 'point']),
    z.strictObject({
      building: z.string(),
      level: z.number().int().min(0).optional(),
      seat: Seated.optional(),
    }),
    z.strictObject({ vehicle: z.string(), seat: Seated.optional() }),
    z.strictObject({ area: z.number().int().min(0).max(MAX_AREA_RANGE) }),
  ]),
  near: AnchorArg,
  max_distance: z.number().int().min(0).max(MAX_DISTANCE).optional(),
  count: z.number().int().min(1).max(MAX_SPOT_COUNT).optional(),
  min_spacing: z.number().int().min(0).max(MAX_DISTANCE).optional(),
  reachable_from: AnchorArg.optional(),
  same_continent_as: AnchorArg.optional(),
  min_body_nodes: z.number().int().min(0).optional(),
  avoid: z
    .array(
      z.strictObject({ near: AnchorArg, distance: z.number().int().min(0).max(MAX_DISTANCE).optional() }),
    )
    .max(MAX_AVOIDED)
    .optional(),
  on: z.enum(['land', 'water']).optional(),
});
type Args = z.infer<typeof FindSpotsArgs>;

export const FIND_SPOTS_DESCRIPTION = [
  "The only source of nodes to write: call it for every node a place, unit, spawn or target takes instead of guessing. Legal nodes nearest first, by the editor's own placement; the same call gives the same nodes.",
  `for: "person"; "point" (any node; on: land or water); {"building": a houseType or house record, "level"?, "seat"? (who builds, default near's)}; {"vehicle": a vehicleType} (a ship on water, a cart on land); {"area": range} (all nodes within range on land, or water with on; its centre fits a person).`,
  'An anchor (near, reachable_from, same_continent_as, avoid[].near): a node, place id, body id (c3: its centre), {"seat": n} (headquarters, else first unit) or {"between": [a, b], "at"?: 0..1, "along"?: "line"} (on the walk joining them, else the straight line). reachable_from: on foot. avoid: more than distance hexes off (default an area\'s range, else 0). min_spacing: hexes between spots. min_body_nodes: least nodes of the spot\'s continent or water body.',
  `Defaults: max_distance ${DEFAULT_MAX_DISTANCE} (at most ${MAX_DISTANCE}), count ${DEFAULT_SPOT_COUNT} (at most ${MAX_SPOT_COUNT}). A spot gives its node, hexes from near, steps from reachable_from, its body and size, and a building's door; building spots never overlap. With none it counts rejections per requirement and names the nearest node failing only one.`,
  'Example: {"for": {"building": "headquarters", "seat": 1}, "near": {"seat": 1}, "count": 3, "reachable_from": {"seat": 0}}',
].join('\n');

type Answer<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: string };

const refusal = (code: string, message: string): Answer<never> => ({
  ok: false,
  refusal: refusalLine(code, message),
});

/** What `for` asks to fit, its words, and the side of the shore it takes. */
interface Wanted {
  readonly fitting: Fitting;
  readonly text: string;
}

function wantedOf(view: TerrainView, args: Args, near: Anchor, nearSeat: Seat | undefined): Answer<Wanted> {
  const { ports } = view.call;
  const { names } = ports.content;
  const what = args.for;
  const onWater = args.on === 'water';
  if (what === 'person') {
    if (onWater) return refusal('badArgument', 'on: a person never stands on water.');
    return { ok: true, value: { fitting: { kind: 'person' }, text: 'a person' } };
  }
  if (what === 'point') {
    const on = args.on ?? null;
    return {
      ok: true,
      value: { fitting: { kind: 'point', on }, text: on === null ? 'a point' : `a point on ${on}` },
    };
  }
  if ('area' in what) {
    const on = args.on ?? 'land';
    return {
      ok: true,
      value: {
        fitting: { kind: 'area', range: what.area, on },
        text: `an area of range ${what.area} on ${on}`,
      },
    };
  }
  const seat = what.seat ?? nearSeat;
  if ('vehicle' in what) {
    if (!names.vehicles.includes(what.vehicle)) {
      const nearest = nearestWords(what.vehicle, names.vehicles).join(', ');
      return refusal('unknownName', `for.vehicle: no vehicleType "${what.vehicle}". Nearest: ${nearest}.`);
    }
    const sails = ports.placement.sails(what.vehicle);
    if (args.on !== undefined && onWater !== sails)
      return refusal(
        'badArgument',
        `on: a ${what.vehicle} ${sails ? 'sails on water' : 'drives on land'} only.`,
      );
    return {
      ok: true,
      value: {
        fitting: { kind: 'vehicle', vehicle: what.vehicle, seat: seat ?? ANY_SEAT },
        text: `a ${sails ? 'ship' : 'vehicle'} ${what.vehicle}`,
      },
    };
  }
  if (onWater) return refusal('badArgument', 'on: a building never stands on water.');
  const record = names.houses.find((house) => house.name === what.building);
  if (record !== undefined) {
    const level = what.level ?? record.levels[0] ?? 0;
    if (!record.levels.includes(level))
      return refusal(
        'badArgument',
        `for.level: house ${what.building} has levels ${record.levels.join(', ')}.`,
      );
    return {
      ok: true,
      value: {
        fitting: { kind: 'building', house: record.name, level, seat: seat ?? ANY_SEAT },
        text: `a building of house ${record.name} level ${level}`,
      },
    };
  }
  if (!names.buildings.includes(what.building)) {
    const known = [...names.buildings, ...names.houses.map((house) => house.name)];
    const nearest = nearestWords(what.building, known).join(', ');
    return refusal(
      'unknownName',
      `for.building: no houseType or house "${what.building}". Nearest: ${nearest}.`,
    );
  }
  if (seat === undefined)
    return refusal(
      'seatNeeded',
      `for.seat: pass the seat whose people raise the ${what.building}, or near {"seat": n}; ${near.text} names none.`,
    );
  const tribe = view.scope.script.seats.find((entry) => entry.seat === seat)?.tribe;
  if (tribe === undefined) return refusal('unknownSeat', `for.seat: this scope has no seat ${seat}.`);
  const house = ports.placement.houseOf(what.building, tribe);
  if (house === undefined)
    return refusal('noHouse', `for.building: people ${tribe} (seat ${seat}) raise no ${what.building}.`);
  const level = what.level ?? house.level;
  const levels = names.houses.find((each) => each.name === house.house)?.levels ?? [house.level];
  if (!levels.includes(level))
    return refusal(
      'badArgument',
      `for.level: a ${what.building} of seat ${seat} is house ${house.house}, of levels ${levels.join(', ')}.`,
    );
  return {
    ok: true,
    value: {
      fitting: { kind: 'building', house: house.house, level, seat },
      text: `a ${what.building} of seat ${seat} (house ${house.house} level ${level})`,
    },
  };
}

/** The continent label `written` names: a continent id, or the continent of an anchor's node. */
function continentOf(
  view: TerrainView,
  written: z.infer<typeof AnchorArg>,
): Answer<{ readonly label: number; readonly text: string }> {
  const anchor = resolveAnchor(view, written, 'same_continent_as');
  if (!anchor.ok) return { ok: false, refusal: anchor.refusal };
  const { node, text, continent } = anchor.anchor;
  if (continent !== undefined) return { ok: true, value: { label: continent, text } };
  const label = view.lattice.continent(node.hx, node.hy);
  if (label === NO_CONTINENT)
    return refusal('noContinent', `same_continent_as: ${text} lies on no continent.`);
  return { ok: true, value: { label, text: `${view.qualified(`c${label}`)}, the continent of ${text}` } };
}

const hexesWord = (count: number): string => `${count} ${count === 1 ? 'hex' : 'hexes'}`;

export function missCounts(search: SpotSearch): string {
  const rows = MISSES.filter((miss) => search.misses[miss] > 0).map(
    (miss) => `${MISS_WORDS[miss]} ${search.misses[miss]}`,
  );
  return rows.length === 0 ? 'none' : rows.join(', ');
}

/** `c12 (water, 28 nodes)`: the continent or water body of a node, or why it has none. */
function bodyText(view: TerrainView, label: number): string {
  const body = view.lattice.bodies().get(label);
  if (label === NO_CONTINENT || body === undefined)
    return `no body (void, or a region under ${MIN_CONTINENT_NODES} nodes)`;
  return `${view.qualified(`c${label}`)} (${body.kind}, ${body.nodes} nodes)`;
}

function spotRows(view: TerrainView, search: SpotSearch): string[] {
  return search.spots.map((spot, at) => {
    const parts = [hexesWord(spot.hexes)];
    if (spot.walk !== null) parts.push(`${spot.walk} ${spot.walk === 1 ? 'step' : 'steps'} on foot`);
    parts.push(bodyText(view, spot.continent));
    if (spot.door !== null) parts.push(`door ${nodeText(spot.door)}`);
    return `${at + 1}. ${nodeText(spot)}  ${parts.join(', ')}`;
  });
}

/** `find_spots`: the legal nodes nearest an anchor for what must fit there, or why there are none. */
export async function findSpots(ports: AgentPorts, session: AgentSession, args: unknown): Promise<ToolReply> {
  const parsed = parseArgs(FindSpotsArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const opened = openCall(ports, session, parsed.args.scope, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const refuse = (rows: readonly string[]) => answered(call, ['Nothing was read.', ...rows].join('\n'), true);
  const viewed = await terrainView(call);
  if (!viewed.ok) return refuse([viewed.refusal]);
  const { view } = viewed;
  const { args: given } = parsed;
  const refusals: string[] = [];
  const near = resolveAnchor(view, given.near, 'near');
  if (!near.ok) return refuse([near.refusal]);
  const nearSeat = typeof given.near === 'object' && 'seat' in given.near ? given.near.seat : undefined;
  const wanted = wantedOf(view, given, near.anchor, nearSeat);
  if (!wanted.ok) refusals.push(wanted.refusal);
  const from =
    given.reachable_from === undefined ? null : resolveAnchor(view, given.reachable_from, 'reachable_from');
  if (from !== null && !from.ok) refusals.push(from.refusal);
  const continent = given.same_continent_as === undefined ? null : continentOf(view, given.same_continent_as);
  if (continent !== null && !continent.ok) refusals.push(continent.refusal);
  const avoid: { readonly node: MapNode; readonly distance: number; readonly text: string }[] = [];
  for (const [at, each] of (given.avoid ?? []).entries()) {
    const anchor = resolveAnchor(view, each.near, `avoid[${at}].near`);
    if (!anchor.ok) {
      refusals.push(anchor.refusal);
      continue;
    }
    const { place } = anchor.anchor;
    const distance = each.distance ?? (place === null || place.kind === 'point' ? 0 : place.range);
    avoid.push({
      node: anchor.anchor.node,
      distance,
      text: `${anchor.anchor.text} by ${hexesWord(distance)}`,
    });
  }
  if (
    refusals.length > 0 ||
    !wanted.ok ||
    (from !== null && !from.ok) ||
    (continent !== null && !continent.ok)
  )
    return refuse(refusals);

  const maxDistance = given.max_distance ?? DEFAULT_MAX_DISTANCE;
  const count = given.count ?? DEFAULT_SPOT_COUNT;
  const minSpacing = given.min_spacing ?? 0;
  const reach = from === null ? null : reachOf(view.ground, session, from.anchor.node, from.anchor.building);
  const minBodyNodes = given.min_body_nodes ?? 0;
  const bodies = view.lattice.bodies();
  const search = searchSpots(view.fit, {
    fitting: wanted.value.fitting,
    near: near.anchor.node,
    maxDistance,
    count,
    minSpacing,
    reach,
    continent: continent?.value.label ?? null,
    ...(minBodyNodes > 0
      ? { minBody: { nodes: minBodyNodes, bodyNodes: (label: number) => bodies.get(label)?.nodes ?? 0 } }
      : {}),
    avoid,
  });
  const asks = [`within ${hexesWord(maxDistance)}`];
  if (from !== null) asks.push(`reachable on foot from ${from.anchor.text}`);
  if (continent !== null) asks.push(`on ${continent.value.text}`);
  if (minBodyNodes > 0) asks.push(`on a continent or water body of at least ${minBodyNodes} nodes`);
  if (avoid.length > 0) asks.push(`avoiding ${avoid.map((each) => each.text).join(', ')}`);
  if (minSpacing > 0) asks.push(`at least ${hexesWord(minSpacing)} apart`);
  const lines = [`Spots for ${wanted.value.text} near ${near.anchor.text}, ${asks.join(', ')}.`];
  const stopped = search.stopped
    ? [`The search stopped after ${search.checked} nodes; narrow max_distance or move near.`]
    : [];
  if (search.spots.length > 0) {
    lines.push(`${search.spots.length} of ${count} asked, nearest first:`, ...spotRows(view, search));
    lines.push(
      `Looked at ${search.checked} nodes nearest first; rejected: ${missCounts(search)}.`,
      ...stopped,
    );
    if (search.spots.length < count && !search.stopped)
      lines.push(
        `Fewer than asked fit: widen max_distance (at most ${MAX_DISTANCE}), move near, or relax a requirement.`,
      );
    return answered(call, lines.join('\n'));
  }
  lines.push(
    search.stopped
      ? `No spot among the ${search.checked} nearest nodes. Rejected: ${missCounts(search)}.`
      : `No spot: none of the ${search.checked} nodes within ${hexesWord(maxDistance)} fits. Rejected: ${missCounts(search)}.`,
    ...stopped,
  );
  const miss = search.nearestMiss;
  lines.push(
    miss === null
      ? 'No node there fails only one requirement.'
      : `Nearest miss: ${nodeText(miss)}, ${hexesWord(miss.hexes)} from near, fails only "${MISS_WORDS[miss.miss]}".`,
  );
  lines.push(
    `Try a wider max_distance (at most ${MAX_DISTANCE}), another near, or fewer requirements; read_terrain shows why nodes fail.`,
  );
  return answered(call, lines.join('\n'));
}

/** `find_spots` as a server lists it. */
export const FIND_SPOTS: AgentTool = {
  name: FIND_SPOTS_NAME,
  description: FIND_SPOTS_DESCRIPTION,
  inputSchema: listedSchema(FindSpotsArgs, ANCHOR_FORMS),
  readOnly: true,
  handle: findSpots,
};
