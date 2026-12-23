import type { Seat } from '@open-northland/data';
import { namesOwnAsHero, storedTribe, withStoredTribe } from '@open-northland/data';
import { type ScriptDocument, seatTribes, type UnitId } from '@open-northland/map-format';
import { relinked } from '../objects/links.js';
import { shiftBetween, shiftedNode } from '../objects/selection.js';
import type { StartGround } from './placing.js';
import { distinctBans } from './start.js';
import { type HouseOf, idsOf, isReplaced, startOf, withStock } from './start-units.js';
import type { HeadquartersTest } from './starts.js';
import { type NewUnit, replaceUnits, type StartRefusal, type WantedUnit } from './units.js';

type Unit = ScriptDocument['units'][number];

/** What copying a start did: the script, the units it put on the map, the units no target's tribe
 *  raises, and the seats without a start, which took the papers and the bans alone. */
type CopyChange =
  | {
      readonly script: ScriptDocument;
      readonly placed: readonly Unit[];
      readonly skipped: number;
      readonly unplaced: readonly Seat[];
    }
  | { readonly refused: StartRefusal };

/** `unit` of the start being copied, as a unit of `seat` and `tribe`: a building under `tribe`'s record,
 *  a person of the seat's own people with the fields it carries, whom only a hero names it by, a monster
 *  as it is; of what joins it to the source's other units, only a home or workplace in the source's
 *  headquarters, which becomes the target's `headquarters`, since the source's other linked units stay
 *  out of a start. Null for a unit the tribe has no record for, or a kind a start's copy leaves. */
function copiedUnit(
  unit: Unit,
  seat: Seat,
  tribe: string,
  houses: HouseOf,
  from: UnitId,
  headquarters: UnitId,
): NewUnit | null {
  if (unit.kind === 'building') {
    const record = houses.forTribe(unit, tribe);
    if (record === undefined) return null;
    return {
      kind: 'building',
      ...(unit.label === undefined ? {} : { label: unit.label }),
      seat,
      ...record,
      ...(unit.stock === undefined ? {} : { stock: unit.stock }),
      ...(unit.conditionPct === undefined ? {} : { conditionPct: unit.conditionPct }),
      ...(unit.hitpoints === undefined ? {} : { hitpoints: unit.hitpoints }),
      ...(unit.noUpgrade === undefined ? {} : { noUpgrade: unit.noUpgrade }),
      ...(unit.noStockLimit === undefined ? {} : { noStockLimit: unit.noStockLimit }),
    };
  }
  if (unit.kind === 'monster') {
    const { id: _, hx: __, hy: ___, group: ____, ...rest } = unit;
    return { ...rest, seat };
  }
  if (unit.kind !== 'person') return null;
  const {
    id: _,
    hx: __,
    hy: ___,
    crews: _____,
    group: ______,
    ...rest
  } = relinked(unit, (id) => (id === from ? headquarters : undefined));
  // A man of no people takes no people's name.
  if (rest.noPeople === true) return { ...rest, seat };
  return withStoredTribe({ ...rest, seat }, storedTribe(tribe, tribe, namesOwnAsHero(rest.profession)));
}

/**
 * „Skopiuj start innym graczom”: every other seat takes the people, buildings and stock of `from`'s
 * start and `from`'s papers and map bans, never its place and never its trade offers. A seat with a
 * start keeps its headquarters on its node with the stock of `from`'s and takes the rest round it, as
 * `from`'s stand round its headquarters; the other buildings and people of its start go, and its units
 * outside its start stay. A seat without a start, or every seat where `from` has none, takes the papers
 * and the bans alone. Each seat's copy stands before the next one's is placed.
 */
export function copyStart(
  script: ScriptDocument,
  from: Seat,
  houses: HouseOf,
  groundOf: (seat: Seat) => StartGround,
  isHeadquarters: HeadquartersTest,
): CopyChange {
  const startIn = (now: ScriptDocument, seat: Seat) => {
    const { width, height } = groundOf(seat);
    return startOf(now, seat, isHeadquarters, width, height);
  };
  const source = startIn(script, from);
  // Buildings first, so the people find the ground round them.
  const rest = (source?.units ?? []).slice(1);
  const copied = [
    ...rest.filter((unit) => unit.kind === 'building'),
    ...rest.filter((unit) => unit.kind === 'person' || unit.kind === 'monster'),
  ];
  let next = script;
  const placed: Unit[] = [];
  const unplaced: Seat[] = [];
  let skipped = 0;
  for (const entry of script.seats) {
    if (entry.seat === from) continue;
    next = withStartRows(next, from, entry.seat);
    const start = startIn(next, entry.seat);
    if (start === null || source === null) {
      unplaced.push(entry.seat);
      continue;
    }
    const wanted: WantedUnit[] = [];
    const shift = shiftBetween(source.headquarters, start.headquarters);
    for (const unit of copied) {
      const made = copiedUnit(
        unit,
        entry.seat,
        entry.tribe,
        houses,
        source.headquarters.id,
        start.headquarters.id,
      );
      if (made === null) skipped += 1;
      else wanted.push({ unit: made, at: shiftedNode(unit.hx, unit.hy, shift) });
    }
    const removed = new Set(
      start.units
        .slice(1)
        .filter(isReplaced)
        .map((unit) => unit.id),
    );
    const stocked = withStock(next, start.headquarters.id, source.headquarters.stock ?? []);
    const change = replaceUnits(stocked, removed, wanted, groundOf(entry.seat), { start: idsOf(start) });
    if ('refused' in change) return change;
    next = change.script;
    placed.push(...change.placed);
  }
  return { script: next, placed, skipped, unplaced };
}

/** `script` with `to`'s papers and bans those of `from`: a ban of `from`'s own people becomes one of
 *  `to`'s, and one that names `to`'s people leaves the name out. */
function withStartRows(script: ScriptDocument, from: Seat, to: Seat): ScriptDocument {
  const { papers, bans } = script.start;
  const own = seatTribes(script);
  const copiedPapers = papers.filter((row) => row.seat === from).map((row) => ({ ...row, seat: to }));
  const copiedBans = bans
    .filter((row) => row.seat === from)
    .map((row) => withStoredTribe({ ...row, seat: to }, storedTribe(row.tribe, own(to))));
  return {
    ...script,
    start: {
      ...script.start,
      papers: [...papers.filter((row) => row.seat !== to), ...copiedPapers],
      bans: distinctBans([...bans.filter((row) => row.seat !== to), ...copiedBans], own),
    },
  };
}
