import { describe, expect, it } from 'vitest';
import { collectReport, isComplete, reportMissing, reportNote } from '../src/report.js';

describe('collectReport', () => {
  it('counts a run with a missing deliverable as incomplete and one with only a note as complete', async () => {
    const skipped = await collectReport(async () => reportMissing('gui', 'cursor MouseNormal', 'unreadable'));
    expect(skipped.report.missing).toEqual([
      { stage: 'gui', subject: 'cursor MouseNormal', reason: 'unreadable' },
    ]);
    expect(isComplete(skipped.report)).toBe(false);

    const noted = await collectReport(async () => reportNote('gui: overlay left out'));
    expect(noted.report).toEqual({ missing: [], notes: ['gui: overlay left out'] });
    expect(isComplete(noted.report)).toBe(true);
  });

  it('keeps the reports of concurrent runs apart', async () => {
    const run = async (subject: string): Promise<string> => {
      await Promise.resolve();
      reportMissing('maps', subject, 'broken');
      await Promise.resolve();
      reportNote(`note ${subject}`);
      return subject;
    };
    const [a, b] = await Promise.all([collectReport(() => run('a')), collectReport(() => run('b'))]);
    expect(a.result).toBe('a');
    expect(a.report).toEqual({
      missing: [{ stage: 'maps', subject: 'a', reason: 'broken' }],
      notes: ['note a'],
    });
    expect(b.report).toEqual({
      missing: [{ stage: 'maps', subject: 'b', reason: 'broken' }],
      notes: ['note b'],
    });
  });
});
