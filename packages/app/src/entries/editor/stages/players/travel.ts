import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { teamOf } from '@open-northland/editor/players';
import type { RowControl } from './seat-row.js';
import type { PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];
type Compared = Pick<PlayersView, 'meta' | 'script' | 'strings' | 'kind' | 'teams'>;

/** Where an undo or redo of a Players step put the change: the tab and the control to focus. */
export type TravelTarget =
  | { readonly tab: 'roster'; readonly seat: Seat; readonly row: RowControl }
  | { readonly tab: 'roster'; readonly seat: Seat; readonly key: 'papers.add' | 'bans.add' | FlagKey }
  | { readonly tab: 'roster'; readonly add: true }
  | { readonly tab: 'teams'; readonly team: Seat }
  | { readonly tab: 'teams'; readonly from: Seat; readonly to: Seat }
  | { readonly tab: 'room'; readonly key: 'room.oreYield' | 'room.fixedColours' };

type FlagKey = 'detail.neverDies' | 'detail.hideInMenu';

const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
const bySeat = <Row extends { readonly seat: Seat }>(rows: readonly Row[], seat: Seat) =>
  rows.filter((row) => row.seat === seat);

/** The control of a seat whose row or detail shows a change between `a` and `b`; null for none. */
function seatChange(before: Compared, after: Compared, a: SeatEntry, b: SeatEntry): TravelTarget | null {
  const { seat } = b;
  const at = (row: RowControl): TravelTarget => ({ tab: 'roster', seat, row });
  if (a.colour !== b.colour) return at('colour');
  if (a.tribe !== b.tribe) return at('tribe');
  const lobbyRow = (view: Compared) => bySeat(view.script.lobby?.offers ?? [], seat);
  const plan = (view: Compared) => bySeat(view.script.computer, seat);
  if (a.type !== b.type || differs(lobbyRow(before), lobbyRow(after)) || differs(plan(before), plan(after)))
    return at('control');
  const name = (view: Compared, entry: SeatEntry) =>
    entry.name === undefined ? undefined : view.strings.texts[entry.name];
  if (a.name !== b.name || differs(name(before, a), name(after, b))) return at('name');
  if (a.neverDies !== b.neverDies) return { tab: 'roster', seat, key: 'detail.neverDies' };
  const hidden = (view: Compared) => view.script.lobby?.hidden.includes(seat) === true;
  if (a.hideInMenu !== b.hideInMenu || hidden(before) !== hidden(after))
    return { tab: 'roster', seat, key: 'detail.hideInMenu' };
  if (differs(bySeat(before.script.start.papers, seat), bySeat(after.script.start.papers, seat)))
    return { tab: 'roster', seat, key: 'papers.add' };
  if (differs(bySeat(before.script.start.permissions, seat), bySeat(after.script.start.permissions, seat)))
    return { tab: 'roster', seat, key: 'bans.add' };
  return null;
}

/**
 * Where a step that turned the main map from `before` into `after` shows (UI.md "Undo": undo and redo
 * open the stage and focus what changed): the room's settings first, then the first seat whose row or
 * detail changed, then the first pair whose team or attitude or lock changed. Null when none did.
 */
export function travelTarget(before: Compared, after: Compared): TravelTarget | null {
  if (differs(before.meta.listing.roomDefaults, after.meta.listing.roomDefaults))
    return { tab: 'room', key: 'room.oreYield' };
  if (before.script.lobby?.fixedColours !== after.script.lobby?.fixedColours)
    return { tab: 'room', key: 'room.fixedColours' };
  const seats = [...new Set([...before.script.seats, ...after.script.seats].map((entry) => entry.seat))].sort(
    (x, y) => x - y,
  );
  for (const seat of seats) {
    const a = before.script.seats.find((entry) => entry.seat === seat);
    const b = after.script.seats.find((entry) => entry.seat === seat);
    if (a === undefined && b !== undefined) return { tab: 'roster', seat, row: 'name' };
    if (b === undefined) {
      if (a !== undefined) return { tab: 'roster', add: true };
      continue;
    }
    if (a === undefined) continue;
    const change = seatChange(before, after, a, b);
    if (change !== null) return change;
  }
  for (const seat of seats) {
    const team = (view: Compared) => teamOf(view.teams, seat) ?? [];
    if (differs(team(before), team(after))) return { tab: 'teams', team: seat };
  }
  const pair = firstChanged(before.script.relations, after.script.relations);
  if (pair !== undefined) return { tab: 'teams', from: pair.from, to: pair.to };
  const lock = firstChanged(before.script.relationLocks, after.script.relationLocks);
  if (lock !== undefined) return { tab: 'teams', from: lock.a, to: lock.b };
  return null;
}

/** The first row `after` has that `before` lacks, else the first row `before` has that `after` lacks. */
function firstChanged<Row>(before: readonly Row[], after: readonly Row[]): Row | undefined {
  const held = new Set(before.map((row) => JSON.stringify(row)));
  const kept = new Set(after.map((row) => JSON.stringify(row)));
  return (
    after.find((row) => !held.has(JSON.stringify(row))) ??
    before.find((row) => !kept.has(JSON.stringify(row)))
  );
}
