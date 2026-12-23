import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../../src/index.js';

describe('wire integer precision', () => {
  it('rejects a loaded tick that cannot advance exactly', () => {
    expect(() => parseClientMessage({ kind: 'loaded', tick: 2 ** 53, world: 0 })).toThrow(/safe integer/);
  });

  it('rejects unsafe world generations before acknowledgement comparison', () => {
    expect(() => parseClientMessage({ kind: 'loaded', tick: 0, world: 2 ** 53 })).toThrow(/safe integer/);
  });
});
