import { describe, expect, it } from 'vitest';
import { type Check, createProblemChecker } from '../../src/check/checker.js';

interface Model {
  unknownMaterialCells: number[];
  hasDescription: boolean;
}

const CHECKS: readonly Check<Model>[] = [
  {
    id: 'terrain.unknownMaterial',
    run: (model) =>
      model.unknownMaterialCells.map((cell) => ({
        subject: { subMap: null, thing: { kind: 'cell', cell } },
        message: { key: 'check.terrain.unknownMaterial', params: {} },
      })),
  },
  {
    id: 'texts.writeDescription',
    run: (model) =>
      model.hasDescription
        ? []
        : [
            {
              subject: { subMap: null, thing: { kind: 'map' } },
              message: { key: 'check.texts.writeDescription', params: {} },
            },
          ],
  },
];

describe('problem checker', () => {
  it('reruns only the checks that read a changed part', () => {
    const model: Model = { unknownMaterialCells: [7], hasDescription: false };
    const checker = createProblemChecker(CHECKS);
    expect(checker.refresh(model).map((finding) => finding.check)).toEqual([
      'texts.writeDescription',
      'terrain.unknownMaterial',
    ]);

    model.unknownMaterialCells = [];
    model.hasDescription = true;
    checker.markChanged(['texts']);
    expect(checker.refresh(model)).toEqual([
      expect.objectContaining({
        check: 'terrain.unknownMaterial',
        subject: { subMap: null, thing: { kind: 'cell', cell: 7 } },
      }),
    ]);

    checker.markChanged(['terrain']);
    expect(checker.refresh(model)).toEqual([]);
  });
});
