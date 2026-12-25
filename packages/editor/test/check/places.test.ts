import { describe, expect, it } from 'vitest';
import { locate } from '../../src/check/places.js';
import { openWithScript, rulesScript } from '../fixtures/rules.js';

describe('locate', () => {
  it('puts meta items, peoples and balance paths on their own tool panels', () => {
    const { model } = openWithScript(rulesScript());
    const stageAt = (path: readonly (string | number)[]) =>
      locate(model, { document: 'meta', subMap: null, path }).stage;
    expect(stageAt(['items', 0, 'base'])).toBe('items');
    expect(stageAt(['peoples', 0, 'icon', 'asset'])).toBe('peoples');
    expect(stageAt(['balance', 'weapons', 0, 'tribe'])).toBe('balance');
    expect(stageAt(['title'])).toBe('texts');
    expect(stageAt(['assets', 0, 'id'])).toBe('texts');
  });
});
