import { describe, expect, it } from 'vitest';
import { callbackVoice } from '../../src/index.js';

describe('briefing voices', () => {
  it('maps a 2000 callback in a map text language to its clip, and nothing else', () => {
    expect(callbackVoice('pol', [2000, 15, 0])).toEqual({ lang: 'pol', id: 15 });
    expect(callbackVoice('pol', [1000, 15, 0])).toBeNull();
    expect(callbackVoice('pol', [2000, -1, 0])).toBeNull();
    expect(callbackVoice('pol', [2000, Number.MAX_SAFE_INTEGER + 1, 0])).toBeNull();
    expect(callbackVoice('fra', [2000, 15, 0])).toBeNull();
    expect(callbackVoice(null, [2000, 15, 0])).toBeNull();
  });
});
