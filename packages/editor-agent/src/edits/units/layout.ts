import type { MapNode } from '@open-northland/data';
import { houseOf, type OwnedUnit, ownedRefusal, unitsNear } from '@open-northland/editor/objects';
import {
  MAX_LONG_LIST_ENTRIES,
  NO_CONTINENT,
  type ScriptDocument,
  type UnitId,
} from '@open-northland/map-format';
import { buildingWho } from '../../reads/thing-rows.js';
import { bareId, qualifiedId } from '../../session/index.js';
import { DEFAULT_MAX_DISTANCE, MAX_DISTANCE, missCounts, type Spot, searchSpots } from '../../spots/index.js';
import {
  type Anchor,
  buildingFit,
  type FitContext,
  type Fitting,
  MISS_WORDS,
  type Miss,
  nodeMiss,
  nodeText,
} from '../../terrain/index.js';
import type { Batch } from '../batch.js';
import { type JsonPath, type Problem, problem } from '../problems.js';
import type { UnitPlacing } from './ground.js';
import { AT, type Parsed, STAGE, UNIT_TYPE } from './value.js';

type Unit = ScriptDocument['units'][number];
export type ReadyPlacing = Extract<UnitPlacing, { readonly ok: true }>;

/** A unit to stand and how its placement reads it: the shape the editor judges, the fit a search for
 *  it asks, and how a refusal names it (`a person`, `a building headquarters of set viking`). */
export interface Standing {
  readonly unit: OwnedUnit;
  readonly fitting: Fitting;
  readonly text: string;
}

/** `unit` as its placement reads it. A signpost is searched for as a person, who asks more of a node
 *  (off a door, with a way out), so every spot found takes it. */
export function standingOf(unit: OwnedUnit): Standing {
  switch (unit.kind) {
    case 'building':
      return {
        unit,
        fitting: { kind: 'building', seat: unit.seat, ...houseOf(unit) },
        text: `a ${buildingWho(unit)}`,
      };
    case 'vehicle':
      return {
        unit,
        fitting: { kind: 'vehicle', vehicle: unit.vehicleType, seat: unit.seat },
        text: `a ${unit.vehicleType}`,
      };
    case 'person':
    case 'monster':
    case 'signpost':
      return { unit, fitting: { kind: 'person' }, text: `a ${unit.kind}` };
  }
}

/**
 * The units of a batch as its ops leave them, over the scope's ground: the stored units but those the
 * batch deletes, moves or raises to another stage, whose ground is waived where the host can, and the
 * units its creates and moves stand, where they end. Each placement stands among those, so units of one
 * batch never stand on each other; the host's ground stays as it was built.
 */
interface Layout {
  readonly context: FitContext;
  readonly placed: Unit[];
}

const layouts = new WeakMap<Batch, Layout>();
/** How many units each batch's creates add so far. */
const createdOf = new WeakMap<Batch, number>();
/** How many searches of each batch found fewer nodes than asked; each looked over its whole radius. */
const missedOf = new WeakMap<Batch, number>();

/** The most units one batch stands. An agent design value: a scenario's squads and buildings fit in a
 *  few batches, and each unit's search reads the units the batch stood before it. */
export const MAX_BATCH_UNITS = 500;
/** The most searches of one batch that find no node, each over its whole radius, before the batch's
 *  later placements are refused unsearched. An agent design value: one failed placement says what to
 *  change, and the same mistake repeated says nothing more. */
const MAX_MISSED_SEARCHES = 8;

/** Whether `batch` may search again: fewer of its searches than {@link MAX_MISSED_SEARCHES} missed. */
const searches = (batch: Batch): boolean => (missedOf.get(batch) ?? 0) < MAX_MISSED_SEARCHES;
const missed = (batch: Batch): void => {
  missedOf.set(batch, (missedOf.get(batch) ?? 0) + 1);
};
const UNSEARCHED = `${MAX_MISSED_SEARCHES} placements of this batch found no node already; fix those, then send this one again.`;

/** The stored units the batch's ops take off their nodes: deleted, moved, or raised to another stage. */
function leavingIds(batch: Batch): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const op of batch.ops) {
    if (op === null || op.type !== UNIT_TYPE) continue;
    const leaves =
      op.op === 'delete' ||
      (op.op === 'patch' && (op.value[AT] !== undefined || op.value[STAGE] !== undefined));
    if (!leaves) continue;
    const bare = bareId(batch.scope, op.id);
    if (bare.ok) ids.add(bare.id);
  }
  return ids;
}

function layoutOf(batch: Batch, placing: ReadyPlacing): Layout {
  const known = layouts.get(batch);
  if (known !== undefined) return known;
  const leaving = leavingIds(batch);
  const units = batch.documents.script.units;
  const left = units.filter((unit) => leaving.has(unit.id));
  const staying = left.length === 0 ? units : units.filter((unit) => !leaving.has(unit.id));
  const near = unitsNear(staying);
  const placed: Unit[] = [];
  // The placed units by square, made again once more stand: a search reads them at every node it tries.
  let placedNear = unitsNear(placed);
  let indexed = 0;
  const nearPlaced = (at: MapNode): readonly Unit[] => {
    if (indexed !== placed.length) {
      placedNear = unitsNear(placed);
      indexed = placed.length;
    }
    return placedNear(at);
  };
  const start =
    left.length === 0 ? placing.ground.start : (placing.ground.without?.(left) ?? placing.ground.start);
  const layout: Layout = {
    context: {
      ground: { ...placing.ground, start },
      lattice: placing.lattice,
      owned: {
        ground: start,
        start: null,
        sails: placing.sails,
        near: (at) => (placed.length === 0 ? near(at) : [...near(at), ...nearPlaced(at)]),
      },
    },
    placed,
  };
  layouts.set(batch, layout);
  return layout;
}

/** Why `count` more units do not fit the scope's list of units, or one batch. */
export function unitRoom(batch: Batch, count: number, path: JsonPath): Problem | null {
  const created = (createdOf.get(batch) ?? 0) + count;
  createdOf.set(batch, created);
  if (created > MAX_BATCH_UNITS) {
    const message = `the batch stands ${created} units with this op. A call stands at most ${MAX_BATCH_UNITS}: send the rest in another call.`;
    return problem(path, 'tooManyUnits', message);
  }
  if (batch.documents.script.units.length + created <= MAX_LONG_LIST_ENTRIES) return null;
  return problem(path, 'listFull', `The scope holds ${MAX_LONG_LIST_ENTRIES} units, as many as it takes.`);
}

/** Why `standing` may not stand on `at`, the cheap reasons of its ground first. */
function missAt(context: FitContext, fitting: Fitting, at: MapNode): Miss | null {
  if (!context.lattice.onMap(at.hx, at.hy)) return 'edge';
  if (fitting.kind !== 'building') return nodeMiss(context, fitting, at);
  const fit = buildingFit(context, fitting, at);
  return fit.fits ? null : fit.miss;
}

const spotText = (spot: Spot): string =>
  spot.door === null ? nodeText(spot) : `${nodeText(spot)} (door ${nodeText(spot.door)})`;

/** The nearest spots of `fitting` round `near`, nearest first, on `continent` where given. */
function spotsNear(
  layout: Layout,
  fitting: Fitting,
  near: MapNode,
  maxDistance: number,
  count: number,
  continent: number | null,
) {
  return searchSpots(layout.context, {
    fitting,
    near,
    maxDistance,
    count,
    minSpacing: 0,
    reach: null,
    continent,
    avoid: [],
  });
}

/**
 * Stands `standing` exactly on `at` among the batch's units, as the editor's placement takes it: its
 * ground, the units near it and, for a building, its walls, margin, door and the way out of the people
 * round it. A refusal names why and the nearest node that takes it.
 */
export function standOn(
  batch: Batch,
  placing: ReadyPlacing,
  standing: Standing,
  at: MapNode,
  path: JsonPath,
): Problem | null {
  const layout = layoutOf(batch, placing);
  const unit: OwnedUnit = { ...standing.unit, hx: at.hx, hy: at.hy };
  const miss = missAt(layout.context, standing.fitting, at);
  const refusal = miss === 'edge' ? null : ownedRefusal(unit, null, layout.context.owned);
  if (miss === null && refusal === null) {
    layout.placed.push(unit);
    return null;
  }
  const by =
    refusal?.by === undefined
      ? ''
      : `: ${qualifiedId(batch.map, batch.scope, refusal.by.id)} stands in its way`;
  const why = `${MISS_WORDS[miss ?? 'blocked']}${by}`;
  const search = searches(batch)
    ? spotsNear(layout, standing.fitting, at, DEFAULT_MAX_DISTANCE, 1, null)
    : null;
  const [spot] = search?.spots ?? [];
  if (search !== null && spot === undefined) missed(batch);
  const nearest =
    search === null
      ? 'find_spots gives nodes that take it.'
      : spot === undefined
        ? `No node within ${DEFAULT_MAX_DISTANCE} hexes takes it; find_spots looks further.`
        : `Nearest node that takes it: ${spotText(spot)}; find_spots gives more.`;
  return problem(
    path,
    'cannotStand',
    `got "${nodeText(at)}": ${standing.text} may not stand there (${why}). ${nearest}`,
  );
}

/**
 * Stands one of `standing` under each of `ids` on the nearest nodes round `anchor` that take them among
 * the batch's units, nearest first, then by row and column: the same nodes on every call. A unit that
 * walks stays on the anchor's continent. Refused when fewer nodes within `maxDistance` take them.
 */
export function standNear(
  batch: Batch,
  placing: ReadyPlacing,
  standing: Standing,
  anchor: Anchor,
  { maxDistance, ids }: { readonly maxDistance: number; readonly ids: readonly UnitId[] },
  path: JsonPath,
): Parsed<readonly MapNode[]> {
  const count = ids.length;
  if (!searches(batch)) return { ok: false, problems: [problem(path, 'notSearched', UNSEARCHED)] };
  const layout = layoutOf(batch, placing);
  const { fitting } = standing;
  const sails = fitting.kind === 'vehicle' && placing.sails(fitting.vehicle);
  const label = sails ? NO_CONTINENT : placing.lattice.continent(anchor.node.hx, anchor.node.hy);
  const continent = label === NO_CONTINENT ? null : label;
  const search = spotsNear(layout, fitting, anchor.node, maxDistance, count, continent);
  if (search.spots.length < count) {
    missed(batch);
    const on = continent === null ? '' : ' on its continent';
    const found = count === 1 ? 'No node takes' : `Only ${search.spots.length} of ${count} nodes take`;
    const message = `${found} ${standing.text} within ${maxDistance} hexes of ${anchor.text}${on} (rejected: ${missCounts(search)}). Widen max_distance (at most ${MAX_DISTANCE}), use another near, or ask find_spots.`;
    return { ok: false, problems: [problem(path, 'noSpot', message)] };
  }
  const nodes = search.spots.map(({ hx, hy }) => ({ hx, hy }));
  for (const [at, node] of nodes.entries())
    layout.placed.push({ ...standing.unit, id: ids[at] ?? standing.unit.id, hx: node.hx, hy: node.hy });
  return { ok: true, value: nodes };
}
