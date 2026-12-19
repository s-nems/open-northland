import { components, type PlayerCombatSummary, type PlayerLedger } from '@open-northland/sim';
import type { SeatPerson } from '../../seat-people.js';
import type { Kit } from './kit.js';

/** Who of the seat's army a row counts: soldiers by their kit, heroes and fighting monsters apart. */
export type ArmyKind = Exclude<components.PersonKind, 'civilian'>;

/** The army's kinds in the order the table lists equal rows. */
const ARMY_KINDS: readonly ArmyKind[] = ['soldier', 'hero', 'monster'];

export interface ArmyRow extends Kit {
  /** `<kind>:<soldierKitKey>`. */
  readonly key: string;
  readonly kind: ArmyKind;
  /** The row's fighters alive now, ascending by id. */
  readonly alive: readonly number[];
  /** Fighters of the kind and kit struck dead over the whole game. */
  readonly lost: number;
  /** The alive fighters' fight experience summed, each a whole percent of its full. */
  readonly fightSum: number;
}

/** The person's place in the army, or null for anyone who does not fight. */
export function armyKindOf(person: SeatPerson): ArmyKind | null {
  if (person.monster) return 'monster';
  if (person.kind === 'hero' || person.kind === 'soldier') return person.kind;
  return null;
}

function kitOf(person: SeatPerson): Kit {
  return {
    weaponGood: person.held.find((held) => held.slot === 'weapon')?.goodType,
    armorGood: person.held.find((held) => held.slot === 'armor')?.goodType,
  };
}

/**
 * One row per kind and kit the seat fights with now or lost a fighter of: the alive off the live
 * people, the lost off the combat ledger, which keys both by the weapon and armor held at the moment.
 */
export function armyRows(people: readonly SeatPerson[], losses: PlayerCombatSummary['losses']): ArmyRow[] {
  const rows = new Map<
    string,
    { kind: ArmyKind; kit: number; alive: number[]; lost: number; fightSum: number }
  >();
  const rowOf = (kind: ArmyKind, kit: number) => {
    const key = `${kind}:${kit}`;
    let row = rows.get(key);
    if (row === undefined) {
      row = { kind, kit, alive: [], lost: 0, fightSum: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const person of people) {
    const kind = armyKindOf(person);
    if (kind === null) continue;
    const kit = kitOf(person);
    const row = rowOf(kind, components.soldierKitKey(kit.weaponGood, kit.armorGood));
    row.alive.push(person.id);
    row.fightSum += person.fightPct ?? 0;
  }
  for (const kind of ARMY_KINDS) {
    for (const [kit, count] of losses[kind]) if (count > 0) rowOf(kind, kit).lost += count;
  }
  return [...rows]
    .sort(([, a], [, b]) => ARMY_KINDS.indexOf(a.kind) - ARMY_KINDS.indexOf(b.kind) || a.kit - b.kit)
    .map(([key, row]) => ({
      key,
      kind: row.kind,
      ...components.soldierKitOf(row.kit),
      alive: [...row.alive].sort((a, b) => a - b),
      lost: row.lost,
      fightSum: row.fightSum,
    }));
}

/** The summary line over the army: fighters now as the table sums them; the soldiers who died, of any
 *  cause, as the fights chart counts them; the rest the combat ledger's. */
export interface ArmySummary {
  readonly now: number;
  readonly trained: number;
  readonly lost: number;
  readonly killed: number;
  readonly razed: number;
}

export function armySummary(
  rows: readonly ArmyRow[],
  combat: PlayerCombatSummary,
  ledger: Pick<PlayerLedger, 'soldiersDied'>,
): ArmySummary {
  let razed = 0;
  for (const count of combat.enemyBuildingsRazed.values()) razed += count;
  return {
    now: rows.reduce((sum, row) => sum + row.alive.length, 0),
    trained: combat.soldiersTrained,
    lost: ledger.soldiersDied,
    killed: combat.enemySoldiersKilled.reduce((sum, kit) => sum + kit.killed, 0),
    razed,
  };
}

/** The seat never had an army: nobody fights for it now, none were enlisted and none fell. */
export function noArmy(summary: ArmySummary): boolean {
  return summary.now === 0 && summary.trained === 0 && summary.lost === 0;
}
