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
});
