import { describe, expect, it } from 'vitest';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import { tintedSample } from '../../../../../src/editor/layers/tints.js';
import { mapKinds, meanColour } from '../../../../../src/editor/stages/objects/tint/samples.js';

const WIDTH = 8;
const NODE_WIDTH = WIDTH * 2;
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
const node = (hx: number, hy: number): number => hy * NODE_WIDTH + hx;

describe('the samples of „Barwa” on objects', () => {
  it('offers the map’s kinds the commonest first, each at the highest level it stands at', () => {
    const { model, terrain } = openGround(uniformGround(WIDTH, 6, 'meadow green', 'meadow 01'));
    const edit = model.editTerrain(null);
    for (const [hx, hy, name, level] of [
      [1, 1, 'stone', 1],
      [3, 1, 'tree', 2],
      [5, 1, 'tree', 4],
    ] as const) {
      edit.set('objectType', node(hx, hy), edit.nameIndex('objects', name));
      edit.set('objectLevel', node(hx, hy), level);
    }
    edit.finish(STEP);
    expect(mapKinds(terrain)).toEqual([
      { name: 'tree', level: 4 },
      { name: 'stone', level: 1 },
    ]);
  });

  it('takes a picture’s colour from the pixels at least half seen', () => {
    const pixels = Uint8ClampedArray.of(200, 100, 0, 255, 100, 50, 0, 255, 255, 255, 255, 10);
    expect(meanColour(pixels)).toBe(0x964b00);
    expect(meanColour(Uint8ClampedArray.of(255, 255, 255, 0))).toBeNull();
  });

  it('brightens a sample only where it may: a standing object keeps each channel at most its own', () => {
    const sample = 0x404040;
    const brighter = 0xff8040;
    expect(tintedSample(sample, brighter)).toBe(0x804020);
    expect(tintedSample(sample, brighter, false)).toBe(0x404020);
  });
});
