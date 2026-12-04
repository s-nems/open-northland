import { TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { MissionInfoRow } from '../../../src/game/map/info-lines.js';
import { createSiegeRows, siegeCountdownLines } from '../../../src/view/escalation/countdown.js';

const COPY = { nextAttack: 'Next attack in {time}', attackRunning: 'Attack under way' };
const between = (nextAttackTick: number) =>
  ({ wave: 1, attackRunning: false, attackEndsByTick: null, nextAttackTick, scheduleLive: true }) as const;

describe('siegeCountdownLines', () => {
  it('counts down to the next launch on game ticks, under the running line while an attack runs', () => {
    const tick = 100 * TICKS_PER_SECOND;
    const next = between(tick + 90 * TICKS_PER_SECOND);
    expect(siegeCountdownLines(next, tick, COPY)).toEqual(['Next attack in 01:30']);
    expect(siegeCountdownLines({ ...next, attackRunning: true, attackEndsByTick: tick }, tick, COPY)).toEqual(
      ['Attack under way', 'Next attack in 01:30'],
    );
    expect(siegeCountdownLines(null, tick, COPY)).toBeNull();
  });

  it('drops the next-attack line once the schedule is dead, keeping a running attack’s line', () => {
    const tick = 100 * TICKS_PER_SECOND;
    const dead = { ...between(tick + 90 * TICKS_PER_SECOND), scheduleLive: false };
    expect(siegeCountdownLines(dead, tick, COPY)).toEqual([]);
    expect(siegeCountdownLines({ ...dead, attackRunning: true, attackEndsByTick: tick }, tick, COPY)).toEqual(
      ['Attack under way'],
    );
  });
});

describe('createSiegeRows', () => {
  it('leads the rows with the line and keeps the same list while nothing changed', () => {
    const lead = createSiegeRows();
    const rows: readonly MissionInfoRow[] = [{ kind: 'text', text: 'goal' }];
    const first = lead(rows, ['Attack under way', 'Next attack in 01:30']);
    expect(first).toEqual([
      { kind: 'text', text: 'Attack under way' },
      { kind: 'text', text: 'Next attack in 01:30' },
      ...rows,
    ]);
    expect(lead(rows, ['Attack under way', 'Next attack in 01:30'])).toBe(first);
    expect(lead(rows, ['Attack under way', 'Next attack in 01:29'])).not.toBe(first);
    expect(lead(rows, null)).toBe(rows);
  });
});
