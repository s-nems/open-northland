import { describe, expect, it } from 'vitest';
import { makeBrightnessField } from '../../../src/data/terrain/index.js';
import { padLaneRows } from '../../../src/gpu/terrain/index.js';

describe('makeBrightnessField.brightnessAt', () => {
  // 3×2 grid, row-major: row0 = [0, 127, 254], row1 = [127, 127, 127].
  const field = makeBrightnessField([0, 127, 254, 127, 127, 127], 3, 2);

  it('bilinearly interpolates fractional positions (the border fade ramps across the last cells)', () => {
    // Halfway between col 0 (0) and col 1 (127) → 63.5/127 = 0.5.
    expect(field.brightnessAt(0.5, 0)).toBeCloseTo(0.5, 6);
    // Down a column: halfway between (0,0)=0 and (0,1)=127 → 0.5.
    expect(field.brightnessAt(0, 0.5)).toBeCloseTo(0.5, 6);
  });

  it('clamps to the map edge (a sample past an edge repeats the boundary cell)', () => {
    expect(field.brightnessAt(-1, 0)).toBe(field.brightnessAt(0, 0));
    expect(field.brightnessAt(5, 1)).toBe(field.brightnessAt(2, 1));
  });
});

describe('padLaneRows - the R8 upload alignment padding', () => {
  it('pads each row to the alignment by replicating the last column (clamp-preserving)', () => {
    // Each row gains one replica of its last value: an unpadded upload shears under WebGL's default
    // UNPACK_ALIGNMENT of 4 (observation).
    const { data, paddedWidth } = padLaneRows([1, 2, 3, 4, 5, 6], 3, 2, 4);
    expect(paddedWidth).toBe(4);
    expect([...data]).toEqual([1, 2, 3, 3, 4, 5, 6, 6]);
  });
});
