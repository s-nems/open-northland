import { type MapEscalationView, TICKS_PER_SECOND } from '@open-northland/sim';
import { formatCountdown } from '../../game/map/countdown.js';
import type { MissionInfoRow } from '../../game/map/info-lines.js';
import { formatMessage } from '../../i18n/index.js';

export interface CountdownCopy {
  /** Takes `{time}`. */
  readonly nextAttack: string;
  readonly attackRunning: string;
}

/** The goal panel's siege lines at `tick`, on game time so they follow the speed and the pause: the
 *  countdown to the next launch while the schedule is live, under the running-attack line while an
 *  attack runs; null on a map without a siege. */
export function siegeCountdownLines(
  view: MapEscalationView | null,
  tick: number,
  copy: CountdownCopy,
): readonly string[] | null {
  if (view === null) return null;
  const lines = view.attackRunning ? [copy.attackRunning] : [];
  if (view.scheduleLive) {
    const time = formatCountdown((view.nextAttackTick - tick) / TICKS_PER_SECOND);
    lines.push(formatMessage(copy.nextAttack, { time }));
  }
  return lines;
}

/** `rows` led by the siege lines, keeping the last answer while neither input changed so the goal
 *  panel sees the same list. */
export function createSiegeRows(): (
  rows: readonly MissionInfoRow[],
  lines: readonly string[] | null,
) => readonly MissionInfoRow[] {
  let lastRows: readonly MissionInfoRow[] | null = null;
  let lastLines: readonly string[] = [];
  let answer: readonly MissionInfoRow[] = [];
  return (rows, lines) => {
    if (lines === null) return rows;
    const same = lines.length === lastLines.length && lines.every((line, i) => line === lastLines[i]);
    if (rows !== lastRows || !same) {
      lastRows = rows;
      lastLines = lines;
      answer = [...lines.map((text): MissionInfoRow => ({ kind: 'text', text })), ...rows];
    }
    return answer;
  };
}
