import { describe, expect, it } from 'vitest';
import {
  decodeIndexSet,
  decodeLane,
  encodeIndexSet,
  encodeLane,
  type Lane,
  LaneError,
} from '../../src/map-format/lanes.js';

const U8_MAX = 0xff;
const U16_MAX = 0xffff;
const U32_MAX = 0xffff_ffff;

/** Standard base64 of hand-packed little-endian bytes. */
function packed(bytes: readonly number[]): string {
  return btoa(String.fromCharCode(...bytes));
}

function column(length: number) {
  return { kind: 'column', length } as const;
}

function refusal(decode: () => unknown): LaneError {
  try {
    decode();
  } catch (error) {
    if (error instanceof LaneError) return error;
    throw error;
  }
  throw new Error('the lane was accepted');
}

describe('lane codec', () => {
  it('packs values little-endian at the narrowest width that holds the largest, and reads them back', () => {
    expect(encodeLane([1, 0x0203])).toEqual({ encoding: 'u16', data: 'AQADAg==' });
    const cases = [
      { values: [0, 7, U8_MAX], encoding: 'u8' },
      { values: [U8_MAX + 1, 3, U16_MAX], encoding: 'u16' },
      { values: [U16_MAX + 1, 0, U32_MAX], encoding: 'u32' },
      { values: [], encoding: 'u8' },
    ] as const;
    for (const { values, encoding } of cases) {
      const lane = encodeLane(values);
      expect(lane.encoding).toBe(encoding);
      expect([...decodeLane(lane, column(values.length), { max: U32_MAX }, 'lane')]).toEqual(values);
    }
  });

  it('reads a lane written wider than needed as the same values', () => {
    const lane: Lane = { encoding: 'u32', data: packed([1, 0, 0, 0, 200, 0, 0, 0]) };
    const values = decodeLane(lane, column(2), { max: U8_MAX }, 'elevation');
    expect(values).toBeInstanceOf(Uint8Array);
    expect([...values]).toEqual([1, 200]);
  });

  it('refuses a lane whose bytes do not fill its shape, with both counts', () => {
    const cells = { kind: 'cell', width: 3, height: 2 } as const;
    const truncated = encodeLane([1, 2, 3, 4, 5, U16_MAX]).data.slice(0, -4);
    expect(
      refusal(() => decodeLane({ encoding: 'u16', data: truncated }, cells, { max: U16_MAX }, 'ground.a'))
        .message,
    ).toBe('ground.a: 9 bytes decoded, 6 u16 values need 12');
    const short = encodeLane([1, 2, 3, 4, 5]);
    expect(refusal(() => decodeLane(short, cells, { max: U8_MAX }, 'elevation')).message).toBe(
      'elevation: 5 bytes decoded, 6 u8 values need 6',
    );
  });

  it('refuses a value outside its bound, naming the cell on a cell lane and the index otherwise', () => {
    const cells = { kind: 'cell', width: 3, height: 2 } as const;
    const error = refusal(() => decodeLane(encodeLane([0, 1, 2, 3, 9, 0]), cells, { max: 5 }, 'ground.b'));
    expect(error.path).toBe('ground.b');
    expect(error.message).toBe('ground.b[4] (x 1, y 1): value 9 is outside 0..5');
    expect(
      refusal(() => decodeLane(encodeLane([3, 0]), column(2), { min: 1, max: U8_MAX }, 'roads.kinds'))
        .message,
    ).toBe('roads.kinds[1]: value 0 is outside 1..255');
  });

  it('refuses data that is not padded base64 without line breaks', () => {
    const lane = encodeLane([1, 2, 3, 4]);
    const variants = [
      lane.data.replace(/=+$/, ''),
      `${lane.data.slice(0, 4)}\n${lane.data.slice(4)}`,
      '!!!!',
    ];
    for (const data of variants) {
      expect(() => decodeLane({ encoding: 'u8', data }, column(4), { max: U8_MAX }, 'tints')).toThrow(
        LaneError,
      );
    }
  });

  it('refuses to write a value no width holds', () => {
    for (const value of [-1, 1.5, U32_MAX + 1]) expect(() => encodeLane([value])).toThrow(RangeError);
  });
});

describe('gap-coded sets', () => {
  it('stores the first index and the gaps, and reads back the ascending indexes', () => {
    const lane = encodeIndexSet([5, 6, 300, 301]);
    expect(lane).toEqual({ encoding: 'u16', data: packed([5, 0, 1, 0, 38, 1, 1, 0]) });
    expect([...decodeIndexSet(lane, 302, 'objects.nodes')]).toEqual([5, 6, 300, 301]);
    expect(() => encodeIndexSet([4, 4])).toThrow(RangeError);
  });

  it('refuses a repeated index and an index past the grid', () => {
    expect(refusal(() => decodeIndexSet(encodeLane([2, 3, 0]), 100, 'objects.nodes')).message).toBe(
      'objects.nodes[2]: gap 0 repeats index 5',
    );
    expect(refusal(() => decodeIndexSet(encodeLane([0, 7, 3]), 10, 'roads.nodes')).message).toBe(
      "roads.nodes[2]: index 10 lies past the grid's 10",
    );
  });

  it('refuses a set whose bytes are not whole values', () => {
    const lane: Lane = { encoding: 'u16', data: packed([1, 0, 2]) };
    expect(refusal(() => decodeIndexSet(lane, 100, 'shade.cells')).message).toBe(
      'shade.cells: 3 bytes decoded, not a whole number of u16 values',
    );
  });
});
