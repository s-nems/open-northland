import { createHash } from 'node:crypto';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { NEUTRAL_TINT, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import { resolveMissionScript } from '@open-northland/world/game/world/mission-script';
import { scriptLandscapeTypes } from '@open-northland/world/game/world/script-landscape';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';
import { realLoweredScripts } from '../real-map-world.js';

/** The SHA-256 of the `vertexcolors` palette as JSON: original maps name its colours by index, and
 *  conversion turns each into its colour, so the table is kept as a digest rather than as the pack's
 *  own values. */
const PALETTE_SHA256 = 'eb7690f1073d0efc9c755376c771efaa46a3336269bef99b7d382f1ebd835187';

/** The IR's `vertexPalette` lane, which the app's view of the IR leaves out. */
const paletteUnderTest = (): readonly number[] =>
  (rawIrUnderTest() as { readonly vertexPalette?: readonly number[] }).vertexPalette ?? [];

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

  it('reads the vertex palette as 256 RGB entries rather than a grayscale ramp', () => {
    const palette = paletteUnderTest();
    expect(palette.some((rgb) => ((rgb >> 16) & 255) !== (rgb & 255))).toBe(true);
    // An original map's entry 0 is no tint, so it must be the neutral grey.
    expect(palette[0]).toBe(NEUTRAL_TINT);
  });

  it("keeps the colours original maps' tint numbers convert to, a table no pack may change", () => {
    const palette = paletteUnderTest();
    expect(palette).toHaveLength(VERTEX_PALETTE_ENTRIES);
    expect(createHash('sha256').update(JSON.stringify(palette)).digest('hex')).toBe(PALETTE_SHA256);
  });
});
