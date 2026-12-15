import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonFingerprint, jsonFingerprintAsync } from '../../src/index.js';

const VALUE = { b: [1, 'zażółć', null], a: { nested: true } };

describe('jsonFingerprintAsync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives the JS fingerprint through the native digest and without one', async () => {
    const expected = jsonFingerprint(VALUE);
    expect(await jsonFingerprintAsync(VALUE)).toBe(expected);
    vi.stubGlobal('crypto', undefined);
    expect(await jsonFingerprintAsync(VALUE)).toBe(expected);
  });
});
