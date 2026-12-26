import type { BuildingBobRow, ContentIr } from '@open-northland/content/ir/rows';
import type { SpriteLayer, TextureSource } from '@open-northland/render';
import { describe, expect, it, vi } from 'vitest';

/**
 * The building sheet loads the pages of the looks a world draws, binds each look over the pages that
 * arrived, and grows by look, so a look whose page is missing draws the default house rather than a
 * stranger's frame id.
 */

const SARACEN = 4;
const SARACEN_BMD = 'data/engine2d/bin/bobs/ls_houses_saracen.bmd';
const SARACEN_LAYER = 'ls_houses_saracen.house_saracen01';
const NEXT_LAYER = 'ls_houses_saracen.house_saracen02';
const HOME_00 = 2;
const HOME_01 = 3;

/** Which layers the stub serves; anything else 404s the way an undecoded page does. */
const served = vi.hoisted(() => ({ layers: new Set<string>(), broken: new Set<string>() }));

vi.mock('@open-northland/content/ir/load', async () => {
  class MissingAtlasError extends Error {}
  return {
    MissingAtlasError,
    loadLayer: (layer: string): Promise<SpriteLayer> => {
      if (served.broken.has(layer)) return Promise.reject(new Error(`${layer} does not decode`));
      if (!served.layers.has(layer)) return Promise.reject(new MissingAtlasError(layer));
      return Promise.resolve({
        source: {} as TextureSource,
        atlas: { width: 1, height: 1, frames: new Map() },
      });
    },
  };
});

// Test files share one module registry, so the fake above only reaches the sheet loader when that
// module is imported into a registry cleared of the real IR loader.
vi.resetModules();
const { loadBuildingSheet } = await import('@open-northland/content/sprite-sheet/buildings');
const { sandboxContent } = await import('@open-northland/world/game/sandbox/index');

const content = sandboxContent();
const lookOf = (typeId: number): number => {
  const id = content.buildingLooks.findIndex((look) => look.set === 'saracen' && look.typeId === typeId);
  if (id < 0) throw new Error(`no saracen look of type ${typeId}`);
  return id;
};
const [HOME, NEXT_HOME] = [lookOf(HOME_00), lookOf(HOME_01)];

/** The saracen record of `look` drawing bob `bobId` on the saracen page of `paletteName`. */
function body(look: number, bobId: number, paletteName = 'house_saracen01'): BuildingBobRow {
  const row = content.buildingLooks[look];
  if (row === undefined) throw new Error(`no look ${look}`);
  return {
    tribeId: SARACEN,
    typeId: row.typeId,
    level: row.stageLevels[0] ?? 0,
    bmd: SARACEN_BMD,
    paletteName,
    bobId,
    editName: row.record.editName,
  };
}

const ir: ContentIr = { buildingBobs: [body(HOME, 12), body(NEXT_HOME, 13)] };

describe('loadBuildingSheet', () => {
  it("binds a look its own record's body when its page loads", async () => {
    served.layers = new Set([SARACEN_LAYER]);
    const sheet = await loadBuildingSheet(ir, { content, load: [HOME] }, new Map());
    expect(sheet.families[SARACEN_LAYER]).toBeDefined();
    expect(sheet.binding.byLook[HOME]?.stages[0]?.bodies).toEqual([{ layer: SARACEN_LAYER, bob: 12 }]);
  });

  it('binds no body from a page that 404s, so the look draws the default house', async () => {
    served.layers = new Set();
    const sheet = await loadBuildingSheet(ir, { content, load: [HOME] }, new Map());
    expect(sheet.families[SARACEN_LAYER]).toBeUndefined();
    expect(sheet.binding.byLook[HOME]?.stages[0]?.bodies).toEqual([]);
  });

  it('fetches only the pages of the looks it loads, and grows by look with its upgrade line', async () => {
    served.layers = new Set([SARACEN_LAYER]);
    const sheet = await loadBuildingSheet(ir, { content, load: [] }, new Map());
    expect(Object.keys(sheet.families)).toEqual([]);
    expect(sheet.binding.byLook[HOME]).toBeUndefined();
    expect(await sheet.grow([HOME])).toBe(true);
    expect(Object.keys(sheet.families)).toEqual([SARACEN_LAYER]);
    // An upgrading house draws the look it rises into, so that look's art comes along.
    expect(sheet.binding.byLook[NEXT_HOME]?.stages[0]?.bodies).toEqual([{ layer: SARACEN_LAYER, bob: 13 }]);
    expect(await sheet.grow([HOME])).toBe(false);
  });

  it('draws none of the looks asked together until each has its page, and all of them at the next ask', async () => {
    const twoPages: ContentIr = {
      buildingBobs: [body(HOME, 12), body(NEXT_HOME, 13, 'house_saracen02')],
    };
    served.layers = new Set([SARACEN_LAYER, NEXT_LAYER]);
    served.broken = new Set([NEXT_LAYER]);
    const sheet = await loadBuildingSheet(twoPages, { content, load: [] }, new Map());
    await expect(sheet.grow([HOME])).rejects.toThrow(NEXT_LAYER);
    expect(sheet.binding.byLook[HOME]).toBeUndefined();
    served.broken = new Set();
    expect(await sheet.grow([HOME])).toBe(true);
    expect(sheet.binding.byLook[HOME]?.stages[0]?.bodies).toEqual([{ layer: SARACEN_LAYER, bob: 12 }]);
    expect(sheet.binding.byLook[NEXT_HOME]?.stages[0]?.bodies).toEqual([{ layer: NEXT_LAYER, bob: 13 }]);
  });
});
