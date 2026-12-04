import type { ScriptDocument } from '@open-northland/map-format';
import { buildingWho, personWho } from '../../reads/thing-rows.js';
import { etagOf } from '../../script/index.js';
import { nodeText } from '../../terrain/index.js';
import type { EntityHandler, Touch } from '../handler.js';
import { labelText } from '../things.js';
import { UNIT_CREATE } from './create.js';
import { UNIT_DELETE } from './delete.js';
import { UNIT_PATCH } from './patch.js';
import { COUNT, countIn, KIND } from './value.js';

type Unit = ScriptDocument['units'][number];

export const UNIT_PREFIX = 'u';

const unitIn = (script: ScriptDocument, id: string): Unit | undefined =>
  script.units.find((unit) => unit.id === id);

/** `soldier sword_short of seat 1`, `headquarters of set viking of seat 0`, `wolf wild`: what a unit is
 *  and whose, its people named where they are not its seat's. */
export function unitWords(unit: Unit, script: ScriptDocument): string {
  const owner = unit.seat === 'wild' ? 'wild' : `of seat ${unit.seat}`;
  const seatTribe = script.seats.find((entry) => entry.seat === unit.seat)?.tribe;
  const people = (tribe: string | undefined) =>
    tribe === undefined || tribe === seatTribe ? '' : `${tribe} `;
  switch (unit.kind) {
    case 'person':
      return `${unit.noPeople === true ? 'man of no people' : `${people(unit.tribe)}${personWho(unit)}`} ${owner}`;
    case 'monster':
      return `${unit.species} ${owner}`;
    case 'building':
      return `${buildingWho(unit)} ${owner}`;
    case 'vehicle':
      return `${people(unit.tribe)}${unit.vehicleType} ${owner}`;
    case 'animal':
      return `${unit.species} ${owner}`;
    case 'signpost':
      return `signpost ${owner}`;
  }
}

const groupText = (unit: Unit, qualified: (id: string) => string): string =>
  unit.kind === 'signpost' || unit.group === undefined ? '' : ` group ${qualified(unit.group)}`;

/** The result's row of a unit or of the alike units of one create: ids, what they are, their nodes in id
 *  order, their group, and what the batch did. */
function unitRow(
  units: readonly Unit[],
  script: ScriptDocument,
  touches: readonly Touch[],
  qualified: (id: string) => string,
): string {
  const [first] = units;
  const last = units[units.length - 1];
  if (first === undefined || last === undefined) return '';
  const ids =
    units.length === 1 ? qualified(first.id) : `${qualified(first.id)}-${last.id} (${units.length})`;
  const nodes = units.map(nodeText).join(' ');
  const changes = touches.flatMap((touch) => touch.rows ?? []);
  const what = touches.some((touch) => touch.change === 'created')
    ? 'new'
    : changes.length === 0
      ? 'unchanged'
      : changes.join(', ');
  return `${ids}${labelText(first.label)} ${unitWords(first, script)} at ${nodes}${groupText(first, qualified)} | ${what}`;
}

/** The count a create's value asks for, where it is one a create takes; else one, whose create the
 *  count's own check refuses before anything stands. */
function countOf(value: Readonly<Record<string, unknown>> | undefined): number {
  if (value?.[KIND] !== 'person') return 1;
  const count = countIn(value[COUNT], []);
  return count.ok ? count.value : 1;
}

/** Units: people, buildings, vehicles and signposts stood where the editor's placement takes them,
 *  patched, moved and deleted; animals patched and deleted. */
export const UNIT_HANDLER: EntityHandler = {
  newId: (op, documents) => ({
    prefix: UNIT_PREFIX,
    taken: () => documents.script.units.map((unit) => unit.id),
    count: op.op === 'create' ? countOf(op.value) : 1,
  }),
  stored: (documents) => new Map(documents.script.units.map((unit) => [unit.id, unit])),
  etag(documents, id) {
    const unit = unitIn(documents.script, id);
    return unit === undefined ? '' : etagOf(unit);
  },
  current(documents, id) {
    const unit = unitIn(documents.script, id);
    if (unit === undefined) return '';
    const { id: _, ...rest } = unit;
    return JSON.stringify(rest);
  },
  summary(id, touches, draft, reading) {
    const unit = unitIn(draft.script, id);
    if (unit === undefined || touches.some((touch) => touch.change === 'deleted'))
      return `${reading.qualified(id)} deleted`;
    const alike = touches.flatMap((touch) => touch.alike ?? []);
    const units = [unit, ...alike.flatMap((each) => unitIn(draft.script, each) ?? [])];
    return unitRow(units, draft.script, touches, reading.qualified);
  },
  ops: { create: UNIT_CREATE, patch: UNIT_PATCH, delete: UNIT_DELETE },
};
