import { verifyMapDocuments } from '@open-northland/content/transfer/index';
import { messages } from '@open-northland/i18n';
import { encodeTerrain } from '@open-northland/map-format';
import { exportSaveGame, Simulation } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import { testContent } from '../../../../../sim/test/fixtures/content.js';
import { validateNetworkSave } from '../../../../src/entries/main-menu/network/save.js';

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
