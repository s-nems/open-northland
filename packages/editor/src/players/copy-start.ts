import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { type StartGround, type StartNode, shiftedNode } from './placing.js';
import { type HouseOf, startUnitOf, withStock } from './start-units.js';
import type { HeadquartersTest } from './starts.js';
import { type NewUnit, replaceUnits, type StartRefusal, seatUnits, type WantedUnit } from './units.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { kind: 'building' }>;

/** What copying a start did: the script, the units it put on the map, the units no target's tribe
 *  raises, and the seats without a start, which took the papers and the bans alone. */
export type CopyChange =
  | {
      readonly script: ScriptDocument;
      readonly placed: readonly Unit[];
      readonly skipped: number;
      readonly unplaced: readonly Seat[];
    }
  | { readonly refused: StartRefusal };

/** `unit` of the start being copied, as a unit of `seat` and `tribe`: a building under `tribe`'s record,
 *  a person of `tribe`; none of what joins it to the source's other units or groups. Null for a unit
 *  the tribe has no record for, or a kind a start's copy leaves. */
function copiedUnit(unit: Unit, seat: Seat, tribe: string, houses: HouseOf): NewUnit | null {
  if (unit.kind === 'building') {
    const record = houses.forTribe(unit.house, unit.level, tribe);
    if (record === undefined) return null;
    return { kind: 'building', seat, ...record, ...(unit.stock === undefined ? {} : { stock: unit.stock }) };
  }
  if (unit.kind !== 'person') return null;
  const { id: _, hx: __, hy: ___, attachedTo: ____, crews: _____, group: ______, ...rest } = unit;
  return { ...rest, seat, tribe };
}

/**
 * „Skopiuj start innym graczom”: every other seat takes `from`'s people, buildings, stock, papers and map
 * bans, never its place and never its trade offers. A seat with a start keeps its headquarters on its
 * node with `from`'s stock and takes the rest round it, as `from`'s stand round its start; its other
 * buildings and people go. A seat without a start takes the papers and the bans alone.
 */
export function copyStart(
  script: ScriptDocument,
  from: Seat,
  houses: HouseOf,
  groundOf: (seat: Seat) => StartGround,
  isHeadquarters: HeadquartersTest,
): CopyChange {
  const source = startUnitOf(script, from, isHeadquarters);
  const sourceTribe = script.seats.find((entry) => entry.seat === from)?.tribe;
  const isStartHeadquarters = (unit: Unit | null): unit is Building =>
    unit?.kind === 'building' && isHeadquarters(unit.house, unit.level);
  const sourceHeadquarters = isStartHeadquarters(source) ? source : null;
  const copied = seatUnits(script, from).filter(
    (unit) => unit !== sourceHeadquarters && (unit.kind === 'building' || unit.kind === 'person'),
  );
  let next = script;
  const placed: Unit[] = [];
  const unplaced: Seat[] = [];
  let skipped = 0;
  for (const entry of script.seats) {
    if (entry.seat === from) continue;
    next = withStartRows(next, from, entry.seat, sourceTribe, entry.tribe);
    const start = startUnitOf(next, entry.seat, isHeadquarters);
    if (start === null || source === null) {
      unplaced.push(entry.seat);
      continue;
    }
    const headquarters = isStartHeadquarters(start) ? start : null;
    const wanted: WantedUnit[] = [];
    const take = (unit: Unit, at: StartNode): void => {
      const made = copiedUnit(unit, entry.seat, entry.tribe, houses);
      if (made === null) skipped += 1;
      else wanted.push({ unit: made, at });
    };
    if (headquarters === null && sourceHeadquarters !== null) take(sourceHeadquarters, start);
    for (const unit of copied) take(unit, shiftedNode(unit, source, start));
    const removed = new Set(
      seatUnits(next, entry.seat)
        .filter((unit) => unit !== headquarters && (unit.kind === 'building' || unit.kind === 'person'))
        .map((unit) => unit.id),
    );
    const stocked =
      headquarters === null ? next : withStock(next, headquarters.id, sourceHeadquarters?.stock ?? []);
    const change = replaceUnits(stocked, entry.seat, removed, wanted, groundOf(entry.seat));
    if ('refused' in change) return change;
    next = change.script;
    placed.push(...change.placed);
  }
  return { script: next, placed, skipped, unplaced };
}

/** `script` with `to`'s papers and permission rows those of `from`, each row of `from`'s tribe written
 *  for `toTribe`. */
function withStartRows(
  script: ScriptDocument,
  from: Seat,
  to: Seat,
  fromTribe: string | undefined,
  toTribe: string,
): ScriptDocument {
  const { papers, permissions } = script.start;
  const copiedPapers = papers.filter((row) => row.seat === from).map((row) => ({ ...row, seat: to }));
  const copiedRows = permissions
    .filter((row) => row.seat === from)
    .map((row) => ({ ...row, seat: to, tribe: row.tribe === fromTribe ? toTribe : row.tribe }));
  return {
    ...script,
    start: {
      ...script.start,
      papers: [...papers.filter((row) => row.seat !== to), ...copiedPapers],
      permissions: [...permissions.filter((row) => row.seat !== to), ...copiedRows],
    },
  };
}
