import type { MapNode } from '@open-northland/data';
import { shownControl } from '@open-northland/editor/players';
import type {
  ActionLine,
  ConditionLine,
  Group,
  Place,
  Rule,
  ScriptDocument,
} from '@open-northland/map-format';
import { nodeText } from '../terrain/index.js';
import { type Batch, storedRules } from './batch.js';
import type { Draft } from './handler.js';
import { verdictNote } from './players/ending.js';
import { canTurnHostile, enemyStanceOp } from './players/plan/notes.js';

type Unit = ScriptDocument['units'][number];
type Line = ConditionLine | ActionLine;

/** The actions that stand something for a seat at a point. */
const SPAWNS: ReadonlySet<string> = new Set(['spawnPeople', 'spawnVehicle', 'spawnBuilding']);
/** The action that gives the people it spawns for a seat a group, in its `into`. */
const PEOPLE_SPAWN = 'spawnPeople';
const VERDICTS: ReadonlySet<string> = new Set(['winMatch', 'loseMatch']);
/** The actions that march people, by the fields naming whom and where. */
const MARCHES: Readonly<Record<string, { readonly who: string; readonly where: string }>> = {
  sendGroup: { who: 'group', where: 'destination' },
};
/** The flag of a march whose people attack nothing on the way. */
const PEACEFUL = 'peaceful';
/** How a note says where people march, by the kind of place the march names. */
const MARCH_WORDS: Readonly<Partial<Record<Place['kind'], string>>> = { point: 'to', route: 'along' };
const GONE = 'groupGone';
const ROOM = 'room';

const field = (line: Line, name: string): unknown => Reflect.get(line, name);

/** Whether `id` names a group of `kind` in `script`. */
const isGroupOf = (script: ScriptDocument, id: unknown, kind: Group['kind']): id is string =>
  typeof id === 'string' && script.groups.some((group) => group.id === id && group.kind === kind);

/** The rules of the draft the batch created or changed. */
function writtenRules(batch: Batch, draft: Draft): Rule[] {
  const stored = storedRules(batch.documents.script);
  return [...storedRules(draft.script).values()]
    .map(({ rule }) => rule)
    .filter((rule) => stored.get(rule.id)?.rule !== rule);
}

/** The units of the draft the batch created or moved. */
function writtenUnits(batch: Batch, draft: Draft): Unit[] {
  const stored = new Map(batch.documents.script.units.map((unit) => [unit.id, unit]));
  return draft.script.units.filter((unit) => {
    const held = stored.get(unit.id);
    return held === undefined || held.hx !== unit.hx || held.hy !== unit.hy;
  });
}

const sameNode = (a: MapNode, b: MapNode): boolean => a.hx === b.hx && a.hy === b.hy;

/** The nodes a unit takes: its own, and a building's footprint where the batch reads the ground. */
function unitNodes(unit: Unit, batch: Batch): readonly MapNode[] {
  const own = { hx: unit.hx, hy: unit.hy };
  if (unit.kind !== 'building' || batch.units?.ok !== true) return [own];
  const ground = batch.units.ground.start.footprint(unit, own);
  return ground === null ? [own] : [own, ...ground.kept, ...ground.walls];
}

/** A point a spawn of the scope stands people on that a unit the batch stands takes. */
function spawnOnUnitNotes(batch: Batch, draft: Draft, units: readonly Unit[]): string[] {
  if (units.length === 0) return [];
  const spawners = new Map<string, string[]>();
  for (const { rule } of storedRules(draft.script).values())
    for (const line of rule.actions) {
      const point = field(line, 'point');
      if (SPAWNS.has(line.kind) && typeof point === 'string')
        spawners.set(point, [...new Set([...(spawners.get(point) ?? []), rule.id])]);
    }
  const notes: string[] = [];
  for (const [id, rules] of spawners) {
    const point = draft.script.places.find(
      (place): place is Extract<Place, { readonly kind: 'point' }> =>
        place.id === id && place.kind === 'point',
    );
    if (point === undefined) continue;
    const taken = units.find((unit) => unitNodes(unit, batch).some((node) => sameNode(node, point)));
    if (taken === undefined) continue;
    notes.push(
      `point ${id} at ${nodeText(point)}, where ${rules.join(', ')} spawn${rules.length === 1 ? 's' : ''}, is taken by ${taken.id} (${taken.kind} at ${nodeText(taken)}), which this batch places: what spawns there lands on it. find_spots with "avoid": [{"near": "${nodeText(taken)}"}] gives a free node.`,
    );
  }
  return notes;
}

/** A wait for the buildings of a group to be gone where no building of the group stands at the
 *  start: the game holds it at once, as nothing of the group is left. */
function emptyBuildingsNotes(rule: Rule, script: ScriptDocument): string[] {
  return rule.conditions.flatMap((line) => {
    const group = field(line, 'group');
    if (line.kind !== GONE || !isGroupOf(script, group, 'buildings')) return [];
    if (script.units.some((unit) => unit.kind === 'building' && unit.group === group)) return [];
    return [
      `${rule.id} waits for the buildings of ${group} to be gone, but no building of ${group} stands at the start: the condition holds as soon as ${rule.id} is on. Put buildings in that group, or wait for something else.`,
    ];
  });
}

/** A spawn for a seat whose player the lobby chooses, which a match may leave to nobody. */
function lobbySeatNotes(rule: Rule, batch: Batch, script: ScriptDocument): string[] {
  const seats = new Set<number>();
  for (const line of rule.actions) {
    const seat = field(line, 'seat');
    if (!SPAWNS.has(line.kind) || typeof seat !== 'number') continue;
    const entry = script.seats.find((each) => each.seat === seat);
    if (entry !== undefined && shownControl(script, batch.editor.kind, entry) === ROOM) seats.add(seat);
  }
  return [...seats].map(
    (seat) =>
      `${rule.id} spawns for seat ${seat}, whose player the lobby chooses: a person, the computer, or nobody where the room leaves it out. A seat nobody plays receives nothing from a rule.`,
  );
}

/** The seats whose people are in people group `group`: those placed in it and those a spawn puts in it. */
function groupSeats(group: string, script: ScriptDocument): Set<number> {
  const seats = new Set<number>();
  for (const unit of script.units)
    if (unit.kind === 'person' && unit.group === group && typeof unit.seat === 'number') seats.add(unit.seat);
  for (const folder of script.folders)
    for (const rule of folder.rules)
      for (const line of rule.actions) {
        const seat = field(line, 'seat');
        if (line.kind === PEOPLE_SPAWN && field(line, 'into') === group && typeof seat === 'number')
          seats.add(seat);
      }
  return seats;
}

/** People sent to fight their way by a seat that can hold nobody as enemy: on the march a fighter fights
 *  only the seats his own seat holds as enemy, so he fights no seat's people or buildings. A peaceful
 *  march means to fight nobody. */
function enemylessSendNotes(rule: Rule, script: ScriptDocument): string[] {
  return rule.actions.flatMap((line) => {
    const march = MARCHES[line.kind];
    const group = march === undefined ? undefined : field(line, march.who);
    if (march === undefined || field(line, PEACEFUL) === true || !isGroupOf(script, group, 'people'))
      return [];
    const destination = field(line, march.where);
    const kind = script.places.find((each) => each.id === destination)?.kind;
    const words = kind === undefined ? undefined : MARCH_WORDS[kind];
    const where = words === undefined ? '' : ` ${words} ${String(destination)}`;
    return [...groupSeats(group, script)]
      .filter((seat) => !canTurnHostile(script, seat))
      .map((seat) => {
        const other = script.seats.find((entry) => entry.seat !== seat)?.seat ?? seat;
        return `${rule.id} sends ${group} (people of seat ${seat})${where}, but no stance, plan task or rule makes seat ${seat} an enemy of any seat. On the march people fight only seats their own seat holds as enemy, so ${group} attacks nobody there. Make one an enemy with ${enemyStanceOp(seat, other)} or a setStance line, if they should fight.`;
      });
  });
}

/** A win or a loss a rule of the batch declares beside an ending the editor wrote, unless an ending
 *  op of the batch already said so. */
function verdictNotes(rules: readonly Rule[], draft: Draft): string[] {
  const own = new Set(
    draft.script.folders
      .find((folder) => folder.id === draft.editor.ending.folder)
      ?.rules.map((rule) => rule.id),
  );
  const declaring = rules.filter(
    (rule) => !own.has(rule.id) && rule.actions.some((line) => VERDICTS.has(line.kind)),
  );
  const note = declaring.length === 0 ? null : verdictNote(draft);
  if (note === null || draft.notes.includes(note)) return [];
  return [`${declaring.map((rule) => rule.id).join(', ')}: ${note}`];
}

/**
 * The notes on a mission that cannot work as the batch leaves it, read off the rules and units the
 * batch wrote: a spawn point under a new unit, a wait for buildings that never stood, a spawn for a
 * seat the lobby may leave empty, people sent by a seat that fights nobody, a verdict beside the
 * editor's ending.
 */
export function missionNotes(batch: Batch, draft: Draft): string[] {
  const rules = writtenRules(batch, draft).filter((rule) => rule.skip !== true);
  const { script } = draft;
  return [
    ...spawnOnUnitNotes(batch, draft, writtenUnits(batch, draft)),
    ...rules.flatMap((rule) => [
      ...emptyBuildingsNotes(rule, script),
      ...lobbySeatNotes(rule, batch, script),
      ...enemylessSendNotes(rule, script),
    ]),
    ...verdictNotes(rules, draft),
  ];
}
