import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VERTEX_PALETTE_ENTRIES, VertexPalette } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { scriptLandscapeTypes } from '../../../src/content/map/script-landscape.js';
import { resolveMissionScript } from '../../../src/game/world/mission-script.js';
import { contentDir, hasRealIr, rawIrUnderTest } from '../helpers.js';
import { realLoweredScripts } from '../real-map-world.js';

/** The SHA-256 of the `vertexcolors` palette as JSON: maps name its colours by index, so its colours
 *  are the format's, kept as a digest rather than as the pack's own values. */
const PALETTE_SHA256 = 'eb7690f1073d0efc9c755376c771efaa46a3336269bef99b7d382f1ebd835187';

describe.runIf(hasRealIr())('script landscape content joins', () => {
  it('resolves every authored SetLandscape to a numeric catalog graphic', () => {
    const ir = rawIrUnderTest() as ContentIr;
    const ids = new Set(scriptLandscapeTypes(ir).map((type) => type.typeId));
    let placements = 0;
    for (const [mapId, { script }] of realLoweredScripts()) {
      for (const mission of resolveMissionScript(script.missions, ir).script.missions) {
        for (const op of mission.results) {
          if (op.opcode !== 'SetLandscape') continue;
          expect(ids.has(op.landscape), `${mapId}: unresolved landscape`).toBe(true);
          placements++;
        }
      }
    }
    expect(placements).toBeGreaterThan(0);
  });

  const palettePath = resolve(contentDir(), 'terrain-palettes/vertexcolors.json');
  it.skipIf(!existsSync(palettePath))(
    'ships the vertex palette as 256 RGB entries rather than a grayscale ramp',
    () => {
      const palette = VertexPalette.parse(JSON.parse(readFileSync(palettePath, 'utf8')));
      expect(palette.some((rgb) => ((rgb >> 16) & 255) !== (rgb & 255))).toBe(true);
      // The scene lighting reads a node never tinted as entry 0, so it must be the neutral grey.
      expect(palette[0]).toBe(0x808080);
    },
  );

  it.skipIf(!existsSync(palettePath))(
    "keeps the colours every map's tints and tint lines index by number, a table no pack may change",
    () => {
      const palette = VertexPalette.parse(JSON.parse(readFileSync(palettePath, 'utf8')));
      expect(palette).toHaveLength(VERTEX_PALETTE_ENTRIES);
      expect(createHash('sha256').update(JSON.stringify(palette)).digest('hex')).toBe(PALETTE_SHA256);
    },
  );
});
