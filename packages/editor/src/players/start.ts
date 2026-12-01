import type { Paper, ScriptDocument, Seat } from '@open-northland/data/map-format';

type Start = ScriptDocument['start'];
/** The papers that name a house type. */
type HousePaper = Extract<Paper, { readonly house: string }>;
type Permission = Start['permissions'][number];
export type BanKind = Permission['kind'];

/** A row of one of the start's lists with its place in that list, which an edit names it by. */
export interface Indexed<Row> {
  readonly row: Row;
  readonly index: number;
}

/** The rows of `rows` that `seat` holds, in their order. */
function rowsOf<Row extends { readonly seat: Seat }>(rows: readonly Row[], seat: Seat): Indexed<Row>[] {
  return rows.flatMap((row, index) => (row.seat === seat ? [{ row, index }] : []));
}

function withStart(script: ScriptDocument, start: Partial<Start>): ScriptDocument {
  return { ...script, start: { ...script.start, ...start } };
}

/** The papers `seat` holds from the first tick, in the order the game hands them out. */
export function papersOf(script: ScriptDocument, seat: Seat): readonly Indexed<Paper>[] {
  return rowsOf(script.start.papers, seat);
}

/** `script` with `paper` after the other papers. */
export function addPaper(script: ScriptDocument, paper: Paper): ScriptDocument {
  return withStart(script, { papers: [...script.start.papers, paper] });
}

/** `script` without the paper at `index` of the start's papers. */
export function removePaper(script: ScriptDocument, index: number): ScriptDocument {
  if (script.start.papers[index] === undefined) return script;
  return withStart(script, { papers: script.start.papers.filter((_, at) => at !== index) });
}

/** `script` with the house paper at `index` naming `house`. */
export function setPaperHouse(script: ScriptDocument, index: number, house: string): ScriptDocument {
  const paper = script.start.papers[index];
  if (paper === undefined || !('house' in paper) || paper.house === house) return script;
  const named: HousePaper = { ...paper, house };
  return withStart(script, {
    papers: script.start.papers.map((row, at) => (at === index ? named : row)),
  });
}

/** The start's permission rows of `seat`: its map bans and the rows that forbid nothing. */
export function permissionsOf(script: ScriptDocument, seat: Seat): readonly Indexed<Permission>[] {
  return rowsOf(script.start.permissions, seat);
}

/** `script` with `seat` of `tribe` banned from the profession, building or product `name`; a row of the
 *  same thing that forbade nothing now forbids it. */
export function addBan(
  script: ScriptDocument,
  seat: Seat,
  tribe: string,
  kind: BanKind,
  name: string,
): ScriptDocument {
  const same = (row: Permission) =>
    row.seat === seat && row.tribe === tribe && row.kind === kind && row.name === name;
  const held = script.start.permissions.find(same);
  if (held?.allowed === false) return script;
  const ban: Permission = { seat, tribe, kind, name, allowed: false };
  const permissions =
    held === undefined
      ? [...script.start.permissions, ban]
      : script.start.permissions.map((row) => (row === held ? ban : row));
  return withStart(script, { permissions });
}

/** `script` without the permission row at `index`. */
export function removeBan(script: ScriptDocument, index: number): ScriptDocument {
  if (script.start.permissions[index] === undefined) return script;
  return withStart(script, { permissions: script.start.permissions.filter((_, at) => at !== index) });
}
