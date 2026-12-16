import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as irLoader from '@open-northland/content/ir/load';
import type { ContentIr } from '@open-northland/content/ir/rows';
import * as realContent from '@open-northland/content/real-content';
import { verifyMapDocuments } from '@open-northland/content/transfer/documents';
import { mapLobbySlots } from '@open-northland/data';
import { exportSaveGame } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateNetworkSave } from '../../../src/entries/main-menu/network/save.js';
import { contentDir, hasRealIr, loadContentUnderTest, rawIrUnderTest, servedTerrain } from '../helpers.js';
import { realLoweredScript } from '../real-map-world.js';

/** A multiplayer map whose missions name the authored Viking tribe, so a chosen nation rewrites them. */
const MAP = 'bogata_kotlina';
const FRANK = 2;
const OPENING_TICKS = 5;

describe.runIf(hasRealIr())('a single-player save offered to a network room', () => {
  afterEach(() => vi.restoreAllMocks());

  it('validates against the missions its chosen nation played', async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const { merge } = await loadContentUnderTest();
    vi.spyOn(irLoader, 'loadIr').mockResolvedValue(ir);
    vi.spyOn(realContent, 'loadRuntimeRealContent').mockResolvedValue(merge);
    const read = (suffix: string): unknown =>
      JSON.parse(readFileSync(resolve(contentDir(), 'maps', `${MAP}${suffix}`), 'utf8'));
    const map = servedTerrain(MAP);
    const lowered = realLoweredScript(MAP);
    if (lowered === null) throw new Error(`${MAP} ships no script`);
    const { script, entities } = lowered;
    const seat = mapLobbySlots(script).find((slot) => slot.claimable && !slot.hidden);
    if (seat === undefined) throw new Error(`${MAP} has no claimable seat`);
    const entry = `map=${MAP}&player=${seat.player}&tribes=${seat.player}:${FRANK}`;
    const sim = buildMapWorldFromInputs({
      map,
      ir,
      script,
      entities,
      content: merge.content,
      session: mapSession(new URLSearchParams(entry), mapLobbySlots(script)),
      missions: null,
      save: null,
    }).sim;
    sim.run(OPENING_TICKS);
    const save = exportSaveGame(sim, { mapId: MAP, entry });

    await expect(
      validateNetworkSave(
        save,
        verifyMapDocuments(MAP, read('.terrain.json'), read('.script.json'), {
          texts: read('.texts.json'),
          briefing: read('.briefing.json'),
          meta: read('.meta.json'),
        }),
      ),
    ).resolves.toBeDefined();
  });
});
