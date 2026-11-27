import { type ExportSaveOptions, exportSaveGame, type SaveGame, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { replayPlan } from '../../../src/view/runtime/sub-missions.js';

const sim = new Simulation({ seed: 3, content: testContent() });
const save = (options: ExportSaveOptions): SaveGame => exportSaveGame(sim, options);

describe('replayPlan', () => {
  it('replays this map under a new seed with the settings changed in play', async () => {
    const params = new URLSearchParams('map=saga&player=1&seed=42&lang=pl');
    const plan = replayPlan(params, undefined, undefined);
    params.set('lang', 'eng');
    expect(plan?.scope).toBe('thisMap');
    expect(await plan?.prepare()).toBe('?map=saga&player=1&lang=eng');
  });

  it('offers no replay of a sub-mission it cannot restart', () => {
    const main = save({ mapId: 'saga', entry: '?map=saga' });
    expect(replayPlan(new URLSearchParams('map=isle'), main, undefined)).toBeNull();
  });
});
