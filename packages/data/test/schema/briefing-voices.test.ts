import { describe, expect, it } from 'vitest';
import { callbackView, callbackVoice, viewCallback } from '../../src/index.js';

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

describe('callbackView', () => {
  it('centres on a node for 1000 and on a stamped group for 1001 to 1003, and nothing else', () => {
    expect(callbackView([1000, 296, 188])).toEqual({ kind: 'node', hx: 296, hy: 188 });
    expect(callbackView([1001, 5, 0])).toEqual({ kind: 'group', group: 'human', id: 5 });
    expect(callbackView([1002, 6, 0])).toEqual({ kind: 'group', group: 'vehicle', id: 6 });
    expect(callbackView([1003, 7, 0])).toEqual({ kind: 'group', group: 'house', id: 7 });
    expect(callbackView([2000, 3, 0])).toBeNull();
    expect(callbackView([0, 0, 0])).toBeNull();
  });
});

describe('viewCallback', () => {
  it('writes the callback callbackView reads back for each target', () => {
    for (const args of [
      [1000, 296, 188],
      [1001, 5, 0],
      [1002, 6, 0],
      [1003, 7, 0],
    ] as const) {
      const target = callbackView(args);
      expect(target === null ? null : viewCallback(target)).toEqual(args);
    }
  });
});
