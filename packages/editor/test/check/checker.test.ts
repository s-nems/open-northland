import { describe, expect, it } from 'vitest';
import { type Check, createProblemChecker } from '../../src/check/checker.js';

interface Model {
  unknownMaterialCells: number[];
  hasDescription: boolean;
}

const TERRAIN: Check<Model> = {
  ids: ['terrain.unknownMaterial'],
  run: (model) =>
    model.unknownMaterialCells.map((cell) => ({
      check: 'terrain.unknownMaterial',
      subject: { subMap: null, thing: { kind: 'cell', cell } },
      message: { key: 'check.terrain.unknownMaterial', params: {} },
      fix: { key: 'check.showOnMap', params: {} },
    })),
};

const TEXTS: Check<Model> = {
  ids: ['texts.writeDescription'],
  run: (model) =>
    model.hasDescription
      ? []
      : [
          {
            check: 'texts.writeDescription',
            subject: { subMap: null, thing: { kind: 'map' } },
            message: { key: 'check.texts.writeDescription', params: {} },
            fix: { key: 'check.writeDescription', params: {} },
          },
        ],
};

describe('problem checker', () => {
  it('reruns only the checks that read a changed part', () => {
    const model: Model = { unknownMaterialCells: [7], hasDescription: false };
    const checker = createProblemChecker([TERRAIN, TEXTS]);
    expect(checker.refresh(model).map((finding) => finding.check)).toEqual([
      'terrain.unknownMaterial',
      'texts.writeDescription',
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

  it('refuses an id claimed by two checks', () => {
    expect(() =>
      createProblemChecker([TERRAIN, { ids: ['terrain.unknownMaterial'], run: () => [] }]),
    ).toThrow('terrain.unknownMaterial');
  });
});
