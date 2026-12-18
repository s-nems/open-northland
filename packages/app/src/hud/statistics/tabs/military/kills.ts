import { components, type PlayerCombatSummary } from '@open-northland/sim';
import type { Kit } from './kit.js';

/** Every opponent at once, or one owner's key: a seat, or {@link components.UNOWNED_KEY}. */
export type OpponentFilter = 'all' | number;
export const ALL_OPPONENTS = 'all' satisfies OpponentFilter;

/** The victims' kinds in the order the table lists equal rows; civilians last. */
const VICTIM_KINDS: readonly components.PersonKind[] = ['soldier', 'hero', 'monster', 'civilian'];

/** An owner the seat killed people of or razed buildings of, with the persons killed. */
export interface Opponent {
  readonly owner: number;
  readonly killed: number;
}

export interface KillRow extends Kit {
  /** `<kind>:<soldierKitKey>`. */
  readonly key: string;
  readonly kind: components.PersonKind;
  readonly killed: number;
}

/** A building type with how many of it were razed. */
export interface RazedType {
  readonly type: number;
  readonly count: number;
}

const owns = (filter: OpponentFilter, owner: number): boolean => filter === ALL_OPPONENTS || filter === owner;

/** The owners the seat fought, the seats ascending and the wild and neutral last. */
export function opponentsOf(combat: PlayerCombatSummary): Opponent[] {
  const owners = new Set([...combat.kills.keys(), ...combat.buildingsRazed.keys()]);
  return [...owners]
    .map((owner) => {
      const people = combat.kills.get(owner);
      let killed = 0;
      if (people !== undefined)
        for (const kind of VICTIM_KINDS) for (const count of people[kind].values()) killed += count;
      return { owner, killed };
    })
    .sort(
      (a, b) =>
        Number(a.owner === components.UNOWNED_KEY) - Number(b.owner === components.UNOWNED_KEY) ||
        a.owner - b.owner,
    );
}

/** The persons killed of the owners `filter` takes, one row per kind and kit, every owner summed. */
export function killRows(combat: PlayerCombatSummary, filter: OpponentFilter): KillRow[] {
  const counts = new Map<string, { kind: components.PersonKind; kit: number; killed: number }>();
  for (const [owner, people] of combat.kills) {
    if (!owns(filter, owner)) continue;
    for (const kind of VICTIM_KINDS) {
      for (const [kit, count] of people[kind]) {
        if (count <= 0) continue;
        const key = `${kind}:${kit}`;
        const row = counts.get(key);
        if (row === undefined) counts.set(key, { kind, kit, killed: count });
        else row.killed += count;
      }
    }
  }
  return [...counts]
    .map(([key, row]) => ({ key, kind: row.kind, ...components.soldierKitOf(row.kit), killed: row.killed }))
    .sort((a, b) => VICTIM_KINDS.indexOf(a.kind) - VICTIM_KINDS.indexOf(b.kind) || b.killed - a.killed);
}

/** The buildings razed of the owners `filter` takes, by type, the most first. */
export function razedTypes(combat: PlayerCombatSummary, filter: OpponentFilter): RazedType[] {
  const counts = new Map<number, number>();
  for (const [owner, types] of combat.buildingsRazed) {
    if (!owns(filter, owner)) continue;
    for (const [type, count] of types) counts.set(type, (counts.get(type) ?? 0) + count);
  }
  return [...counts]
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type - b.type);
}

/** The seat has fought: it killed or lost someone, or razed or lost a building to an enemy. */
export function hadFights(combat: PlayerCombatSummary): boolean {
  const anyone = (people: PlayerCombatSummary['losses']): boolean =>
    VICTIM_KINDS.some((kind) => [...people[kind].values()].some((count) => count > 0));
  return (
    anyone(combat.losses) ||
    [...combat.kills.values()].some(anyone) ||
    [...combat.buildingsRazed.values()].some((types) => types.size > 0) ||
    combat.buildingsLost.size > 0
  );
}
