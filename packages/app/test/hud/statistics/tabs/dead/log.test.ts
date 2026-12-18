import { components, type DeathLogEntry, type Entity, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  ALL_CAUSES,
  killerOf,
  logLines,
  logTruncated,
  sharedKiller,
} from '../../../../../src/hud/statistics/tabs/dead/log.js';

const MINUTE = TICKS_PER_MINUTE;
let nextSettler = 1;
const death = (tick: number, cause: components.DeathCause, killer?: number): DeathLogEntry => ({
  tick,
  settler: nextSettler++ as Entity,
  tribe: 0,
  jobType: null,
  kind: 'civilian',
  cause,
  ...(killer === undefined ? {} : { killer }),
});

const keys = (lines: ReturnType<typeof logLines>): string[] =>
  lines.map((line) =>
    line.kind === 'death' ? `${line.group === null ? '' : '  '}${line.entry.tick}` : line.key,
  );

describe('the log of the dead', () => {
  it('folds three or more deaths of one minute and cause into a group that opens to list them', () => {
    const minute = 45 * MINUTE;
    const entries = [
      death(minute + 1, 'combat', 1),
      death(minute + 2, 'combat', 1),
      death(minute + 3, 'combat', 1),
      death(minute + 4, 'starvation'),
      death(minute + 5, 'starvation'),
      death(2 * minute, 'other'),
    ];
    const group = `g:45:combat`;
    expect(keys(logLines(entries, ALL_CAUSES, new Set(), false))).toEqual([
      `${2 * minute}`,
      `${minute + 5}`,
      `${minute + 4}`,
      group,
    ]);
    expect(keys(logLines(entries, ALL_CAUSES, new Set([group]), false))).toEqual([
      `${2 * minute}`,
      `${minute + 5}`,
      `${minute + 4}`,
      group,
      `  ${minute + 3}`,
      `  ${minute + 2}`,
      `  ${minute + 1}`,
    ]);
    expect(keys(logLines(entries, 'starvation', new Set(), false))).toEqual([
      `${minute + 5}`,
      `${minute + 4}`,
    ]);
  });

  it('ends on a note only when the game counted more deaths than the log keeps', () => {
    const kept = [death(MINUTE, 'other')];
    const deaths = { combat: 0, starvation: 0, drowned: 0, other: 1 };
    expect(logTruncated(deaths, kept)).toBe(false);
    expect(logTruncated({ ...deaths, combat: 5 }, kept)).toBe(true);
    expect(logLines(kept, ALL_CAUSES, new Set(), true).at(-1)?.kind).toBe('note');
  });

  it('names a blow no seat struck the wild, and a group only the killer its deaths share', () => {
    expect(killerOf(death(1, 'combat', components.UNOWNED_KEY))).toEqual({ kind: 'wild' });
    expect(killerOf(death(1, 'drowned', 2))).toEqual({ kind: 'seat', seat: 2 });
    expect(killerOf(death(1, 'starvation'))).toBeNull();
    expect(sharedKiller([death(1, 'combat', 1), death(2, 'combat', 1)])).toEqual({ kind: 'seat', seat: 1 });
    expect(sharedKiller([death(1, 'combat', 1), death(2, 'combat', 2)])).toBeNull();
  });
});
