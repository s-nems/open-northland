import { describe, expect, it } from 'vitest';
import { untranslatedBuildingIds } from '../../src/catalog/building-i18n.js';

describe('building name localization', () => {
  it('has a Polish name for every catalog building (no drift)', () => {
    expect(untranslatedBuildingIds('pol')).toEqual([]);
  });
});
