import { BUSH_FRUITS_GFX, sandboxLandscapeGfx } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/** The record the sandbox's berry bushes draw. */
const BUSH_FRUITS_NAME = 'bush 01 fruits';
/** The sandbox's own resource records, which no record of the content stands behind. */
const SANDBOX_ONLY_PREFIX = 'sandbox ';

interface GfxRow {
  readonly index: number;
  readonly editName?: string | undefined;
  readonly logicType: number;
}

describe.skipIf(!hasRealIr())('the sandbox catalogue over the content', () => {
  it('keeps every real landscape record at the index and logic type the content gives it', () => {
    const real = (rawIrUnderTest() as { readonly landscapeGfx: readonly GfxRow[] }).landscapeGfx;
    const byIndex = new Map(real.map((row) => [row.index, row]));
    const sandbox: GfxRow[] = sandboxLandscapeGfx().filter(
      (row) => row.editName?.startsWith(SANDBOX_ONLY_PREFIX) !== true,
    );
    const pairs = sandbox.map(({ index, editName, logicType }) => [index, editName, logicType]);
    const found = sandbox.map(({ index }) => {
      const row = byIndex.get(index);
      return [index, row?.editName, row?.logicType];
    });
    expect(found).toEqual(pairs);
    expect(byIndex.get(BUSH_FRUITS_GFX)?.editName).toBe(BUSH_FRUITS_NAME);
  });
});
