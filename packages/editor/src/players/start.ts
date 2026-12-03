import type { PeopleIndex, Seat } from '@open-northland/data';
import { peopleOnSeat, storedTribe } from '@open-northland/data';
import {
  type Ban,
  type BanKind,
  type Paper,
  type ScriptDocument,
  seatTribes,
} from '@open-northland/map-format';
import { jobOfIdentity } from '../objects/played.js';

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

/** The slug of the house type or good `ban` names, and of a banned profession the job the content
 *  plays it as, the profession itself where it has none. A ban of soldiers, which bans every class,
 *  reads as the unarmed one. */
export function bannedName(ban: Ban, people: PeopleIndex): string {
  switch (ban.kind) {
    case 'profession':
      return jobOfIdentity(ban, people, ban.tribe) ?? ban.profession;
    case 'houseType':
      return ban.houseType;
    case 'good':
      return ban.good;
  }
}

/** A ban of `whose` on the house type or good `name`, or on the profession of the person the content
 *  plays as job `name`; undefined for a job no person is played as. A soldier is banned whatever he
 *  holds. */
function banOf(
  whose: { readonly seat: Seat; readonly tribe?: string },
  tribe: string,
  kind: BanKind,
  name: string,
  people: PeopleIndex,
): Ban | undefined {
  switch (kind) {
    case 'profession': {
      const identity = people.identityOf(name, tribe) ?? people.identityOf(name);
      if (identity === undefined) return undefined;
      const { profession, hero, stage, sex } = identity;
      return {
        ...whose,
        kind,
        profession,
        ...(hero === undefined ? {} : { hero }),
        ...(stage === undefined ? {} : { stage }),
        ...(sex === undefined ? {} : { sex }),
      };
    }
    case 'houseType':
      return { ...whose, kind, houseType: name };
    case 'good':
      return { ...whose, kind, good: name };
  }
}

/** What tells two bans of one seat apart: the people, the kind and what is banned. */
const banKey = (ban: Ban, own: string | undefined): string => {
  const { seat: _seat, tribe, ...named } = ban;
  return JSON.stringify([
    peopleOnSeat(tribe, own),
    Object.entries(named).sort(([a], [b]) => a.localeCompare(b)),
  ]);
};

/** `bans` without the rows that repeat an earlier ban of their seat, `ownOf` naming a seat's people. */
export function distinctBans(bans: readonly Ban[], ownOf: (seat: Seat) => string | undefined): Ban[] {
  const held = new Set<string>();
  return bans.filter((ban) => {
    const key = `${ban.seat}:${banKey(ban, ownOf(ban.seat))}`;
    if (held.has(key)) return false;
    held.add(key);
    return true;
  });
}

/**
 * `script` with `seat` banned, for its people `tribe`, from the building or product `name`, or from the
 * profession of the person the content plays as job `name`; the row names the people only where it is
 * not the seat's own. The same script where it is banned already, and for a job no person is played as.
 */
export function addBan(
  script: ScriptDocument,
  seat: Seat,
  tribe: string,
  kind: BanKind,
  name: string,
  people: PeopleIndex,
): ScriptDocument {
  const own = seatTribes(script)(seat);
  const named = storedTribe(tribe, own);
  const ban = banOf(named === undefined ? { seat } : { seat, tribe: named }, tribe, kind, name, people);
  if (ban === undefined) return script;
  const key = banKey(ban, own);
  if (script.start.bans.some((row) => row.seat === seat && banKey(row, own) === key)) return script;
  return withStart(script, { bans: [...script.start.bans, ban] });
}

/** `script` without the ban at `index`. */
export function removeBan(script: ScriptDocument, index: number): ScriptDocument {
  if (script.start.bans[index] === undefined) return script;
  return withStart(script, { bans: script.start.bans.filter((_, at) => at !== index) });
}
