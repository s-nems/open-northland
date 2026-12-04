import { type MapNode, Seat } from '@open-northland/data';
import type { GroupKind } from '@open-northland/editor/rules';
import type { GroupId, ScriptDocument } from '@open-northland/map-format';
import { z } from 'zod';
import type { DisplayedContent } from '../../ports/index.js';
import { DEFAULT_MAX_DISTANCE, MAX_DISTANCE } from '../../spots/index.js';
import { AnchorArg, type AnchorWritten } from '../../terrain/index.js';
import type { Batch } from '../batch.js';
import { nearestNames } from '../content-names.js';
import { isRecord, unknownKeys } from '../envelope.js';
import { nodeIn } from '../places.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';

type Unit = ScriptDocument['units'][number];
export type UnitKind = Unit['kind'];
export type SeatEntry = ScriptDocument['seats'][number];

export const UNIT_TYPE = 'unit';
export const KIND = 'kind';
export const SEAT = 'seat';
export const AT = 'at';
export const COUNT = 'count';
export const TRIBE = 'tribe';
export const JOB = 'job';
export const BUILDING = 'building';
export const LEVEL = 'level';
export const VEHICLE = 'vehicle';
export const GROUP = 'group';
const NEAR = 'near';
const MAX_DISTANCE_KEY = 'max_distance';

/** The kinds a create stands; the editor places animals as herds. */
export const PLACED_KINDS = ['person', 'building', 'vehicle', 'signpost'] as const;
export type PlacedKind = (typeof PLACED_KINDS)[number];
export const isPlacedKind = (kind: unknown): kind is PlacedKind => PLACED_KINDS.some((each) => each === kind);

/** The group kind each unit kind joins; a signpost joins none. */
export const MEMBER_GROUPS: Readonly<Record<UnitKind, GroupKind | null>> = {
  person: 'people',
  building: 'buildings',
  vehicle: 'vehicles',
  animal: 'animals',
  signpost: null,
};

/** The most people one create stands. An agent design value: one search round one anchor stands a
 *  squad; more creates stand more. */
export const MAX_UNIT_COUNT = 50;

export const POSITION_TEXT =
  '"hx,hy", or {"near": "hx,hy" | a place id | {"seat": n}, "max_distance"?} for the nearest node that takes the unit';

/** Where a unit is written to stand: exactly on a node, or on the nearest node round an anchor. */
export type Position =
  | { readonly kind: 'node'; readonly node: MapNode }
  | {
      readonly kind: 'near';
      readonly near: AnchorWritten;
      readonly maxDistance: number;
      readonly path: JsonPath;
    };

export type Parsed<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly problems: readonly Problem[] };

const fail = (
  ...problems: readonly Problem[]
): { readonly ok: false; readonly problems: readonly Problem[] } => ({
  ok: false,
  problems,
});

const MaxDistance = z.number().int().min(0).max(MAX_DISTANCE);

/** The seat `written` names among the scope's seats. */
export function seatIn(written: unknown, path: JsonPath, batch: Batch): Parsed<SeatEntry> {
  const { seats } = batch.documents.script;
  const listed = seats.map((entry) => entry.seat).join(', ');
  const parsed = Seat.safeParse(written);
  const entry = parsed.success ? seats.find((each) => each.seat === parsed.data) : undefined;
  if (entry !== undefined) return { ok: true, value: entry };
  const code = parsed.success ? 'unknownSeat' : 'invalidValue';
  return fail(problem(path, code, `got ${sent(written)}. This scope has the seats ${listed}.`));
}

/** Where `written` stands a unit: a node of the map, or an anchor with how far round it to look. */
export function positionIn(written: unknown, path: JsonPath, batch: Batch): Parsed<Position> {
  if (isRecord(written) && NEAR in written) {
    const problems = unknownKeys(written, [NEAR, MAX_DISTANCE_KEY], path);
    const near = AnchorArg.safeParse(written[NEAR]);
    if (!near.success)
      problems.push(
        problem([...path, NEAR], 'invalidValue', `got ${sent(written[NEAR])}. near takes ${POSITION_TEXT}.`),
      );
    const distance = written[MAX_DISTANCE_KEY] ?? DEFAULT_MAX_DISTANCE;
    const maxDistance = MaxDistance.safeParse(distance);
    if (!maxDistance.success)
      problems.push(
        problem(
          [...path, MAX_DISTANCE_KEY],
          'invalidValue',
          `got ${sent(distance)}. max_distance takes hexes 0 to ${MAX_DISTANCE}.`,
        ),
      );
    if (problems.length > 0 || !near.success || !maxDistance.success) return fail(...problems);
    return {
      ok: true,
      value: { kind: 'near', near: near.data, maxDistance: maxDistance.data, path: [...path, NEAR] },
    };
  }
  const node = nodeIn(written, path, batch);
  if ('code' in node) {
    const refused =
      node.code === 'invalidValue'
        ? problem(path, 'invalidValue', `got ${sent(written)}. at takes ${POSITION_TEXT}.`)
        : node;
    return fail(refused);
  }
  return { ok: true, value: { kind: 'node', node } };
}

/** How many people one create stands, 1 where left out. */
export function countIn(written: unknown, kind: PlacedKind, path: JsonPath): Parsed<number> {
  if (written === undefined) return { ok: true, value: 1 };
  if (kind !== 'person')
    return fail(problem(path, 'invalidValue', `got ${sent(written)}. Only a person's create takes a count.`));
  const parsed = z.number().int().min(1).max(MAX_UNIT_COUNT).safeParse(written);
  if (parsed.success) return { ok: true, value: parsed.data };
  return fail(
    problem(path, 'invalidValue', `got ${sent(written)}. count takes 1 to ${MAX_UNIT_COUNT} people.`),
  );
}

/** A content name of `pool` written at `path`, refused with the nearest names and their English
 *  names. */
export function contentIn(
  written: unknown,
  pool: readonly string[],
  shown: DisplayedContent | undefined,
  path: JsonPath,
  batch: Batch,
): Parsed<string> {
  if (typeof written === 'string' && pool.includes(written)) return { ok: true, value: written };
  if (typeof written !== 'string')
    return fail(problem(path, 'invalidValue', `got ${sent(written)}. It takes a content name.`));
  const hint = nearestNames(batch.ports.content, shown, written, pool);
  return fail(problem(path, 'contentNames.missing', `got "${written}". ${hint}`));
}

/** What a value does to a unit's group: leaves it, or puts the unit in a group or in none. */
export type GroupWrite =
  | { readonly written: false }
  | { readonly written: true; readonly group: GroupId | undefined };

/** The group `written` puts a unit of `kind` in: a group of the kind that holds it once the batch is
 *  applied, an id or a $name; null takes it out of its group on a patch. */
export function groupIn(
  written: unknown,
  kind: UnitKind,
  path: JsonPath,
  batch: Batch,
  patching: boolean,
): Parsed<GroupWrite> {
  if (written === undefined) return { ok: true, value: { written: false } };
  if (written === null && patching) return { ok: true, value: { written: true, group: undefined } };
  const target = MEMBER_GROUPS[kind];
  if (target === null) return fail(problem(path, 'invalidValue', 'A signpost joins no group.'));
  if (typeof written !== 'string') {
    const none = patching ? ', or null for none' : '';
    return fail(
      problem(
        path,
        'invalidValue',
        `got ${sent(written)}. group takes a ${target} group id or $name${none}.`,
      ),
    );
  }
  const resolved = batch.resolve(written, target, path);
  if (!resolved.ok) return fail(resolved.problem);
  const found = batch.things(target).get(resolved.id);
  if (found !== undefined && found.kind !== undefined && found.kind !== target) {
    const message = `got "${written}", a ${found.kind} group; a ${kind} joins a ${target} group.`;
    return fail(problem(path, 'wrongKind', message));
  }
  const missing = batch.missing(resolved.id, target, path, target);
  if (missing !== null) return fail(missing);
  // A group's id is a group id of the script.
  return { ok: true, value: { written: true, group: resolved.id as GroupId } };
}
