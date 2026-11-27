import { encodeTerrain } from '@open-northland/data/map-format';
import { exportSaveGame, Simulation } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { testContent } from '../../../../../sim/test/fixtures/content.js';
import { verifyMapDocuments } from '../../../../src/content/transfer/index.js';
import { validateNetworkSave } from '../../../../src/entries/main-menu/network/save.js';
import { messages } from '../../../../src/i18n/index.js';
import { decodedTerrain } from '../../../support/world-maps.js';

/** The room's copy of an 8 x 8 meadow map. */
const FOREST = verifyMapDocuments(
  'forest',
  JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(8, 8)))),
  null,
);

it('refuses a save taken on other rules of the room map, saying the map changed since', async () => {
  const save = exportSaveGame(new Simulation({ seed: 1, content: testContent() }), {
    mapId: FOREST.mapId,
    mapRulesFingerprint: 'd0'.repeat(32),
  });
  await expect(validateNetworkSave(save, FOREST)).rejects.toThrow(messages().hud.loadErrors.mapChanged);
});
