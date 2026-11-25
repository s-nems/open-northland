import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../src/index.js';

function expectEveryByteValueCarried(): void {
  for (const length of [0, 1, 2, 3, 200_000, 200_001]) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + 3) & 0xff;
    const text = bytesToBase64(bytes);
    expect(text).toBe(Buffer.from(bytes).toString('base64'));
    expect(base64ToBytes(text)).toEqual(bytes);
  }
}

describe('base64', () => {
  it('carries every byte value through the platform base64', () => {
    expectEveryByteValueCarried();
  });

  it('carries every byte value through base64 where the platform has no native pair', () => {
    const toBase64 = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toBase64');
    const fromBase64 = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
    Reflect.deleteProperty(Uint8Array.prototype, 'toBase64');
    Reflect.deleteProperty(Uint8Array, 'fromBase64');
    try {
      expectEveryByteValueCarried();
    } finally {
      if (toBase64 !== undefined) Object.defineProperty(Uint8Array.prototype, 'toBase64', toBase64);
      if (fromBase64 !== undefined) Object.defineProperty(Uint8Array, 'fromBase64', fromBase64);
    }
  });
});
