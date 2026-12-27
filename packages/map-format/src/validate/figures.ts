import type { Figure } from '@open-northland/data';
import type { ComputerSeat } from '../script/computer.js';
import type { Ban, Paper, ScriptDocument, Unit } from '../script/document.js';
import type { LineField } from '../script/line-table.js';
import { SEAT_VALUES } from '../script/line-values.js';
import { type FieldHolder, storedIn } from '../script/lines.js';
import { THIS_SEAT } from '../script/seats.js';
import type { FindingPath } from './findings.js';
import { forEachRuleLine } from './lines.js';

/** One person or monster a script document names, and where its names stand. */
export interface ScriptFigure {
  readonly figure: Figure;
  /** The path of what holds the figure's profession or species. */
  readonly path: FindingPath;
  /** Where the figure's tribe stands, or would. */
  readonly tribePath: FindingPath;
  readonly weaponPath: FindingPath;
  /** The seat whose people a figure that names none is of, a seat that is no player's by its named
   *  form; undefined where the place names none or leaves it unfilled. */
  readonly seat: number | string | undefined;
  /** Whether it is an identity, which names a person of whatever people. */
  readonly ofAnyPeople: boolean;
  /** Whether a hero here names his people though it is his seat's. */
  readonly heroNamesPeople: boolean;
  /** Whether the seat is one of those the rule runs for, where a people named is one seat's own and
   *  another's foreign, so it may stand. */
  readonly ofRuleSeat?: true;
}

/** The seat an identity is of: none. */
const ANY_PEOPLE = Symbol('any people');

const figureAt = (
  figure: Figure,
  path: FindingPath,
  seat: ScriptFigure['seat'] | typeof ANY_PEOPLE,
  heroNamesPeople: boolean,
): ScriptFigure => ({
  figure,
  path,
  tribePath: [...path, 'tribe'],
  weaponPath: [...path, 'weapon'],
  seat: seat === ANY_PEOPLE ? undefined : seat,
  ofAnyPeople: seat === ANY_PEOPLE,
  heroNamesPeople,
});

/** The figure a unit is; none for a man of no people and for what is no person or monster. */
export function unitFigure(unit: Unit, path: FindingPath): ScriptFigure | undefined {
  if (unit.kind === 'monster') return figureAt({ species: unit.species }, path, unit.seat, false);
  if (unit.kind !== 'person' || unit.noPeople === true) return undefined;
  const { tribe, profession, hero, stage, sex, equipment } = unit;
  return {
    ...figureAt({ tribe, profession, hero, stage, sex, weapon: equipment?.weapon }, path, unit.seat, true),
    weaponPath: [...path, 'equipment', 'weapon'],
  };
}

/** The seats a line of `fields` is of: its seat, each of `players` for the seat its rule runs for,
 *  or one undefined seat where the line names none or leaves it unfilled. */
export function lineSeats(
  line: FieldHolder,
  fields: readonly LineField[],
  players: readonly number[] | undefined,
): readonly ScriptFigure['seat'][] {
  const seatField = fields.find((field) => SEAT_VALUES.has(field.value));
  const seat = seatField === undefined ? undefined : storedIn(line, seatField);
  if (seat === THIS_SEAT) return players ?? [undefined];
  return [typeof seat === 'number' || typeof seat === 'string' ? seat : undefined];
}

/** Whether a line of `fields` is of the seat its rule runs for. */
export function ofRuleSeat(line: FieldHolder, fields: readonly LineField[]): boolean {
  const seatField = fields.find((field) => SEAT_VALUES.has(field.value));
  return seatField !== undefined && storedIn(line, seatField) === THIS_SEAT;
}

/** The figures and identities a line of `fields` holds, a figure of the seat its rule runs for once
 *  for each of `players`; an unfilled field holds none. */
export function lineFigures(
  line: FieldHolder,
  fields: readonly LineField[],
  path: FindingPath,
  players: readonly number[] | undefined,
): ScriptFigure[] {
  const seats = lineSeats(line, fields, players);
  const each = ofRuleSeat(line, fields);
  return fields.flatMap((field) => {
    if (field.value !== 'figure' && field.value !== 'identity') return [];
    const stored = storedIn(line, field);
    if (typeof stored !== 'object' || stored === null) return [];
    // The line's schema gives a field of either value a figure's shape.
    const figure = stored as Figure;
    if (field.value === 'identity') return [figureAt(figure, [...path, field.name], ANY_PEOPLE, true)];
    const at = [...path, field.name];
    return seats.map((seat) => ({
      ...figureAt(figure, at, seat, true),
      ...(each ? { ofRuleSeat: true } : {}),
    }));
  });
}

/** The figures a computer seat's tasks make. */
export function computerFigures(computer: ComputerSeat, path: FindingPath): ScriptFigure[] {
  return computer.tasks.flatMap((task, row) =>
    task.kind === 'spawnPeople'
      ? [figureAt(task.figure, [...path, 'tasks', row, 'figure'], computer.seat, true)]
      : [],
  );
}

/** The person a ban of a profession names: one of whatever people, since a ban may name what its
 *  people does not offer. */
export function banFigure(ban: Ban, path: FindingPath): ScriptFigure | undefined {
  if (ban.kind !== 'profession') return undefined;
  const { profession, hero, stage, sex } = ban;
  return figureAt({ profession, hero, stage, sex }, path, ANY_PEOPLE, false);
}

/** The person a paper to learn a profession names. */
export function paperFigure(paper: Paper, path: FindingPath): ScriptFigure | undefined {
  if (!('profession' in paper)) return undefined;
  const { profession, hero, stage, sex } = paper;
  return figureAt({ profession, hero, stage, sex }, path, ANY_PEOPLE, false);
}

/** Every person and monster `script` names, in document order. */
export function forEachScriptFigure(script: ScriptDocument, visit: (figure: ScriptFigure) => void): void {
  const some = (figure: ScriptFigure | undefined) => {
    if (figure !== undefined) visit(figure);
  };
  for (const [row, unit] of script.units.entries()) some(unitFigure(unit, ['units', row]));
  for (const [row, paper] of script.start.papers.entries())
    some(paperFigure(paper, ['start', 'papers', row]));
  for (const [row, ban] of script.start.bans.entries()) some(banFigure(ban, ['start', 'bans', row]));
  forEachRuleLine(script, ({ path, line, fields, players }) =>
    lineFigures(line, fields, path, players).forEach(visit),
  );
  for (const [row, computer] of script.computer.entries())
    computerFigures(computer, ['computer', row]).forEach(visit);
}
