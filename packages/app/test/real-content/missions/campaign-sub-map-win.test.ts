import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CampaignIndex } from '@open-northland/data';
import { describe, expect, it, vi } from 'vitest';
import { readCampaignProgress } from '../../../src/campaign/progress.js';
import { createCampaignRuntime } from '../../../src/campaign/runtime.js';
import { worldTokenOf } from '../../../src/view/runtime/save-load/world-names.js';
import { memoryStorage } from '../../support/campaign.js';
import { contentDir, hasRealIr, servedStem } from '../helpers.js';
import { realMapScript } from '../real-map-world.js';

/** The saga's last stage, whose first sub-map the person wins with `MissionWon`. */
const LAST_STAGE = 'saga-campaign_04_05';
const SUB_MAP = 's1';
const SAGA = 'saga';
const PERSON = 0;

describe.runIf(hasRealIr())("a win in the saga's last stage", () => {
  it('completes the campaign on the stage itself, never in its sub-map', () => {
    const index = CampaignIndex.parse(
      JSON.parse(readFileSync(resolve(contentDir(), 'campaigns-index.json'), 'utf8')),
    );
    const saga = index.campaigns.find((campaign) => campaign.id === SAGA);
    if (saga === undefined) throw new Error('no saga campaign');
    expect(saga.stages.at(-1)?.mapId).toBe(LAST_STAGE);
    const results = realMapScript(servedStem(LAST_STAGE, SUB_MAP))?.missions.flatMap(
      (mission) => mission.results,
    );
    expect(results?.some((result) => result.opcode === 'MissionWon')).toBe(true);
    const completesFrom = (world: string | null): boolean => {
      const storage = memoryStorage();
      const runtime = createCampaignRuntime({
        campaign: saga,
        language: 'pol',
        ...(world === null ? {} : { worldToken: world }),
        localPlayer: PERSON,
        storage,
        pause: vi.fn(),
        resume: vi.fn(),
        play: vi.fn(async () => undefined),
        exit: vi.fn(),
        failed: vi.fn(),
        signal: new AbortController().signal,
      });
      runtime.events([{ kind: 'playerWon', player: PERSON }], vi.fn());
      return readCampaignProgress(saga, storage).completed;
    };
    expect(completesFrom(worldTokenOf({ mapId: LAST_STAGE, subMapId: SUB_MAP }))).toBe(false);
    expect(completesFrom(worldTokenOf({ mapId: LAST_STAGE, subMapId: null }))).toBe(true);
  });
});
