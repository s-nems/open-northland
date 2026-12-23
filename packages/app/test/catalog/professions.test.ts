import { PROFESSIONS } from '@open-northland/content/catalog/professions';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';

describe('profession catalog + i18n', () => {
  it('offers every profession as a job that setJob can actually assign (no dead picker rows)', () => {
    // `setJob` silently no-ops a jobType absent from `content.jobs` (packages/sim), so every catalog
    // profession MUST be present in the sandbox content - this is the guard against a click that does nothing.
    const jobs = new Set(sandboxContent().jobs.map((j) => j.typeId));
    for (const p of PROFESSIONS) {
      expect(jobs.has(p.jobType), `profession "${p.key}" (job ${p.jobType}) missing from content.jobs`).toBe(
        true,
      );
    }
  });
});
