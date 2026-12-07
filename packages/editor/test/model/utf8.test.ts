import { describe, expect, it } from 'vitest';
import { utf8Bytes } from '../../src/model/index.js';

describe('utf8Bytes', () => {
  it('counts the bytes an encoder writes, a surrogate pair as one code point and a lone one replaced', () => {
    const encoder = new TextEncoder();
    for (const text of ['', 'Wieża', '€uro', 'żółw 🐢', 'a\ud800b', '\udc00', 'x\ud83d'])
      expect(utf8Bytes(text), text).toBe(encoder.encode(text).length);
  });
});
