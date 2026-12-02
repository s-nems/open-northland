import type { Seat } from '@open-northland/data';
import type { Ban, BanKind, Paper, ScriptDocument } from '@open-northland/data/map-format';

export type { BanKind };

type Start = ScriptDocument['start'];
/** The papers that name a house type. */
type HousePaper = Extract<Paper, { readonly houseType: string }>;

/** A row of one of the start's lists with its place in that list, which an edit names it by. */
interface Indexed<Row> {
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

/** `script` with the house paper at `index` naming `houseType`. */
export function setPaperHouseType(script: ScriptDocument, index: number, houseType: string): ScriptDocument {
  const paper = script.start.papers[index];
  if (paper === undefined || !('houseType' in paper) || paper.houseType === houseType) return script;
  const named: HousePaper = { ...paper, houseType };
  return withStart(script, {
    papers: script.start.papers.map((row, at) => (at === index ? named : row)),
  });
}

/** The start's bans of `seat`. */
export function bansOf(script: ScriptDocument, seat: Seat): readonly Indexed<Ban>[] {
  return rowsOf(script.start.bans, seat);
}

/** The slug of the job, house type or good `ban` names. */
export function bannedName(ban: Ban): string {
  switch (ban.kind) {
    case 'job':
      return ban.job;
    case 'houseType':
      return ban.houseType;
    case 'good':
      return ban.good;
  }
}

/** A ban of `seat` of `tribe` on the job, house type or good `name`. */
function banOf(seat: Seat, tribe: string, kind: BanKind, name: string): Ban {
  const whose = { seat, tribe };
  switch (kind) {
    case 'job':
      return { ...whose, kind, job: name };
    case 'houseType':
      return { ...whose, kind, houseType: name };
    case 'good':
      return { ...whose, kind, good: name };
  }
}

/** `script` with `seat` of `tribe` banned from the profession, building or product `name`; the same
 *  script where it is banned already. */
export function addBan(
  script: ScriptDocument,
  seat: Seat,
  tribe: string,
  kind: BanKind,
  name: string,
): ScriptDocument {
  const held = script.start.bans.some(
    (row) => row.seat === seat && row.tribe === tribe && row.kind === kind && bannedName(row) === name,
  );
  if (held) return script;
  return withStart(script, { bans: [...script.start.bans, banOf(seat, tribe, kind, name)] });
}

/** `script` without the ban at `index`. */
export function removeBan(script: ScriptDocument, index: number): ScriptDocument {
  if (script.start.bans[index] === undefined) return script;
  return withStart(script, { bans: script.start.bans.filter((_, at) => at !== index) });
}
