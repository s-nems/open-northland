import { components, type DeathLogEntry, TICKS_PER_MINUTE } from '@open-northland/sim';

/** Deaths of one minute and cause that fold into one row: three or more. */
export const GROUP_MIN_DEATHS = 3;

/** Every cause at once, or one. */
export type CauseFilter = 'all' | components.DeathCause;
export const ALL_CAUSES = 'all' satisfies CauseFilter;

/** Who dealt a death: a seat, the wild and neutral, or no one. */
export type DeathKiller = { readonly kind: 'seat'; readonly seat: number } | { readonly kind: 'wild' } | null;

/** The seat whose unit struck a death or sank the ship, the wild for a blow no seat dealt, or nobody. A
 *  combat death always has a striker. */
export function killerOf(entry: Pick<DeathLogEntry, 'cause' | 'killer'>): DeathKiller {
  if (entry.killer === undefined || entry.killer === components.UNOWNED_KEY) {
    return entry.cause === 'combat' ? { kind: 'wild' } : null;
  }
  return { kind: 'seat', seat: entry.killer };
}

const killerKey = (killer: DeathKiller): string =>
  killer === null ? 'none' : killer.kind === 'seat' ? `seat:${killer.seat}` : 'wild';

/** The striker every death of a group shares; null when they differ, so the row names none. */
export function sharedKiller(entries: readonly DeathLogEntry[]): DeathKiller {
  const killers = entries.map(killerOf);
  const first = killers[0];
  if (first === undefined) return null;
  return killers.every((killer) => killerKey(killer) === killerKey(first)) ? first : null;
}

/** One dead person's row. */
export interface DeathLine {
  readonly kind: 'death';
  /** `d:<settler>`: entity ids are never reused. */
  readonly key: string;
  readonly entry: DeathLogEntry;
  /** The group row it is listed under while that row is open. */
  readonly group: GroupLine | null;
}

/** The deaths of one minute and cause, folded into one row that opens to list them. */
export interface GroupLine {
  readonly kind: 'group';
  /** `g:<minute>:<cause>`. */
  readonly key: string;
  /** The newest death's tick. */
  readonly tick: number;
  readonly cause: components.DeathCause;
  readonly entries: readonly DeathLogEntry[];
  readonly open: boolean;
}

/** The closing row of a log that dropped its oldest deaths. */
export interface NoteLine {
  readonly kind: 'note';
  readonly key: 'note';
}

export type LogLine = DeathLine | GroupLine | NoteLine;

/** The row a line sorts by: a group's member keeps to its group, so an open group stays together
 *  whatever the sort. */
export function leadOf(line: DeathLine | GroupLine): DeathLine | GroupLine {
  return line.kind === 'death' && line.group !== null ? line.group : line;
}

/**
 * The log's rows newest first, of the causes `filter` takes: the deaths of one minute and cause folded into
 * a group row when there are {@link GROUP_MIN_DEATHS} or more, listed under it while it is `open`. A log
 * that kept fewer deaths than the game counted ends on a note.
 */
export function logLines(
  entries: readonly DeathLogEntry[],
  filter: CauseFilter,
  open: ReadonlySet<string>,
  truncated: boolean,
): LogLine[] {
  const shown = entries.filter((entry) => filter === ALL_CAUSES || entry.cause === filter);
  const byMinute = new Map<string, DeathLogEntry[]>();
  for (const entry of shown) {
    const key = `g:${Math.floor(entry.tick / TICKS_PER_MINUTE)}:${entry.cause}`;
    const list = byMinute.get(key);
    if (list === undefined) byMinute.set(key, [entry]);
    else list.push(entry);
  }
  const newestFirst = (a: DeathLogEntry, b: DeathLogEntry): number =>
    b.tick - a.tick || b.settler - a.settler;
  const lines: LogLine[] = [];
  const placed = new Set<string>();
  for (const entry of [...shown].sort(newestFirst)) {
    const key = `g:${Math.floor(entry.tick / TICKS_PER_MINUTE)}:${entry.cause}`;
    const members = byMinute.get(key) ?? [];
    if (members.length < GROUP_MIN_DEATHS) {
      lines.push({ kind: 'death', key: `d:${entry.settler}`, entry, group: null });
      continue;
    }
    if (placed.has(key)) continue;
    placed.add(key);
    const sorted = [...members].sort(newestFirst);
    const group: GroupLine = {
      kind: 'group',
      key,
      tick: entry.tick,
      cause: entry.cause,
      entries: sorted,
      open: open.has(key),
    };
    lines.push(group);
    if (group.open) {
      for (const member of sorted)
        lines.push({ kind: 'death', key: `d:${member.settler}`, entry: member, group });
    }
  }
  if (truncated) lines.push({ kind: 'note', key: 'note' });
  return lines;
}

/** Every death the game counted, by cause, and all of them. */
export function deathTotal(deaths: Readonly<Record<components.DeathCause, number>>): number {
  return components.DEATH_CAUSES.reduce((sum, cause) => sum + deaths[cause], 0);
}

/** The log dropped its oldest deaths: the game counted more than it keeps. */
export function logTruncated(
  deaths: Readonly<Record<components.DeathCause, number>>,
  kept: readonly DeathLogEntry[],
): boolean {
  return deathTotal(deaths) > kept.length;
}
