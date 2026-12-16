import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PLACING_PAPER_KINDS } from '@open-northland/sim';
import { paperOfSpecialItem } from '@open-northland/world/game/map/starting-papers';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr, loadContentUnderTest } from '../helpers.js';
import { realLoweredScripts } from '../real-map-world.js';

/**
 * Pin the `[specialItems]` starting papers against the real decoded maps: every authored row must name a
 * kind the papers page can spend and a house the content knows, else a map's opening papers would sit
 * inert or place nothing.
 */

describe.runIf(hasRealIr() && existsSync(resolve(contentDir(), 'maps')))(
  'starting papers on real maps',
  () => {
    it('every authored row spends on a placement and names a house the content builds', async () => {
      const { merge } = await loadContentUnderTest();
      const houses = new Set(merge.content.buildings.map((b) => b.typeId));
      let rows = 0;
      for (const [file, { script }] of realLoweredScripts()) {
        for (const row of script.specialItems) {
          rows++;
          const paper = paperOfSpecialItem(row);
          expect(paper, `${file}: ${JSON.stringify(row)}`).toBeDefined();
          if (paper === undefined) continue;
          expect(PLACING_PAPER_KINDS.has(paper.kind), `${file}: ${paper.kind}`).toBe(true);
          if (paper.kind !== 'placeAny')
            expect(houses.has(paper.param), `${file}: house ${paper.param}`).toBe(true);
        }
      }
      expect(rows).toBeGreaterThan(0);
    });
  },
);
