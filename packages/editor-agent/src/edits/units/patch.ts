import type { MapNode, Seat } from '@open-northland/data';
import {
  type BuildingHouse,
  fittedToJob,
  houseStage,
  isOwnedUnit,
  type OwnedUnit,
  pairOfUnit,
  personAs,
  setOwner,
  setUnitLabel,
  withHouse,
} from '@open-northland/editor/objects';
import { groupOf } from '@open-northland/editor/players';
import { joinGroup, leaveGroup } from '@open-northland/editor/rules';
import { type GroupId, type ScriptDocument, seatTribes, type UnitId } from '@open-northland/map-format';
import { qualifiedId } from '../../session/index.js';
import { nodeText } from '../../terrain/index.js';
import type { Batch } from '../batch.js';
import { unknownKeys } from '../envelope.js';
import type { Draft, OpHandler, OpOf, Validation } from '../handler.js';
import { type JsonPath, type Problem, problem } from '../problems.js';
import { LABEL, type LabelWrite, labelOf, valuePath } from '../things.js';
import { stageIn } from './create.js';
import { LEAVE_EMPTY_KEY, lastHeadquarters } from './delete.js';
import { type ReadyPlacing, standingOf, standNear, standOn } from './layout.js';
import { groupWritten, writeGroup, writeHeadquarters, writeReseated } from './left.js';
import {
  AT,
  BUILDING,
  contentIn,
  GROUP,
  type GroupWrite,
  groupIn,
  JOB,
  KIND,
  type Parsed,
  type Position,
  positionIn,
  SEAT,
  STAGE,
  seatIn,
  TRIBE,
  VEHICLE,
} from './value.js';

type Unit = ScriptDocument['units'][number];

const PATCH_KEYS = [AT, SEAT, GROUP, STAGE, JOB, LABEL];
/** The keys a patch refuses because a unit keeps them. */
const KEPT: ReadonlySet<string> = new Set([KIND, TRIBE, BUILDING, VEHICLE]);

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });
const keptHint = (key: string): string =>
  KEPT.has(key) ? 'A unit keeps its kind, people and type; delete it and create another. ' : '';

/** What a patch writes to a unit, each part checked where written. */
interface UnitWrite {
  readonly node: MapNode | null;
  readonly house: BuildingHouse | null;
  readonly seat: Seat | null;
  readonly job: string | null;
  readonly group: GroupWrite;
  readonly label: LabelWrite;
}

/** The look a patch raises building `unit` to: its own at a stage it has. */
function stageOf(written: unknown, unit: Unit, path: JsonPath, batch: Batch): Parsed<BuildingHouse> {
  if (unit.kind !== 'building')
    return {
      ok: false,
      problems: [problem(path, 'invalidValue', `${unit.id} is a ${unit.kind}; only a building has a stage.`)],
    };
  return stageIn(written, unit, path, batch);
}

/** The job a patch gives person `unit`, a job his people plays a person as. */
function jobIn(written: unknown, unit: Unit, path: JsonPath, batch: Batch): Parsed<string> {
  if (unit.kind !== 'person' || unit.noPeople === true) {
    const what = unit.kind === 'person' ? 'a man of no people, who takes up no trade' : `a ${unit.kind}`;
    return {
      ok: false,
      problems: [
        problem(path, 'invalidValue', `${unit.id} is ${what}; only a person of a people has a job.`),
      ],
    };
  }
  const job = contentIn(written, batch.ports.content.names.jobs, 'job', path, batch);
  if (!job.ok) return job;
  const { script } = batch.documents;
  const seatTribe = seatTribes(script)(unit.seat);
  const tribe = unit.tribe ?? seatTribe;
  const pair = { tribe: tribe ?? '', job: job.value };
  if (tribe !== undefined && personAs(unit, pair, seatTribe, batch.ports.content.people) !== undefined)
    return job;
  const message = `people ${tribe ?? 'none'} play no person as ${job.value}; search_catalogue in "job".`;
  return { ok: false, problems: [problem(path, 'contentNames.unofferedFigure', message)] };
}

/** `script` with person `id` played as job `job` of his people, without what the job may not take; the
 *  very script where he is played as it already. */
function withJob(script: ScriptDocument, id: UnitId, job: string, batch: Batch): ScriptDocument {
  const { trade, people } = batch.ports.content;
  const person = script.units.find((unit) => unit.id === id);
  if (person?.kind !== 'person') return script;
  const seatTribe = seatTribes(script)(person.seat);
  const tribe = person.tribe ?? seatTribe;
  const played = tribe === undefined ? undefined : personAs(person, { tribe, job }, seatTribe, people);
  if (played === undefined) return script;
  const fitted = fittedToJob(played, job, trade);
  return { ...script, units: script.units.map((unit) => (unit.id === id ? fitted : unit)) };
}

/** The node `position` moves `unit` to, standing where the editor's placement takes it among the
 *  batch's units; a stage alone stands it anew on its own node. */
function standAnew(
  batch: Batch,
  placing: ReadyPlacing,
  unit: OwnedUnit,
  position: Position | null,
  path: JsonPath,
): Parsed<MapNode> {
  const standing = standingOf(unit);
  if (position === null || position.kind === 'node') {
    const at = position?.node ?? unit;
    const refusal = standOn(batch, placing, standing, at, [...path, position === null ? STAGE : AT]);
    return refusal === null
      ? { ok: true, value: { hx: at.hx, hy: at.hy } }
      : { ok: false, problems: [refusal] };
  }
  const anchor = placing.anchor(position.near, position.path);
  if (!anchor.ok) return anchor;
  const nodes = standNear(
    batch,
    placing,
    standing,
    anchor.anchor,
    { maxDistance: position.maxDistance, ids: [unit.id] },
    [...path, AT],
  );
  if (!nodes.ok) return nodes;
  const [node] = nodes.value;
  return node === undefined ? { ok: false, problems: [] } : { ok: true, value: node };
}

/** `script` with what `write` changes of unit `id`, through the editor's own unit edits, and one row
 *  per change. */
function written(draft: Draft, id: UnitId, write: UnitWrite, batch: Batch): string[] {
  const rows: string[] = [];
  const before = draft.script.units.find((unit) => unit.id === id);
  if (before === undefined) throw new Error(`apply_edits: unit ${id} is gone`);
  let script = draft.script;
  if (write.node !== null || write.house !== null) {
    const node = write.node ?? before;
    const placed = { ...before, hx: node.hx, hy: node.hy };
    const moved =
      placed.kind === 'building' && write.house !== null ? withHouse(placed, write.house) : placed;
    script = { ...script, units: script.units.map((unit) => (unit.id === id ? moved : unit)) };
    if (write.node !== null && nodeText(write.node) !== nodeText(before))
      rows.push(`moved from ${nodeText(before)}`);
    if (before.kind === 'building' && write.house !== null) {
      const [was, now] = [houseStage(before), houseStage(write.house)];
      if (was !== now) rows.push(`stage ${was} -> ${now}`);
    }
  }
  if (write.seat !== null && before.seat !== write.seat) {
    script = setOwner(script, new Set([id]), write.seat);
    rows.push(`seat ${before.seat} -> ${write.seat}`);
  }
  if (write.job !== null && before.kind === 'person') {
    const { people } = batch.ports.content;
    const was = pairOfUnit(before, seatTribes(script)(before.seat), people)?.job;
    if (was !== write.job) {
      script = withJob(script, id, write.job, batch);
      rows.push(`job ${was ?? 'none'} -> ${write.job}`);
    }
  }
  if (write.label.written && write.label.label !== before.label) {
    script = setUnitLabel(script, id, write.label.label ?? '');
    rows.push(`label ${JSON.stringify(before.label ?? '')} -> ${JSON.stringify(write.label.label ?? '')}`);
  }
  draft.script = script;
  if (write.group.written) {
    const row = regroup(draft, id, write.group.group, batch);
    if (row !== null) rows.push(row);
  }
  draft.parts.add('units');
  return rows;
}

/** A note on each group that held units before the batch, still stands and holds none after it. */
export function emptiedGroupNotes(draft: Draft, batch: Batch): string[] {
  const held = new Set(batch.documents.script.units.map(groupOf));
  const holds = new Set(draft.script.units.map(groupOf));
  return draft.script.groups
    .filter((group) => held.has(group.id) && !holds.has(group.id))
    .map((group) => `${qualifiedId(batch.map, batch.scope, group.id)} has no members left.`);
}

/** Puts unit `id` of the draft into `group` (undefined for none) through the editor's group edits:
 *  `group g1 -> g2`, or null where it is in that group already. */
export function regroup(draft: Draft, id: UnitId, group: GroupId | undefined, batch: Batch): string | null {
  const qualified = (each: string) => qualifiedId(batch.map, batch.scope, each);
  const unit = draft.script.units.find((each) => each.id === id);
  const was = unit === undefined ? undefined : groupOf(unit);
  if (unit === undefined || group === was) return null;
  const edit = group === undefined ? leaveGroup(draft.script, id) : joinGroup(draft.script, id, group);
  draft.script = edit.script;
  for (const part of edit.parts) draft.parts.add(part);
  return `group ${was === undefined ? 'none' : qualified(was)} -> ${group === undefined ? 'none' : qualified(group)}`;
}

/** Registers that the patch `op` gives `unit` to seat `seat`; a seat's last headquarters goes only with
 *  the consent its deletion asks, its seat left without a start. */
function reseat(unit: Unit, seat: Seat, op: OpOf<'patch'>, batch: Batch): void {
  writeReseated(batch, unit.id);
  const { isHeadquarters } = batch.ports.content.checks;
  if (unit.kind !== 'building' || !isHeadquarters(unit)) return;
  writeHeadquarters(batch, seat);
  if (op.uses === 'leave_empty') return;
  batch.deferred.push(() => {
    if (!lastHeadquarters(unit, batch)) return [];
    const name = qualifiedId(batch.map, batch.scope, unit.id);
    const message = `${name} is the last headquarters of seat ${unit.seat}, its start; given to seat ${seat}, seat ${unit.seat} starts with the units it owns. Create its new headquarters in this batch, or write ${LEAVE_EMPTY_KEY} to give it all the same.`;
    return [problem(['ops', op.index, 'value', SEAT], 'inUse', message)];
  });
}

/** Moves a unit, raises a building to another stage of its look, gives a unit to another seat, a person
 *  another job, and writes a unit's group and label; a move stands where the editor's placement takes it. */
export const UNIT_PATCH: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const { value } = op;
    const unit = batch.documents.script.units.find((each) => each.id === id);
    if (unit === undefined) throw new Error(`apply_edits: unit ${id} was found but is not stored`);
    const problems = unknownKeys(value, PATCH_KEYS, path, keptHint);
    if (PATCH_KEYS.every((key) => value[key] === undefined))
      problems.push(problem(path, 'missingField', `A unit's patch writes ${PATCH_KEYS.join(', ')}.`));
    const label = labelOf(value, path, true);
    const group = groupIn(value[GROUP], unit.kind, [...path, GROUP], batch, true);
    const animal = (key: string): Problem =>
      problem(
        [...path, key],
        'invalidValue',
        `${unit.id} is an animal; the editor places animals as herds, and a patch writes only its group and label.`,
      );
    const at =
      value[AT] === undefined
        ? null
        : unit.kind === 'animal'
          ? animal(AT)
          : positionIn(value[AT], [...path, AT], batch);
    const seat =
      value[SEAT] === undefined
        ? null
        : unit.kind === 'animal'
          ? animal(SEAT)
          : seatIn(value[SEAT], [...path, SEAT], batch);
    const level = value[STAGE] === undefined ? null : stageOf(value[STAGE], unit, [...path, STAGE], batch);
    const job = value[JOB] === undefined ? null : jobIn(value[JOB], unit, [...path, JOB], batch);
    for (const each of [label, group, at, seat, level, job]) {
      if (each === null) continue;
      if ('code' in each) problems.push(each);
      else if (!each.ok) problems.push(...each.problems);
    }
    if (group.ok && group.value.written && groupWritten(batch, id))
      problems.push(
        problem(
          [...path, GROUP],
          'invalidValue',
          `another op of this batch writes ${unit.id}'s group too. Write each unit's group once.`,
        ),
      );
    if (problems.length > 0 || !label.ok || !group.ok) return refused(...problems);
    const position = at === null || 'code' in at || !at.ok ? null : at.value;
    const raised = level === null || !level.ok ? null : level.value;
    let node: MapNode | null = null;
    if ((position !== null || raised !== null) && isOwnedUnit(unit)) {
      const placing = batch.units;
      if (placing === undefined || !placing.ok) {
        const message = `${placing?.ok === false ? placing.unavailable : 'The host gave no ground.'} A unit moves only where the editor's placement takes it; its group and label can be patched now.`;
        return refused(problem(['ops', op.index], 'terrainUnavailable', message));
      }
      const moving: OwnedUnit = unit.kind === 'building' && raised !== null ? withHouse(unit, raised) : unit;
      const stood = standAnew(batch, placing, moving, position, path);
      if (!stood.ok) return refused(...stood.problems);
      node = position === null ? null : stood.value;
    }
    if (group.value.written) writeGroup(batch, id, group.value.group);
    const given = seat === null || 'code' in seat || !seat.ok ? null : seat.value.seat;
    if (given !== null && given !== unit.seat) reseat(unit, given, op, batch);
    const write: UnitWrite = {
      node,
      house: raised,
      seat: seat === null || 'code' in seat || !seat.ok ? null : seat.value.seat,
      job: job === null || !job.ok ? null : job.value,
      group: group.value,
      label: label.write,
    };
    return {
      ok: true,
      apply(draft) {
        const rows = written(draft, unit.id, write, batch);
        draft.touched.push({ type: 'unit', id, change: 'patched', rows });
      },
    };
  },
};
