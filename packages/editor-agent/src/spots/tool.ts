import { type MapNode, SEAT_MAX, type Seat } from '@open-northland/data';
import { type BuildingHouse, houseOf } from '@open-northland/editor/objects';
import {
  FIRST_BUILDING_STAGE,
  MIN_CONTINENT_NODES,
  NO_CONTINENT,
  type Place,
} from '@open-northland/map-format';
import { z } from 'zod';
import { openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import { type AgentPorts, OBJECT_KINDS, type ObjectKind } from '../ports/index.js';
import { listedSchema, parseArgs } from '../reads/args.js';
import { answered } from '../reads/reply.js';
import { buildingWho } from '../reads/thing-rows.js';
import type { AgentSession } from '../session/index.js';
import {
  ANCHOR_FORMS,
  ANY_SEAT,
  type Anchor,
  AnchorArg,
  BLOCK_WORDS,
  blockCounts,
  DEFAULT_DENSITY_HEXES,
  type DensityField,
  densityField,
  type Fitting,
  MAX_DENSITY_HEXES,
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
import { coveringText, type WatchedPlace, watchedPlaces } from './covering.js';
import { MAX_SEARCH_HEXES, type SpotSearch, searchSpots } from './search.js';

export const FIND_SPOTS_NAME = 'find_spots';

/** How far a search looks by default and at most, how many spots it gives by default and at most, the
 *  largest area it fits and the most places it avoids. Agent design values but the widest search, which
 *  the nodes a search looks at bound, so it stays well under a second on a map of 500 x 500 cells. */
export const DEFAULT_MAX_DISTANCE = 30;
export const MAX_DISTANCE = MAX_SEARCH_HEXES;
export const DEFAULT_SPOT_COUNT = 5;
export const MAX_SPOT_COUNT = 30;
export const MAX_AREA_RANGE = 20;
export const MAX_AVOIDED = 20;
/** The share of the nodes round a spot that anchor the objects `among` asks for, by default. An agent
 *  design value: a tree anchors one node and keeps its neighbours, so a dense wood reaches about 25%. */
export const DEFAULT_MIN_DENSITY = 0.2;
const PERCENT = 100;

const Seated = z.number().int().min(0).max(SEAT_MAX);

/** What a spot must take: a person, any node, a building, a vehicle or an area. */
const SpotFor = z.union(
  [
    z.enum(['person', 'point']),
    z.strictObject({
      building: z.string(),
      set: z.string().optional(),
      variant: z.string().optional(),
      stage: z.number().int().min(0).optional(),
      seat: Seated.optional(),
    }),
    z.strictObject({ vehicle: z.string(), seat: Seated.optional() }),
    z.strictObject({ area: z.number().int().min(0).max(MAX_AREA_RANGE) }),
  ],
  {
    error:
      'for is "person", "point", {"building": type, "set"?, "variant"?, "stage"?, "seat"?}, {"vehicle": type, "seat"?} or {"area": range}',
  },
);

/** A place to keep spots away from: round an anchor, or the areas some plan defends. */
const Avoided = z.union(
  [
    z.strictObject({ near: AnchorArg, distance: z.number().int().min(0).max(MAX_DISTANCE).optional() }),
    z.strictObject({
      defended_by: z.union([Seated, z.literal('others')], { error: 'defended_by is a seat or "others"' }),
    }),
  ],
  { error: 'an avoid entry is {"near": anchor, "distance"?: hexes} or {"defended_by": seat | "others"}' },
);

/** The objects spots stand among, as for a forest. */
const Among = z.strictObject({
  objects: z.enum(OBJECT_KINDS),
  min_density: z.number().min(0).max(1).optional(),
  within: z.number().int().min(1).max(MAX_DENSITY_HEXES).optional(),
});

/** How a client lists the arguments whose union the description's forms say shorter. */
const SPOT_FORMS: ReadonlyMap<z.ZodType, Record<string, unknown>> = new Map([
  ...ANCHOR_FORMS,
  [SpotFor, { description: 'what fits: "person", "point" or an object' }],
  [Avoided, { type: 'object', description: '{"near", "distance"?} or {"defended_by": seat | "others"}' }],
  [Among, { type: 'object', description: '{"objects": "tree" or another kind, "min_density"?, "within"?}' }],
]);

export const FindSpotsArgs = z.strictObject({
  scope: z.string().optional(),
  for: SpotFor,
  near: AnchorArg,
  max_distance: z.number().int().min(0).max(MAX_DISTANCE).optional(),
  count: z.number().int().min(1).max(MAX_SPOT_COUNT).optional(),
  min_spacing: z.number().int().min(0).max(MAX_DISTANCE).optional(),
  reachable_from: AnchorArg.optional(),
  same_continent_as: AnchorArg.optional(),
  min_body_nodes: z.number().int().min(0).optional(),
  avoid: z.array(Avoided).max(MAX_AVOIDED).optional(),
  on: z.enum(['land', 'water']).optional(),
  among: Among.optional(),
});
type Args = z.infer<typeof FindSpotsArgs>;

export const FIND_SPOTS_DESCRIPTION = [
  "The only source of nodes to write: call it for every node a place, unit, spawn or target takes. It gives legal nodes nearest an anchor, by the editor's own placement.",
  'for: "person", "point", {"building": type}, {"vehicle": type} or {"area": range}; near: a node, place or body id, {"seat": n} or {"between": [a, b]}.',
  'Example: {"for": {"building": "headquarters", "seat": 1}, "near": {"seat": 1}, "count": 3, "reachable_from": {"seat": 0}}',
  'More: search_catalogue concepts "spots" and "anchors".',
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
  if (!names.buildings.includes(what.building)) {
    const nearest = nearestWords(what.building, names.buildings).join(', ');
    return refusal('unknownName', `for.building: no houseType "${what.building}". Nearest: ${nearest}.`);
  }
  /** The look `house` at the written stage, or why it has none. */
  const staged = (house: BuildingHouse, whose: string) => {
    const look = names.buildingLooks.find(
      (each) =>
        each.set === house.set && each.houseType === house.houseType && each.variant === house.variant,
    );
    const stage = what.stage ?? FIRST_BUILDING_STAGE;
    if (look === undefined || stage >= look.stages)
      return refusal(
        'badArgument',
        look === undefined
          ? `for.set: set ${house.set} has no look of ${house.houseType}${house.variant === undefined ? '' : ` variant ${house.variant}`}; search_catalogue in "house" lists the looks.`
          : `for.stage: ${whose} of set ${house.set} has stages 0-${look.stages - 1}.`,
      );
    const fitted = houseOf({ ...house, stage });
    return {
      ok: true as const,
      value: {
        fitting: { kind: 'building' as const, seat: seat ?? ANY_SEAT, ...fitted },
        text: `${whose} (${buildingWho(fitted)})`,
      },
    };
  };
  if (what.set !== undefined) {
    const house = { houseType: what.building, set: what.set, variant: what.variant };
    return staged(house, `a ${what.building}`);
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
  return staged(house, `a ${what.building} of seat ${seat}`);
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

/** `water 12, blocked 40 (trees 30, a unit standing there 10)`: the rejections by requirement, what
 *  blocks named where the host names it. */
export function missCounts(search: SpotSearch): string {
  const rows = MISSES.filter((miss) => search.misses[miss] > 0).map((miss) => {
    const named = miss === 'blocked' && search.blocks.size > 0 ? ` (${blockCounts(search.blocks)})` : '';
    return `${MISS_WORDS[miss]} ${search.misses[miss]}${named}`;
  });
  return rows.length === 0 ? 'none' : rows.join(', ');
}

/** `A headquarters takes 128 nodes, 83 under its walls: ...`: why one taken node fails a whole building,
 *  null for anything but a building with a footprint. */
function footprintText(view: TerrainView, wanted: Wanted, near: MapNode): string | null {
  const { fitting } = wanted;
  if (fitting.kind !== 'building') return null;
  const footprint = view.ground.start.footprint(fitting, near);
  if (footprint === null) return null;
  return `It takes ${footprint.kept.length} nodes, ${footprint.walls.length} under its walls: a node is rejected when any of them is taken or its ground takes no building, counted under the first such node.`;
}

/** What `among` asks of each spot: its density field, the fewest objects, and its words. */
interface AmongSearch {
  readonly field: DensityField;
  readonly min: number;
  readonly words: string;
  readonly text: string;
}

function amongOf(
  view: TerrainView,
  kindOf: (name: string) => ObjectKind | undefined,
  among: NonNullable<Args['among']>,
  near: MapNode,
  maxDistance: number,
): AmongSearch {
  const within = among.within ?? DEFAULT_DENSITY_HEXES;
  const share = among.min_density ?? DEFAULT_MIN_DENSITY;
  const box = {
    minHx: Math.max(0, near.hx - maxDistance),
    maxHx: Math.min(view.lattice.nodeWidth - 1, near.hx + maxDistance),
    minHy: Math.max(0, near.hy - maxDistance),
    maxHy: Math.min(view.lattice.nodeHeight - 1, near.hy + maxDistance),
  };
  const field = densityField(view.lattice, kindOf, among.objects, box, within);
  const min = Math.ceil(share * field.disc);
  const words = BLOCK_WORDS[among.objects];
  return {
    field,
    min,
    words,
    text: `among ${words}: at least ${min} of the ${field.disc} nodes within ${hexesWord(within)} anchor one (${Math.round(share * PERCENT)}%)`,
  };
}

/** `c12 (water, 28 nodes)`: the continent or water body of a node, or why it has none. */
function bodyText(view: TerrainView, label: number): string {
  const body = view.lattice.bodies().get(label);
  if (label === NO_CONTINENT || body === undefined)
    return `no body (void, or a region under ${MIN_CONTINENT_NODES} nodes)`;
  return `${view.qualified(`c${label}`)} (${body.kind}, ${body.nodes} nodes)`;
}

function spotRows(
  view: TerrainView,
  search: SpotSearch,
  among: AmongSearch | null,
  watched: readonly WatchedPlace[],
): string[] {
  return search.spots.map((spot, at) => {
    const parts = [hexesWord(spot.hexes)];
    if (among !== null && spot.among !== null)
      parts.push(`${among.words} ${spot.among} of ${among.field.disc} nodes round it`);
    if (spot.walk !== null) parts.push(`${spot.walk} ${spot.walk === 1 ? 'step' : 'steps'} on foot`);
    parts.push(bodyText(view, spot.continent));
    if (spot.door !== null) parts.push(`door ${nodeText(spot.door)}`);
    const covering = coveringText(watched, spot.hx, spot.hy);
    if (covering !== null) parts.push(covering);
    return `${at + 1}. ${nodeText(spot)}  ${parts.join(', ')}`;
  });
}

/** `find_spots`: the legal nodes nearest an anchor for what must fit there, or why there are none. */
export async function findSpots(ports: AgentPorts, session: AgentSession, args: unknown): Promise<ToolReply> {
  const parsed = parseArgs(FindSpotsArgs, args, ['spots', 'anchors']);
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
  /** The seat a search is for, whose own plan "others" leaves out: the one `for` or near names. */
  const forSeat = typeof given.for === 'object' && 'seat' in given.for ? given.for.seat : undefined;
  const searchingSeat = forSeat ?? nearSeat ?? null;
  const wanted = wantedOf(view, given, near.anchor, nearSeat);
  if (!wanted.ok) refusals.push(wanted.refusal);
  const from =
    given.reachable_from === undefined ? null : resolveAnchor(view, given.reachable_from, 'reachable_from');
  if (from !== null && !from.ok) refusals.push(from.refusal);
  const continent = given.same_continent_as === undefined ? null : continentOf(view, given.same_continent_as);
  if (continent !== null && !continent.ok) refusals.push(continent.refusal);
  const avoid: { readonly nodes: readonly MapNode[]; readonly distance: number; readonly text: string }[] =
    [];
  const avoidedSquares: { readonly place: Place; readonly text: string }[] = [];
  const watched = watchedPlaces(view);
  const defended: { seats: Seat[] | 'others'; text: string }[] = [];
  for (const [at, each] of (given.avoid ?? []).entries()) {
    if ('defended_by' in each) {
      defended.push(
        each.defended_by === 'others'
          ? {
              seats: 'others',
              text:
                searchingSeat === null
                  ? 'areas any plan defends (the search names no seat)'
                  : `areas a plan of a seat but ${searchingSeat} defends`,
            }
          : { seats: [each.defended_by], text: `areas seat ${each.defended_by}'s plan defends` },
      );
      continue;
    }
    const anchor = resolveAnchor(view, each.near, `avoid[${at}].near`);
    if (!anchor.ok) {
      refusals.push(anchor.refusal);
      continue;
    }
    const { place } = anchor.anchor;
    // A square's corners lie farther from its centre than its range in hexes.
    if (each.distance === undefined && place?.kind === 'square') {
      avoidedSquares.push({ place, text: `${anchor.anchor.text} whole` });
      continue;
    }
    // A route is avoided round each of its nodes.
    if (place?.kind === 'route') {
      const distance = each.distance ?? 0;
      const text = `each node of ${anchor.anchor.text} by ${hexesWord(distance)}`;
      avoid.push({ nodes: place.nodes, distance, text });
      continue;
    }
    const distance = each.distance ?? (place === null || place.kind === 'point' ? 0 : place.range);
    avoid.push({
      nodes: [anchor.anchor.node],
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

  const kindOf = ports.content.objectKind;
  if (given.among !== undefined && kindOf === undefined)
    return refuse([refusalLine('unavailable', 'among: this host does not tell what kind each object is.')]);
  const defends = (seats: Seat[] | 'others', { defendedBy }: WatchedPlace) =>
    defendedBy.some((seat) => (seats === 'others' ? seat !== searchingSeat : seats.includes(seat)));
  const avoidPlaces = [
    ...avoidedSquares.map(({ place }) => place),
    ...watched.filter((each) => defended.some(({ seats }) => defends(seats, each))).map(({ place }) => place),
  ];
  const maxDistance = given.max_distance ?? DEFAULT_MAX_DISTANCE;
  const count = given.count ?? DEFAULT_SPOT_COUNT;
  const minSpacing = given.min_spacing ?? 0;
  const reach = from === null ? null : reachOf(view.ground, session, from.anchor.node, from.anchor.building);
  const minBodyNodes = given.min_body_nodes ?? 0;
  const bodies = view.lattice.bodies();
  const among =
    given.among === undefined || kindOf === undefined
      ? null
      : amongOf(view, kindOf, given.among, near.anchor.node, maxDistance);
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
    avoid: avoid.flatMap(({ nodes, distance }) => nodes.map((node) => ({ node, distance }))),
    ...(avoidPlaces.length === 0 ? {} : { avoidPlaces }),
    ...(among === null ? {} : { among: { field: among.field, min: among.min } }),
  });
  const asks = [`within ${hexesWord(maxDistance)}`];
  if (from !== null) asks.push(`reachable on foot from ${from.anchor.text}`);
  if (continent !== null) asks.push(`on ${continent.value.text}`);
  if (minBodyNodes > 0) asks.push(`on a continent or water body of at least ${minBodyNodes} nodes`);
  const avoided = [
    ...avoid.map((each) => each.text),
    ...avoidedSquares.map((each) => each.text),
    ...defended.map(({ seats, text }) => {
      const count = watched.filter((each) => defends(seats, each)).length;
      return `${text} (${count === 1 ? '1 place' : `${count} places`})`;
    }),
  ];
  if (avoided.length > 0) asks.push(`avoiding ${avoided.join(', ')}`);
  if (minSpacing > 0) asks.push(`at least ${hexesWord(minSpacing)} apart`);
  if (among !== null) asks.push(among.text);
  const lines = [`Spots for ${wanted.value.text} near ${near.anchor.text}, ${asks.join(', ')}.`];
  const shut = search.misses.blocked + search.misses.noBuild > 0;
  const footprint = shut ? footprintText(view, wanted.value, near.anchor.node) : null;
  const why = footprint === null ? [] : [footprint];
  const wider =
    maxDistance < MAX_DISTANCE
      ? `widen max_distance (at most ${MAX_DISTANCE}), move near`
      : `move near (max_distance is at its widest; {"between": [a, b]} names a node between two)`;
  if (search.spots.length > 0) {
    lines.push(
      `${search.spots.length} of ${count} asked, nearest first:`,
      ...spotRows(view, search, among, watched),
    );
    lines.push(`Looked at ${search.checked} nodes nearest first; rejected: ${missCounts(search)}.`, ...why);
    if (search.spots.length < count) lines.push(`Fewer than asked fit: ${wider}, or relax a requirement.`);
    return answered(call, lines.join('\n'));
  }
  lines.push(
    `No spot: none of the ${search.checked} nodes within ${hexesWord(maxDistance)} fits. Rejected: ${missCounts(search)}.`,
    ...why,
  );
  const miss = search.nearestMiss;
  lines.push(
    miss === null
      ? 'No node there fails only one requirement.'
      : `Nearest miss: ${nodeText(miss)}, ${hexesWord(miss.hexes)} from near, where every other requirement holds: it fails "${MISS_WORDS[miss.miss]}", the first reason found there.`,
  );
  lines.push(`Try: ${wider}, or drop a requirement; read_terrain shows why nodes fail.`);
  return answered(call, lines.join('\n'));
}

/** `find_spots` as a server lists it. */
export const FIND_SPOTS: AgentTool = {
  name: FIND_SPOTS_NAME,
  description: FIND_SPOTS_DESCRIPTION,
  inputSchema: listedSchema(FindSpotsArgs, SPOT_FORMS),
  readOnly: true,
  handle: findSpots,
};
