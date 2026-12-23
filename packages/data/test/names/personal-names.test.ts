import { describe, expect, it } from 'vitest';
import { IR_VERSION, PersonalNamePool, parseContentSet } from '../../src/index.js';

const pool = { id: 'example-male', tribe: 1, sex: 'male', names: ['Erik', 'Leif'] };
const raw = {
  manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic' } },
  goods: [],
  jobs: [],
  buildings: [],
  tribes: [{ typeId: 1, id: 'example', kind: 'civilization' }],
};

describe('personal name content', () => {
  it.each(
    [[], ['Erik', 'erik'], [' Erik'], [''], ['Two Words'], ['E\u0000rik'], ['E\u200Brik'], ['A\u0301da']].map(
      (names) => [names],
    ),
  )('rejects an invalid name list: %j', (names) => {
    expect(() => PersonalNamePool.parse({ ...pool, names })).toThrow();
  });

  it('validates pool ids and tribe bindings at the content boundary', () => {
    expect(parseContentSet({ ...raw, personalNames: [pool] }).personalNames).toEqual([pool]);
    expect(() => parseContentSet({ ...raw, personalNames: [pool, pool] })).toThrow(/duplicate/);
    expect(() => parseContentSet({ ...raw, personalNames: [{ ...pool, tribe: 99 }] })).toThrow(
      /unknown tribe/,
    );
    expect(() => parseContentSet({ ...raw, personalNames: [pool, { ...pool, id: 'other' }] })).toThrow(
      /binding/,
    );
  });
});
