/** What one attack of a siege sends against each targeted seat. */
interface WaveSize {
  readonly landMen: number;
  readonly ships: number;
}

/** A siege's attacks as its schedule reads them, which the IR's modules and a map document's share. */
export interface SiegeSchedule {
  readonly launches: readonly (WaveSize & { readonly atSeconds: number })[];
  readonly repeat: { readonly everySeconds: number; readonly waves: readonly WaveSize[] };
}

/** One attack of the schedule: when it launches, in seconds from match start, and what it sends. */
export interface SiegeAttack extends WaveSize {
  readonly atSeconds: number;
}

/** The attack at 0-based `index`: a scheduled launch, then one every `repeat.everySeconds` after the
 *  last of them, cycling through the repeat's waves. */
export function siegeAttack(schedule: SiegeSchedule, index: number): SiegeAttack {
  const { launches, repeat } = schedule;
  const scheduled = launches[index];
  if (scheduled !== undefined) return scheduled;
  const last = launches[launches.length - 1]?.atSeconds ?? 0;
  const later = index - launches.length;
  const wave = repeat.waves[later % repeat.waves.length] ?? { landMen: 0, ships: 0 };
  return { atSeconds: last + (later + 1) * repeat.everySeconds, landMen: wave.landMen, ships: wave.ships };
}
