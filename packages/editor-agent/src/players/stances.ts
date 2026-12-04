import type { Seat } from '@open-northland/data';
import { type Stance, stanceOf } from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';

/** `2->0`: the id a stance write takes, the stance of `from` toward `to`. */
export const stanceId = (from: Seat, to: Seat): string => `${from}->${to}`;

/** The two seats a stance id names, or null for another text. */
export function stancePair(id: string): { readonly from: Seat; readonly to: Seat } | null {
  const match = /^(\d+)->(\d+)$/.exec(id);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { from: Number(match[1]), to: Number(match[2]) };
}

/** `2->0 enemy, 0->2 neutral`, or `0<->2 enemy` when both ways agree: the pair of `a` and `b` as it
 *  stands in `script`. */
export function pairText(script: ScriptDocument, a: Seat, b: Seat): string {
  const there = stanceOf(script, a, b);
  const back = stanceOf(script, b, a);
  if (there === back) return `${a}<->${b} ${there}`;
  return `${stanceId(a, b)} ${there}, ${stanceId(b, a)} ${back}`;
}

/** The written stances of `script`, a pair written alike both ways merged: `0<->1 enemy, 1->2 friend`. */
export function stancesText(script: ScriptDocument): string {
  const written = new Map(script.relations.map((row) => [stanceId(row.from, row.to), row.stance]));
  const parts: string[] = [];
  for (const row of script.relations) {
    const back: Stance | undefined = written.get(stanceId(row.to, row.from));
    if (back !== row.stance) parts.push(`${stanceId(row.from, row.to)} ${row.stance}`);
    else if (row.from < row.to) parts.push(`${row.from}<->${row.to} ${row.stance}`);
  }
  return parts.length === 0 ? 'none written' : parts.join(', ');
}

type RelationFlagKind = ScriptDocument['relationFlags'][number]['kind'];

/** What each relation flag does in the match, said once beside its pairs. */
const FLAG_MEANINGS: Readonly<Record<RelationFlagKind, string>> = {
  locked: 'neither player may change the stance in the diplomacy window; rules still do',
  hidden: "locked, and each is left out of the other's diplomacy window",
  detailsHidden: 'the diplomacy window refuses a declaration, details hidden',
  firstMeetingSilent: 'the game reads nothing of it',
};

/** `locked 0-1, 0-2 (what it does); hidden 1-2 (...)`: the relation flags of `script` by kind, or null
 *  for none. */
export function flagsText(script: ScriptDocument): string | null {
  if (script.relationFlags.length === 0) return null;
  const pairs = new Map<RelationFlagKind, string[]>();
  for (const flag of script.relationFlags)
    pairs.set(flag.kind, [...(pairs.get(flag.kind) ?? []), `${flag.a}-${flag.b}`]);
  return [...pairs].map(([kind, held]) => `${kind} ${held.join(', ')} (${FLAG_MEANINGS[kind]})`).join('; ');
}
