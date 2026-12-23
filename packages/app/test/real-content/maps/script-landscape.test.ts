import { createHash } from 'node:crypto';
import { VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/** The SHA-256 of the `vertexcolors` palette as JSON: original maps name its colours by index, and
 *  conversion turns each into its colour, so the table is kept as a digest rather than as the pack's
 *  own values. */
const PALETTE_SHA256 = 'eb7690f1073d0efc9c755376c771efaa46a3336269bef99b7d382f1ebd835187';

/** The IR's `vertexPalette` lane, which the app's view of the IR leaves out. */
const paletteUnderTest = (): readonly number[] =>
  (rawIrUnderTest() as { readonly vertexPalette?: readonly number[] }).vertexPalette ?? [];

describe.runIf(hasRealIr())('the vertex palette of the content', () => {
  it("keeps the colours original maps' tint numbers convert to, a table no pack may change", () => {
    const palette = paletteUnderTest();
    expect(palette).toHaveLength(VERTEX_PALETTE_ENTRIES);
    expect(createHash('sha256').update(JSON.stringify(palette)).digest('hex')).toBe(PALETTE_SHA256);
  });
});
