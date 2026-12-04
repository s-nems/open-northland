import type { MapNode } from '@open-northland/data';
import {
  type BuildingHouse,
  houseOf,
  type NewOwnedUnit,
  type OwnedUnit,
  placedAs,
  setUnitLabel,
} from '@open-northland/editor/objects';
import { joinGroup } from '@open-northland/editor/rules';
import { UnitId } from '@open-northland/map-format';
import type { DisplayedContent } from '../../ports/index.js';
import { qualifiedId } from '../../session/index.js';
import { DEFAULT_MAX_DISTANCE } from '../../spots/index.js';
import { type Anchor, nodeText } from '../../terrain/index.js';
import type { Batch } from '../batch.js';
import { unknownKeys } from '../envelope.js';
import type { Draft, OpHandler, Validation } from '../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { LABEL, type LabelWrite, labelOf, valuePath } from '../things.js';
import { type ReadyPlacing, type Standing, standingOf, standNear, standOn, unitRoom } from './layout.js';
import { writeGroup, writeHeadquarters } from './left.js';
import {
  AT,
  BUILDING,
  COUNT,
  contentIn,
  countIn,
  GROUP,
  type GroupWrite,
  groupIn,
  isPlacedKind,
  JOB,
  KIND,
  type Parsed,
  PLACED_KINDS,
  type PlacedKind,
  type Position,
  positionIn,
  SEAT,
  type SeatEntry,
  STAGE,
  seatIn,
  TRIBE,
  VEHICLE,
} from './value.js';

const COMMON_KEYS = [KIND, SEAT, AT, GROUP, LABEL] as const;
/** The keys each kind takes beside the common ones. */
const KIND_KEYS: Readonly<Record<PlacedKind, readonly string[]>> = {
  person: [JOB, TRIBE, COUNT],
  building: [BUILDING, STAGE],
  vehicle: [VEHICLE, TRIBE],
  signpost: [],
};
const CREATE_KEYS = [...COMMON_KEYS, JOB, TRIBE, COUNT, BUILDING, STAGE, VEHICLE];
const KIND_TEXT = PLACED_KINDS.map((kind) => `"${kind}"`).join(', ');

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });
const isUnitId = (id: string): id is UnitId => UnitId.safeParse(id).success;

/** The unit kind a value writes, or why it names none a create stands. */
function kindIn(written: unknown, path: JsonPath): Parsed<PlacedKind> {
  if (isPlacedKind(written)) return { ok: true, value: written };
  if (written === undefined)
    return { ok: false, problems: [problem(path, 'missingField', `kind is needed: ${KIND_TEXT}.`)] };
  const herds = written === 'animal' ? ' The editor places animals as herds; a create stands none.' : '';
  return {
    ok: false,
    problems: [problem(path, 'invalidValue', `got ${sent(written)}. kind takes ${KIND_TEXT}.${herds}`)],
  };
}

/** The keys of another kind a value of `kind` writes. */
function otherKindKeys(
  value: Readonly<Record<string, unknown>>,
  kind: PlacedKind,
  path: JsonPath,
): Problem[] {
  const takes = new Set<string>([...COMMON_KEYS, ...KIND_KEYS[kind]]);
  return CREATE_KEYS.filter((key) => value[key] !== undefined && !takes.has(key)).map((key) =>
    problem(
      [...path, key],
      'invalidValue',
      `A ${kind} takes no ${key}; it takes ${[...COMMON_KEYS, ...KIND_KEYS[kind]].join(', ')}.`,
    ),
  );
}

/** The look of a building of `seat` that `value` names: the look the seat's people raise the house
 *  type `building` as, at the stage written, its first left out. */
function houseIn(
  value: Readonly<Record<string, unknown>>,
  seat: SeatEntry,
  placing: ReadyPlacing,
  path: JsonPath,
  batch: Batch,
): Parsed<BuildingHouse> {
  const { names } = batch.ports.content;
  const written = value[BUILDING];
  const at = [...path, BUILDING];
  if (written === undefined)
    return { ok: false, problems: [problem(at, 'missingField', 'building is needed: a houseType.')] };
  const named = contentIn(written, names.buildings, 'houseType', at, batch);
  if (!named.ok) return named;
  const raised = placing.houseOf(named.value, seat.tribe);
  if (raised === undefined) {
    const message = `people ${seat.tribe} (seat ${seat.seat}) raise no ${named.value}; the looks of every set are in search_catalogue "house".`;
    return { ok: false, problems: [problem(at, 'noHouse', message)] };
  }
  return stageIn(value[STAGE], raised, [...path, STAGE], batch);
}

/** `house` at the stage `written`, its first left out; refused past the look's last stage. */
export function stageIn(
  written: unknown,
  house: BuildingHouse,
  path: JsonPath,
  batch: Batch,
): Parsed<BuildingHouse> {
  const { houseType, set, variant } = house;
  const look = batch.ports.content.names.buildingLooks.find(
    (each) => each.set === set && each.houseType === houseType && each.variant === variant,
  );
  const stages = look?.stages ?? 1;
  if (written === undefined) return { ok: true, value: houseOf(house) };
  if (typeof written !== 'number' || !Number.isInteger(written) || written < 0 || written >= stages) {
    const message = `got ${sent(written)}. The look of ${houseType} in set ${set} has stages 0 to ${stages - 1}.`;
    return { ok: false, problems: [problem(path, 'contentNames.buildingStageOutOfRange', message)] };
  }
  return { ok: true, value: houseOf({ ...house, stage: written }) };
}

/** The unit a create of `kind` for `seat` stands, its id and node not yet given; its names are checked
 *  without the seat and the ground, and null stands for a unit that needs them where they are missing. */
function unitOf(
  kind: PlacedKind,
  value: Readonly<Record<string, unknown>>,
  seat: SeatEntry | null,
  placing: ReadyPlacing | null,
  path: JsonPath,
  batch: Batch,
): Parsed<NewOwnedUnit | null> {
  const { names, people } = batch.ports.content;
  const species = new Set(names.species);
  const peoples = names.tribes.filter((tribe) => !species.has(tribe));
  const tribe: Parsed<string | null> =
    value[TRIBE] === undefined
      ? { ok: true, value: seat?.tribe ?? null }
      : contentIn(value[TRIBE], peoples, 'tribe', [...path, TRIBE], batch);
  const named = (
    key: string,
    pool: readonly string[],
    shown: DisplayedContent,
    what: string,
  ): Parsed<string> =>
    value[key] === undefined
      ? { ok: false, problems: [problem([...path, key], 'missingField', `${key} is needed: ${what}.`)] }
      : contentIn(value[key], pool, shown, [...path, key], batch);
  const both = (a: Parsed<unknown>, b: Parsed<unknown>): readonly Problem[] => [
    ...(a.ok ? [] : a.problems),
    ...(b.ok ? [] : b.problems),
  ];
  switch (kind) {
    case 'person': {
      const job = named(JOB, names.jobs, 'job', 'a job name; search_catalogue in "job"');
      if (!tribe.ok || !job.ok) return { ok: false, problems: both(tribe, job) };
      if (seat === null || tribe.value === null) return { ok: true, value: null };
      const placed = placedAs({ tribe: tribe.value, job: job.value }, seat.seat, seat.tribe, people);
      if (placed !== undefined) return { ok: true, value: placed };
      const message = `people ${tribe.value} have no ${job.value}; search_catalogue in "job".`;
      return { ok: false, problems: [problem([...path, JOB], 'contentNames.unofferedFigure', message)] };
    }
    case 'vehicle': {
      const vehicle = named(VEHICLE, names.vehicles, 'vehicleType', 'a vehicleType name');
      if (!tribe.ok || !vehicle.ok) return { ok: false, problems: both(tribe, vehicle) };
      if (seat === null || tribe.value === null) return { ok: true, value: null };
      const own = tribe.value === seat.tribe;
      return {
        ok: true,
        value: { kind, seat: seat.seat, ...(own ? {} : { tribe: tribe.value }), vehicleType: vehicle.value },
      };
    }
    case 'building': {
      if (seat === null || placing === null) return { ok: true, value: null };
      const house = houseIn(value, seat, placing, path, batch);
      if (!house.ok) return house;
      return { ok: true, value: { kind, seat: seat.seat, ...house.value } };
    }
    case 'signpost':
      return { ok: true, value: seat === null ? null : { kind, seat: seat.seat } };
  }
}

/** The anchor a search for `position` starts from: a written node, or the anchor `near` names. */
function anchorOf(
  position: Position,
  placing: ReadyPlacing,
): Parsed<{ readonly anchor: Anchor; readonly maxDistance: number }> {
  if (position.kind === 'node') {
    const anchor = {
      node: position.node,
      text: `node ${nodeText(position.node)}`,
      place: null,
      building: null,
    };
    return { ok: true, value: { anchor, maxDistance: DEFAULT_MAX_DISTANCE } };
  }
  const named = placing.anchor(position.near, position.path);
  return named.ok ? { ok: true, value: { anchor: named.anchor, maxDistance: position.maxDistance } } : named;
}

/** The nodes `position` stands one of `standing` on under each of `ids`, and the anchor a search
 *  started from; a count stands round a written node as round an anchor. */
function nodesFor(
  batch: Batch,
  placing: ReadyPlacing,
  standing: Standing,
  position: Position,
  ids: readonly UnitId[],
  path: JsonPath,
): Parsed<{ readonly nodes: readonly MapNode[]; readonly anchor: Anchor | null }> {
  if (position.kind === 'node' && ids.length === 1) {
    const refusal = standOn(batch, placing, standing, position.node, path);
    return refusal === null
      ? { ok: true, value: { nodes: [position.node], anchor: null } }
      : { ok: false, problems: [refusal] };
  }
  const resolved = anchorOf(position, placing);
  if (!resolved.ok) return resolved;
  const { anchor, maxDistance } = resolved.value;
  const nodes = standNear(batch, placing, standing, anchor, { maxDistance, ids }, path);
  return nodes.ok ? { ok: true, value: { nodes: nodes.value, anchor } } : nodes;
}

/** Writes the new units: each through the editor's own edits of a unit's group and label. */
function writeUnits(draft: Draft, units: readonly OwnedUnit[], group: GroupWrite, label: LabelWrite): void {
  let script = draft.script;
  const taken = new Set(script.units.map((unit) => unit.id));
  for (const unit of units) if (taken.has(unit.id)) throw new Error(`apply_edits: unit ${unit.id} is taken`);
  script = { ...script, units: [...script.units, ...units] };
  draft.parts.add('units');
  for (const unit of units) {
    if (group.written && group.group !== undefined) {
      const edit = joinGroup(script, unit.id, group.group);
      script = edit.script;
      for (const part of edit.parts) draft.parts.add(part);
    }
    if (label.written && label.label !== undefined) script = setUnitLabel(script, unit.id, label.label);
  }
  draft.script = script;
}

/** Creates one unit, or `count` alike people, standing where the editor's placement takes them. */
export const UNIT_CREATE: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = unknownKeys(value, CREATE_KEYS, path);
    const kind = kindIn(value[KIND], [...path, KIND]);
    if (!kind.ok) return refused(...problems, ...kind.problems);
    problems.push(...otherKindKeys(value, kind.value, path));
    const seat =
      value[SEAT] === undefined
        ? {
            ok: false as const,
            problems: [
              problem([...path, SEAT], 'missingField', 'seat is needed: the seat that owns the unit.'),
            ],
          }
        : seatIn(value[SEAT], [...path, SEAT], batch);
    const position =
      value[AT] === undefined
        ? {
            ok: false as const,
            problems: [problem([...path, AT], 'missingField', 'at is needed: "hx,hy" or {"near": ...}.')],
          }
        : positionIn(value[AT], [...path, AT], batch);
    const count = countIn(kind.value === 'person' ? value[COUNT] : undefined, [...path, COUNT]);
    const label = labelOf(value, path, false);
    const group = groupIn(value[GROUP], kind.value, [...path, GROUP], batch, false);
    for (const each of [seat, position, count, label, group]) if (!each.ok) problems.push(...each.problems);
    if (count.ok) {
      const room = unitRoom(batch, count.value, ['ops', op.index]);
      if (room !== null) problems.push(room);
    }
    const placing = batch.units;
    const ready = placing?.ok === true ? placing : null;
    if (ready === null) {
      const message = `${placing?.ok === false ? placing.unavailable : 'The host gave no ground.'} A unit stands only where the editor's placement takes it; call again after other work.`;
      problems.push(problem(['ops', op.index], 'terrainUnavailable', message));
    }
    const made = unitOf(kind.value, value, seat.ok ? seat.value : null, ready, path, batch);
    if (!made.ok) problems.push(...made.problems);
    if (
      problems.length > 0 ||
      !position.ok ||
      !count.ok ||
      !label.ok ||
      !group.ok ||
      ready === null ||
      !made.ok ||
      made.value === null
    )
      return refused(...problems);
    const ids = [id, ...(batch.moreIds.get(op.index) ?? [])].filter(isUnitId);
    const [first] = ids;
    if (first === undefined || ids.length !== count.value)
      throw new Error(`apply_edits: create ${id} was allocated no unit ids`);
    // Its node comes from the placement below.
    const standing = standingOf({ ...made.value, id: first, hx: 0, hy: 0 });
    const stood = nodesFor(batch, ready, standing, position.value, ids, [...path, AT]);
    if (!stood.ok) return refused(...stood.problems);
    const { nodes, anchor } = stood.value;
    const units = nodes.map((node, at) => ({
      ...standing.unit,
      id: ids[at] ?? first,
      hx: node.hx,
      hy: node.hy,
    }));
    for (const unit of units) writeGroup(batch, unit.id, group.value.written ? group.value.group : undefined);
    const built = standing.unit;
    if (built.kind === 'building' && batch.ports.content.checks.isHeadquarters(built))
      writeHeadquarters(batch, built.seat);
    return {
      ok: true,
      apply(draft) {
        writeUnits(draft, units, group.value, label.write);
        const alike = ids.slice(1);
        draft.touched.push({
          type: 'unit',
          id: first,
          change: 'created',
          ...(alike.length === 0 ? {} : { alike }),
        });
        if (anchor === null) return;
        const name = qualifiedId(batch.map, batch.scope, first);
        const many = units.length > 1;
        draft.notes.push(
          many
            ? `${name} and the ${units.length - 1} after it stand on the nearest nodes to ${anchor.text} that take them.`
            : `${name} stands at ${nodeText(units[0] ?? anchor.node)}, the nearest node to ${anchor.text} that takes it.`,
        );
      },
    };
  },
};
