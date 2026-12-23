import { jobCanPray } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

describe.runIf(hasRealIr())('religion over generated content', () => {
  it('allows manual prayer independently of the autonomous religion flag', async () => {
    const { real } = await loadContentUnderTest();
    for (const name of ['joiner', 'armorer', 'smith', 'sewer', 'civilian']) {
      const job = real.jobs.find((row) => row.id === name);
      expect(jobCanPray(real.jobs, job?.typeId ?? null), name).toBe(true);
      expect(systems.jobNeedsReligion(real, job?.typeId ?? null), name).toBe(name !== 'civilian');
    }
    for (const job of real.jobs.filter((row) => row.id === 'woman' || row.id.startsWith('soldier_'))) {
      expect(jobCanPray(real.jobs, job.typeId), job.id).toBe(false);
    }
  });
});
