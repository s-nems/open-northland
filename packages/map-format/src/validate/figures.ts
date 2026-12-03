import { type Figure, SOLDIER_PROFESSION } from '@open-northland/data';
import type { Modules } from '../modules/schema.js';
import type { ComputerSeat } from '../script/computer.js';
import type { Ban, Paper, ScriptDocument, Unit } from '../script/document.js';
import {
  type ActionLine,
  type ConditionLine,
  type LineField,
  SEAT_VALUES,
  storedIn,
} from '../script/lines.js';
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
  /** Whether the names stand in the modules, which list their own. */
  readonly inModules?: true;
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

/** The figures and identities a line of `fields` holds; an unfilled field holds none. */
export function lineFigures(
  line: ConditionLine | ActionLine,
  fields: readonly LineField[],
  path: FindingPath,
): ScriptFigure[] {
  const seatField = fields.find((field) => SEAT_VALUES.has(field.value));
  const seat = seatField === undefined ? undefined : storedIn(line, seatField);
  return fields.flatMap((field) => {
    if (field.value !== 'figure' && field.value !== 'identity') return [];
    const stored = storedIn(line, field);
    if (typeof stored !== 'object' || stored === null) return [];
    // The line's schema gives a field of either value a figure's shape.
    const figure = stored as Figure;
    const of = typeof seat === 'number' || typeof seat === 'string' ? seat : undefined;
    return [figureAt(figure, [...path, field.name], field.value === 'identity' ? ANY_PEOPLE : of, true)];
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
  const { profession, hero, stage, sex, weapon } = paper;
  return figureAt({ profession, hero, stage, sex, weapon }, path, ANY_PEOPLE, false);
}

/** The soldiers a siege makes, each of the siege's people. */
export function siegeFigures(modules: Modules): ScriptFigure[] {
  const { siege } = modules;
  if (siege === undefined) return [];
  const soldier = (weapon: string | undefined, ...path: FindingPath): ScriptFigure => ({
    ...figureAt({ tribe: siege.tribe, profession: SOLDIER_PROFESSION, weapon }, path, undefined, false),
    tribePath: ['modules', 'siege', 'tribe'],
    inModules: true,
  });
  return [
    ...siege.soldierMix.map(({ weapon }, at) => soldier(weapon, 'modules', 'siege', 'soldierMix', at)),
    ...(siege.towerGarrison?.posts ?? []).map(({ weapon }, at) =>
      soldier(weapon, 'modules', 'siege', 'towerGarrison', 'posts', at),
    ),
  ];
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
  forEachRuleLine(script, ({ path, line, fields }) => lineFigures(line, fields, path).forEach(visit));
  for (const [row, computer] of script.computer.entries())
    computerFigures(computer, ['computer', row]).forEach(visit);
  siegeFigures(script.modules).forEach(visit);
}
