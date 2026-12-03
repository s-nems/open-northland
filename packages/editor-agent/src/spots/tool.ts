import { type MapNode, SEAT_MAX, type Seat } from '@open-northland/data';
import { createWalkFlood, type WalkFlood, type WalkingGround } from '@open-northland/editor/players';
import { NO_CONTINENT } from '@open-northland/map-format';
import { z } from 'zod';
import { openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { parseArgs } from '../reads/args.js';
import { answered } from '../reads/reply.js';
import { type AgentSession, bareId, type MapMemory } from '../session/index.js';
import {
  ANY_SEAT,
  type Anchor,
  AnchorArg,
  type Fitting,
  MISS_WORDS,
  MISSES,
  nodeText,
  resolveAnchor,
  type TerrainView,
  terrainView,
} from '../terrain/index.js';
import type { AgentTool } from '../tools/index.js';
import { nearestWords } from '../words/index.js';
import { type Reach, type SpotSearch, searchSpots, walksFrom } from './search.js';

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
const CONTINENT_ID = /^(?:(.+):)?c(\d+)$/;

export const FindSpotsArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  for: z
    .union([
      z.enum(['person', 'point']),
      z.strictObject({
        building: z.string(),
        level: z.number().int().min(0).optional(),
        seat: Seated.optional(),
      }),
      z.strictObject({ vehicle: z.string(), seat: Seated.optional() }),
      z.strictObject({ area: z.number().int().min(0).max(MAX_AREA_RANGE) }),
    ])
    .describe('What must fit.'),
  near: AnchorArg.describe('Where to search from.'),
  max_distance: z.number().int().min(0).max(MAX_DISTANCE).optional(),
  count: z.number().int().min(1).max(MAX_SPOT_COUNT).optional(),
  min_spacing: z
    .number()
    .int()
    .min(0)
    .max(MAX_DISTANCE)
    .optional()
    .describe('Least hexes between two spots.'),
  reachable_from: AnchorArg.optional().describe('Spots must be reachable on foot from here.'),
  same_continent_as: AnchorArg.optional(),
  avoid: z
    .array(
      z.strictObject({ near: AnchorArg, distance: z.number().int().min(0).max(MAX_DISTANCE).optional() }),
    )
    .max(MAX_AVOIDED)
    .optional()
    .describe(
      "Keep spots more than distance hexes off each; distance defaults to an area's or square's range, else 0.",
    ),
  on: z.enum(['land', 'water']).optional().describe('For "point" and area.'),
});
type Args = z.infer<typeof FindSpotsArgs>;

export const FIND_SPOTS_DESCRIPTION = [
  "The only source of nodes to write: call it for every node a place, a spawn or a target takes instead of guessing or computing one. It returns legal nodes nearest first, judged by the editor's own placement on the ground as it stands, and says why when none fits.",
  `for: "person"; "point" (any node, with on); {"building": a houseType or a house record, "level"?, "seat"?: whose people raise it, default near's seat}; {"vehicle": a vehicleType}: a ship on water, a cart on land; {"area": range}: every node within range on one side (land by default), its centre fit for a person.`,
  'near, reachable_from and each avoid entry take an anchor: "hx,hy", a place id, or {"seat": n} (its headquarters, else its first unit; the answer says which). same_continent_as takes an anchor or a continent id (c3, as get_map_overview prints).',
  `Defaults: max_distance ${DEFAULT_MAX_DISTANCE} (at most ${MAX_DISTANCE}), count ${DEFAULT_SPOT_COUNT} (at most ${MAX_SPOT_COUNT}).`,
  "The same call on the same map gives the same nodes: nearest first, then by row, then by column. Each spot gives its node, hexes from near, steps on foot with reachable_from, its continent and a building's door. A building's spots never overlap.",
  'With no spot it counts the nodes rejected per first failing requirement (avoided, other continent, off the map, water, not water, too steep, blocked, not reachable) and names the nearest node that fails only one.',
  'Example: {"for": {"building": "headquarters", "seat": 1}, "near": {"seat": 1}, "count": 3, "reachable_from": {"seat": 0}}',
].join('\n');

/** The walk flood a session keeps for the open map, its scratch reused by every search. */
const FLOOD: MapMemory<WalkFlood> = { make: createWalkFlood };

/** A walk kept for the ground it covered and where it started. */
interface KeptReach {
  readonly walking: WalkingGround;
  readonly from: MapNode;
  readonly building: Anchor['building'];
  readonly reach: Reach;
}

/** How many starts' walks a session keeps, newest first: an agent asks again from the same few seats.
 *  An agent design value; a walk over the largest map holds 4 MB. */
const KEPT_REACHES = 4;
const REACHES: MapMemory<KeptReach[]> = { make: () => [] };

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
  return {
    ok: true,
    value: {
      fitting: { kind: 'building', house: house.house, level, seat },
      text: `a ${what.building} of seat ${seat} (house ${house.house} level ${level})`,
    },
  };
}

/** The continent label `written` names: an id, or the continent of an anchor's node. */
function continentOf(
  view: TerrainView,
  written: z.infer<typeof AnchorArg>,
): Answer<{ readonly label: number; readonly text: string }> {
  const { lattice, call } = view;
  const match = typeof written === 'string' ? CONTINENT_ID.exec(written) : null;
  if (typeof written === 'string' && match !== null) {
    const bare = bareId(call.scope, written);
    if (!bare.ok) return refusal(bare.refusal.code, `same_continent_as: ${bare.refusal.message}`);
    const label = Number(match[2]);
    const highest = lattice.labels.reduce((most, each) => Math.max(most, each), NO_CONTINENT);
    if (label < 1 || label > highest)
      return refusal(
        'unknownId',
        `same_continent_as: no continent c${label}; this scope has c1 to c${highest} (get_map_overview).`,
      );
    return { ok: true, value: { label, text: view.qualified(`c${label}`) } };
  }
  const anchor = resolveAnchor(view, written, 'same_continent_as');
  if (!anchor.ok) return { ok: false, refusal: anchor.refusal };
  const { node, text } = anchor.anchor;
  const label = lattice.continent(node.hx, node.hy);
  if (label === NO_CONTINENT)
    return refusal('noContinent', `same_continent_as: ${text} lies on no continent.`);
  return { ok: true, value: { label, text: `${view.qualified(`c${label}`)}, the continent of ${text}` } };
}

/** A walk from `anchor`, which leaves the building it stands in. */
/** The walk from `anchor`, which leaves the building it stands in; kept while the ground it covered is
 *  the host's ground of the scope. */
function reachOf(view: TerrainView, anchor: Anchor, session: AgentSession): Reach {
  const { walking, start } = view.ground;
  const { building, node } = anchor;
  const kept = session.kept(REACHES);
  const found = kept.find(
    (each) =>
      each.walking === walking &&
      each.building === building &&
      each.from.hx === node.hx &&
      each.from.hy === node.hy,
  );
  if (found !== undefined) return found.reach;
  const through = new Set<number>();
  if (building !== null) {
    const footprint = start.footprint(building.house, building.level, building);
    for (const wall of [building, ...(footprint?.walls ?? [])])
      through.add(wall.hy * walking.width + wall.hx);
  }
  const reach = walksFrom(walking, session.kept(FLOOD), node, through);
  kept.unshift({ walking, from: node, building, reach });
  kept.length = Math.min(kept.length, KEPT_REACHES);
  return reach;
}

const hexesWord = (count: number): string => `${count} ${count === 1 ? 'hex' : 'hexes'}`;

function missCounts(search: SpotSearch): string {
  const rows = MISSES.filter((miss) => search.misses[miss] > 0).map(
    (miss) => `${MISS_WORDS[miss]} ${search.misses[miss]}`,
  );
  return rows.length === 0 ? 'none' : rows.join(', ');
}

function spotRows(view: TerrainView, search: SpotSearch): string[] {
  return search.spots.map((spot, at) => {
    const parts = [hexesWord(spot.hexes)];
    if (spot.walk !== null) parts.push(`${spot.walk} ${spot.walk === 1 ? 'step' : 'steps'} on foot`);
    parts.push(spot.continent === NO_CONTINENT ? 'no continent' : view.qualified(`c${spot.continent}`));
    if (spot.door !== null) parts.push(`door ${nodeText(spot.door)}`);
    return `${at + 1}. ${nodeText(spot)}  ${parts.join(', ')}`;
  });
}

/** `find_spots`: the legal nodes nearest an anchor for what must fit there, or why there are none. */
export async function findSpots(ports: AgentPorts, session: AgentSession, args: unknown): Promise<ToolReply> {
  const parsed = parseArgs(FindSpotsArgs, args);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const opened = openCall(ports, session, parsed.args.scope);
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
  const reach = from === null ? null : reachOf(view, from.anchor, session);
  const search = searchSpots(view.fit, {
    fitting: wanted.value.fitting,
    near: near.anchor.node,
    maxDistance,
    count,
    minSpacing,
    reach,
    continent: continent?.value.label ?? null,
    avoid,
  });
  const asks = [`within ${hexesWord(maxDistance)}`];
  if (from !== null) asks.push(`reachable on foot from ${from.anchor.text}`);
  if (continent !== null) asks.push(`on ${continent.value.text}`);
  if (avoid.length > 0) asks.push(`avoiding ${avoid.map((each) => each.text).join(', ')}`);
  if (minSpacing > 0) asks.push(`at least ${hexesWord(minSpacing)} apart`);
  const lines = [`Spots for ${wanted.value.text} near ${near.anchor.text}, ${asks.join(', ')}.`];
  if (search.spots.length > 0) {
    lines.push(`${search.spots.length} of ${count} asked, nearest first:`, ...spotRows(view, search));
    lines.push(`Looked at ${search.checked} nodes nearest first; rejected: ${missCounts(search)}.`);
    if (search.spots.length < count)
      lines.push(
        `Fewer than asked fit: widen max_distance (at most ${MAX_DISTANCE}), move near, or relax a requirement.`,
      );
    return answered(call, lines.join('\n'));
  }
  lines.push(
    `No spot: none of the ${search.checked} nodes within ${hexesWord(maxDistance)} fits. Rejected: ${missCounts(search)}.`,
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
  inputSchema: z.toJSONSchema(FindSpotsArgs, { io: 'input' }),
  handle: findSpots,
};
