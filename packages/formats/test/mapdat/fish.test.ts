import { describe, expect, it } from 'vitest';
import { decodeFishSwarms, decodeMapDat, encodeMapDat } from '../../src/mapdat/index.js';

const CAPACITY = 500;
const RECORD_SIZE = 12;

function lafm(
  rows: readonly { slot: number; x: number; y: number; count: number; continent: number }[],
  slots = CAPACITY,
): Uint8Array {
  const payload = new Uint8Array(CAPACITY * RECORD_SIZE + 4);
  const view = new DataView(payload.buffer);
  for (const row of rows) {
    const offset = row.slot * RECORD_SIZE;
    view.setUint16(offset, row.x, true);
    view.setUint16(offset + 2, row.y, true);
    view.setUint32(offset + 4, row.count, true);
    view.setUint32(offset + 8, row.continent, true);
  }
  view.setUint32(CAPACITY * RECORD_SIZE, slots, true);
  return payload;
}

function chunk(payload: Uint8Array, version = 2) {
  const map = decodeMapDat(encodeMapDat([{ tag: 'lafm', version, payload }]));
  return map.chunks[0] as ReturnType<typeof decodeMapDat>['chunks'][number];
}

describe('decodeFishSwarms', () => {
  it('keeps populated slots in authored order and skips empty fixed-table entries', () => {
    const decoded = decodeFishSwarms(
      chunk(
        lafm([
          { slot: 1, x: 44, y: 17, count: 12, continent: 3 },
          { slot: 7, x: 9, y: 81, count: 30, continent: 6 },
        ]),
      ),
    );
    expect(decoded).toEqual([
      { hx: 44, hy: 17, count: 12, continent: 3 },
      { hx: 9, hy: 81, count: 30, continent: 6 },
    ]);
  });

  it('emits no placeholder rows for an empty table', () => {
    expect(decodeFishSwarms(chunk(lafm([])))).toEqual([]);
  });

  it('rejects an over-capacity table', () => {
    expect(() => decodeFishSwarms(chunk(lafm([], CAPACITY + 1)))).toThrow(/capacity is 500/);
  });

  it('reads a count above the stock a swarm holds in play as stored', () => {
    const [swarm] = decodeFishSwarms(chunk(lafm([{ slot: 0, x: 1, y: 2, count: 50, continent: 1 }])));
    expect(swarm?.count).toBe(50);
  });

  it('rejects an unsupported table version instead of interpreting it as v1', () => {
    expect(() => decodeFishSwarms(chunk(lafm([]), 3))).toThrow(/unsupported lafm version 3/);
  });
});
