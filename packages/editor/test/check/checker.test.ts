import { describe, expect, it } from 'vitest';
import { type Check, createProblemChecker } from '../../src/check/checker.js';

interface Model {
  seatless: number[];
  hasDescription: boolean;
}

const SEATS: Check<Model> = {
  ids: ['players.addPlayers'],
  run: (model) =>
    model.seatless.map((cell) => ({
      check: 'players.addPlayers',
      subject: { subMap: null, thing: { kind: 'cell', cell } },
      message: { key: 'check.players.addPlayers', params: {} },
      fix: { label: { key: 'check.addPlayers', params: {} }, to: { kind: 'players' } },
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
            fix: { label: { key: 'check.writeDescription', params: {} }, to: { kind: 'description' } },
          },
        ],
};

describe('problem checker', () => {
  it('reruns only the checks that read a changed part', () => {
    const model: Model = { seatless: [7], hasDescription: false };
    const checker = createProblemChecker([SEATS, TEXTS]);
    expect(checker.refresh(model).map((finding) => finding.check)).toEqual([
      'players.addPlayers',
      'texts.writeDescription',
    ]);

    model.seatless = [];
    model.hasDescription = true;
    checker.markChanged(['texts']);
    expect(checker.refresh(model)).toEqual([
      expect.objectContaining({
        check: 'players.addPlayers',
        subject: { subMap: null, thing: { kind: 'cell', cell: 7 } },
      }),
    ]);

    checker.markChanged(['seats']);
    expect(checker.refresh(model)).toEqual([]);
  });

  it('refuses an id claimed by two checks', () => {
    expect(() => createProblemChecker([SEATS, { ids: ['players.addPlayers'], run: () => [] }])).toThrow(
      'players.addPlayers',
    );
  });
});
