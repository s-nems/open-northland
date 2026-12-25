import type { CustomItem, CustomPeople } from '@open-northland/data';
import { encodePng } from '@open-northland/formats/png';
import { afterEach, describe, expect, it } from 'vitest';
import { clearLocalAtlasSources } from '../../src/atlas-sheet/index.js';
import { clearLocalBobAtlases, loadAtlasManifest, loadServedBobAtlas } from '../../src/bob-atlases.js';
import { registerMapGraphics } from '../../src/map-graphics/register.js';

/** A minimal readable BMD with one empty bob (the shape custom graphics keep). */
const BMD = Uint8Array.from([
  244, 3, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 233, 3, 0, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 233, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 233, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
]);
const ASSET = '42a1e3a0534c0883';
const PALETTE = Buffer.from(new Uint8Array(768)).toString('base64');
const GROUND_ASSET = 'ground1';

const people = (graphic: 'body' | 'shadow'): CustomPeople => ({
  id: 'volk-gfx',
  typeId: 9001,
  name: 'Volk Gfx',
  base: 'viking',
  names: { kind: 'own', male: ['Arne'], female: ['Bera'] },
  settlerArt:
    graphic === 'body'
      ? {
          graphics: [
            {
              asset: ASSET,
              source: 'cr_hum_body_22.bmd',
              palettes: [{ name: 'test_human_00', palette: PALETTE }],
              shadow: false,
            },
          ],
        }
      : {
          graphics: [{ asset: ASSET, source: 'cr_hum_body_22_s.bmd', palettes: [], shadow: true }],
        },
  buildings: { allowed: [], looks: [] },
});

afterEach(() => {
  clearLocalBobAtlases();
  clearLocalAtlasSources();
});

describe('map graphics registration', () => {
  it('registers a body as indexed and with the base graphic palettes', async () => {
    await registerMapGraphics([people('body')], async (id) => (id === ASSET ? BMD : null));
    const indexed = await loadServedBobAtlas(`${ASSET}.indexed`);
    expect(indexed).not.toBeNull();
    expect(indexed?.sheet.palette).toBeUndefined();
    const recoloured = await loadServedBobAtlas(`${ASSET}.test_human_00`);
    expect(recoloured?.sheet.palette).toBe(PALETTE);
    expect(recoloured?.sheet.imageEncoding).toBe('index-coverage-png');
  });

  it('registers a shadow under its own palette-less stem', async () => {
    await registerMapGraphics([people('shadow')], async (id) => (id === ASSET ? BMD : null));
    const shadow = await loadServedBobAtlas(`${ASSET}.shadow`);
    expect(shadow).not.toBeNull();
    expect(shadow?.sheet.palette).toBeUndefined();
  });

  it('skips a missing or unreadable graphic without failing', async () => {
    await registerMapGraphics([people('body')], async () => null);
    expect(await loadServedBobAtlas(`${ASSET}.indexed`)).toBeNull();
    await registerMapGraphics([people('body')], async () => Uint8Array.from([1, 2, 3]));
    expect(await loadServedBobAtlas(`${ASSET}.indexed`)).toBeNull();
  });

  it('registers an item ground picture as a single centred RGBA frame', async () => {
    const png = await encodePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(255) });
    const item: CustomItem = {
      id: 'custom-brew',
      typeId: 1001,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      ground: { kind: 'picture', asset: GROUND_ASSET },
    };
    await registerMapGraphics(undefined, async (id) => (id === GROUND_ASSET ? png : null), [item]);
    const stem = `map-item-ground-${GROUND_ASSET}`;
    const atlas = await loadServedBobAtlas(stem);
    expect(atlas?.sheet.image).toBe(stem);
    const manifest = await loadAtlasManifest(stem);
    expect(manifest?.width).toBe(2);
    expect(manifest?.height).toBe(2);
    expect(manifest?.frames).toEqual([
      { bobId: 0, rect: { x: 0, y: 0, width: 2, height: 2 }, offsetX: -1, offsetY: -1 },
    ]);
  });

  it('skips a missing or unreadable item ground picture', async () => {
    const item: CustomItem = {
      id: 'custom-brew',
      typeId: 1001,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      ground: { kind: 'picture', asset: GROUND_ASSET },
    };
    await registerMapGraphics(undefined, async () => null, [item]);
    expect(await loadServedBobAtlas(`map-item-ground-${GROUND_ASSET}`)).toBeNull();
    await registerMapGraphics(undefined, async () => Uint8Array.from([1, 2, 3]), [item]);
    expect(await loadServedBobAtlas(`map-item-ground-${GROUND_ASSET}`)).toBeNull();
  });
});
