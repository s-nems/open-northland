import { WONDERS } from '@open-northland/content/catalog/wonders';
import { defaultLook } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

interface WonderIr {
  readonly buildings: readonly { readonly typeId: number; readonly id: string; readonly kind: string }[];
  readonly buildingLooks: readonly {
    readonly typeId: number;
    readonly stageLevels: readonly number[];
    readonly mapOnly?: true;
  }[];
}

describe.runIf(hasRealIr())('the committed wonder table', () => {
  it('names every wonder the IR defines with the stages its default look draws', () => {
    const ir = rawIrUnderTest() as WonderIr;
    const fromIr = ir.buildings
      .filter((b) => b.kind === 'wonder')
      .map(({ typeId, id }) => {
        const look = defaultLook(ir.buildingLooks.filter((row) => row.typeId === typeId));
        return { typeId, id, levels: look?.stageLevels.length ?? 0 };
      });
    expect(fromIr).toEqual(WONDERS);
  });
});
