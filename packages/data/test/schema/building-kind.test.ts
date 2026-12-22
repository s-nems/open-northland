import { describe, expect, it } from 'vitest';
import { BuildingType } from '../../src/index.js';

/**
 * `kind` accepts exactly the known classes plus the extractor's `maintype_<...>` degrade path. A
 * typo'd or renamed kind must fail at parse, not silently never match a caller's comparison.
 */
describe('BuildingType.kind', () => {
  const record = (kind: string): Record<string, unknown> => ({ typeId: 1, id: 'hq', kind });

  it('rejects a misspelt, miscased or empty kind', () => {
    for (const kind of ['worplace', 'Home', '']) expect(() => BuildingType.parse(record(kind))).toThrow();
  });
});
