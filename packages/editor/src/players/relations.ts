import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import type { MapKind } from './control.js';

type Relation = ScriptDocument['relations'][number];
export type Stance = Relation['stance'];
type RelationFlag = ScriptDocument['relationFlags'][number];
export type RelationFlagKind = RelationFlag['kind'];

/** The flag kinds in the order the format keeps them. */
const FLAG_ORDER: readonly RelationFlagKind[] = ['locked', 'hidden', 'detailsHidden', 'firstMeetingSilent'];
/** The stance the editor writes for every pair it shows. */
export const DEFAULT_STANCE: Stance = 'enemy';
/** A pair without a row starts neutral, as the world build fills it. */
const UNWRITTEN_STANCE: Stance = 'neutral';

const pairKey = (from: Seat, to: Seat): string => `${from}:${to}`;

/** The stance of `from` toward `to` at the start; a pair without a row is neutral. */
export function stanceOf(script: ScriptDocument, from: Seat, to: Seat): Stance {
  return script.relations.find((row) => row.from === from && row.to === to)?.stance ?? UNWRITTEN_STANCE;
}

/** The roster's seats, each once, ascending. */
export function rosterSeats(script: ScriptDocument): readonly Seat[] {
  return [...new Set(script.seats.map((entry) => entry.seat))].sort((a, b) => a - b);
}

/** `script` with each of `writes` in place of the row of its pair; a row relating a seat to itself is
 *  left out. The same script when every row reads so already. */
export function withStances(script: ScriptDocument, writes: readonly Relation[]): ScriptDocument {
  const rows = new Map(script.relations.map((row) => [pairKey(row.from, row.to), row]));
  let changed = false;
  for (const write of writes) {
    if (write.from === write.to) continue;
    const key = pairKey(write.from, write.to);
    if (rows.get(key)?.stance === write.stance) continue;
    rows.set(key, write);
    changed = true;
  }
  if (!changed) return script;
  const relations = [...rows.values()].sort((a, b) => a.from - b.from || a.to - b.to);
  return { ...script, relations };
}

/** The rows that give `a` and `b` `stance` in both directions. */
export function bothWays(a: Seat, b: Seat, stance: Stance): readonly Relation[] {
  return [
    { from: a, to: b, stance },
    { from: b, to: a, stance },
  ];
}

/**
 * The teams the relations make (MAP-FORMAT.md "Script document"): sets of two or more roster seats whose
 * every pair is friendly in both directions. Seat by seat the largest such set among the seats left
 * is taken, the one with the lowest seats among equals; the teams come in the order of their lowest
 * seat, which numbers them „Drużyna 1”, „Drużyna 2” and on.
 */
export function teamsOf(script: ScriptDocument): readonly (readonly Seat[])[] {
  const friends = new Set(
    script.relations.filter((row) => row.stance === 'friend').map((row) => pairKey(row.from, row.to)),
  );
  const allied = (a: Seat, b: Seat): boolean => friends.has(pairKey(a, b)) && friends.has(pairKey(b, a));
  let left = rosterSeats(script);
  const teams: Seat[][] = [];
  for (;;) {
    const team = largestTeam(left, allied);
    if (team.length < 2) break;
    teams.push(team);
    left = left.filter((seat) => !team.includes(seat));
  }
  return teams.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
}

/** The largest set of `seats` whose every pair is `allied`, the first in ascending order among equals:
 *  sets are tried as ascending lists in lexicographic order, only a larger one replaces the best, and a
 *  branch that cannot grow past the best is not tried. A team is a clique, not a connected group: the
 *  format counts a seat friendly with one member and hostile to another in no team. */
function largestTeam(seats: readonly Seat[], allied: (a: Seat, b: Seat) => boolean): Seat[] {
  let best: Seat[] = [];
  const extend = (team: Seat[], from: number): void => {
    if (team.length > best.length) best = [...team];
    if (team.length + seats.length - from <= best.length) return;
    for (let at = from; at < seats.length; at += 1) {
      const seat = seats[at] as Seat;
      if (!team.every((member) => allied(member, seat))) continue;
      team.push(seat);
      extend(team, at + 1);
      team.pop();
    }
  };
  extend([], 0);
  return best;
}

/** The team `seat` is in, or undefined. */
export function teamOf(teams: readonly (readonly Seat[])[], seat: Seat): readonly Seat[] | undefined {
  return teams.find((team) => team.includes(seat));
}

/**
 * `script` with `seat` in a team with `mates`, or in none when `mates` is empty: friendly both ways with
 * each mate, and hostile both ways with each seat of the team it leaves. On a skirmish every other
 * seat becomes hostile both ways, since the editor writes „wrogi” between players of different teams.
 */
export function setTeam(
  script: ScriptDocument,
  kind: MapKind,
  seat: Seat,
  mates: readonly Seat[],
): ScriptDocument {
  const writes: Relation[] = [];
  const former = teamOf(teamsOf(script), seat) ?? [];
  for (const mate of former)
    if (mate !== seat && !mates.includes(mate)) writes.push(...bothWays(seat, mate, DEFAULT_STANCE));
  for (const mate of mates) writes.push(...bothWays(seat, mate, 'friend'));
  if (kind === 'skirmish') {
    for (const other of rosterSeats(script)) {
      if (other !== seat && !mates.includes(other)) writes.push(...bothWays(seat, other, DEFAULT_STANCE));
    }
  }
  return withStances(script, writes);
}

/** `script` with `from` holding `stance` toward `to`, and `to` toward `from` as well when `both`. */
export function setStance(
  script: ScriptDocument,
  from: Seat,
  to: Seat,
  stance: Stance,
  both: boolean,
): ScriptDocument {
  return withStances(script, both ? bothWays(from, to, stance) : [{ from, to, stance }]);
}

/** Whether the pair of `a` and `b` holds flag `kind`, whichever way it is named. */
export function relationFlagOn(script: ScriptDocument, kind: RelationFlagKind, a: Seat, b: Seat): boolean {
  const [low, high] = a < b ? [a, b] : [b, a];
  return script.relationFlags.some((flag) => flag.kind === kind && flag.a === low && flag.b === high);
}

/** `script` with flag `kind` of the pair of `a` and `b` on or off; the same script when it is so. */
export function setRelationFlag(
  script: ScriptDocument,
  kind: RelationFlagKind,
  a: Seat,
  b: Seat,
  on: boolean,
): ScriptDocument {
  if (a === b || relationFlagOn(script, kind, a, b) === on) return script;
  const [low, high] = a < b ? [a, b] : [b, a];
  const others = script.relationFlags.filter(
    (flag) => !(flag.kind === kind && flag.a === low && flag.b === high),
  );
  const relationFlags = on
    ? [...others, { kind, a: low, b: high }].sort(
        (x, y) => FLAG_ORDER.indexOf(x.kind) - FLAG_ORDER.indexOf(y.kind) || x.a - y.a || x.b - y.b,
      )
    : others;
  return { ...script, relationFlags };
}

/** What a change of the relations did to the teams: the teams it made, the teams it broke up (a team
 *  whose members all stand in one team after, grown or not, did not break up), and whether a team that
 *  stayed took another number. */
interface TeamChange {
  readonly formed: readonly (readonly Seat[])[];
  readonly broken: readonly (readonly Seat[])[];
  readonly renumbered: boolean;
}

/** The change from the teams `before` to the teams `after`, both as {@link teamsOf} reads them. */
export function teamChange(
  before: readonly (readonly Seat[])[],
  after: readonly (readonly Seat[])[],
): TeamChange {
  const key = (team: readonly Seat[]) => team.join(':');
  const held = new Map(before.map((team, at) => [key(team), at]));
  const kept = new Set(after.map(key));
  return {
    formed: after.filter((team) => !held.has(key(team))),
    broken: before.filter(
      (team) => !kept.has(key(team)) && !after.some((grown) => team.every((seat) => grown.includes(seat))),
    ),
    renumbered: after.some((team, at) => {
      const was = held.get(key(team));
      return was !== undefined && was !== at;
    }),
  };
}
