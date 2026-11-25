import { describe, expect, it } from 'vitest';
import { MAX_LONG_LIST_ENTRIES, MAX_REFUSED_ENTRIES } from '../../../src/map-format/bounded.js';
import { MAX_SUB_MAPS } from '../../../src/map-format/meta.js';
import { MAX_LISTED_FINDINGS } from '../../../src/map-format/validate/findings.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import {
  type Draft,
  draft,
  filesOf,
  meta,
  NAMES,
  PERSON,
  refusalsOf,
  rule,
  script,
  scriptWithRules,
  strings,
  subMap,
} from './fixture.js';

const validate = (map: Draft) => validateMap(filesOf(map), NAMES);
const listing = (count: number) =>
  meta({ subMaps: Array.from({ length: count }, (_, at) => ({ id: `s${at + 1}`, title: { pol: 'x' } })) });

describe('hostile input', () => {
  it('refuses a listing of more sub-maps than a map may join once, before reading any', () => {
    const result = validate(draft({ meta: listing(100_000) }));
    expect(result).toMatchObject({
      ok: false,
      stage: 'parse',
      omitted: 0,
      refusals: [{ reason: 'parse.tooManySubMaps', params: { length: 100_000, max: MAX_SUB_MAPS } }],
    });
  });

  it('refuses a copy that holds the files of more sub-maps than a map may join once', () => {
    const count = 50_000;
    const subMaps = Object.fromEntries(Array.from({ length: count }, (_, at) => [`s${at + 1}`, {}]));
    expect(validate(draft({ subMaps }))).toMatchObject({
      ok: false,
      refusals: [{ reason: 'parse.tooManySubMaps', params: { length: count, max: MAX_SUB_MAPS } }],
    });
  });

  it('checks only the first entries of a long list of malformed values', () => {
    const units = new Array(MAX_LONG_LIST_ENTRIES).fill(1);
    const result = validate(draft({ script: script({ units }) }));
    expect(result).toMatchObject({ ok: false, stage: 'shape', omitted: 0 });
    expect(result.ok ? [] : result.refusals).toHaveLength(MAX_REFUSED_ENTRIES + 1);
    expect(result.ok ? null : result.refusals.at(-1)).toMatchObject({
      reason: 'shape.uncheckedRest',
      path: ['units'],
      params: { checked: MAX_REFUSED_ENTRIES, length: MAX_LONG_LIST_ENTRIES },
    });
  });

  it('refuses a list longer than the format lets it be without reading it', () => {
    const units = new Array(MAX_LONG_LIST_ENTRIES + 1).fill(PERSON);
    expect(refusalsOf(draft({ script: script({ units }) }))).toEqual(['shape.listTooLong @ script units']);
  });

  it('finds no more in malformed lists inside malformed lists when they grow', () => {
    const nested = (length: number) => {
      const rules = new Array(length).fill({ conditions: new Array(length).fill(1) });
      const result = validate(draft({ script: script({ folders: new Array(length).fill({ rules }) }) }));
      return result.ok ? [] : result.refusals.map((refusal) => refusal.reason);
    };
    const small = nested(2 * MAX_REFUSED_ENTRIES);
    expect(small.length).toBeGreaterThan(0);
    expect(small.length).toBeLessThan(MAX_LISTED_FINDINGS);
    expect(nested(5 * MAX_REFUSED_ENTRIES)).toEqual(small);
  });

  it('bounds the refusals of a record of malformed texts', () => {
    const texts = Object.fromEntries(Array.from({ length: 50_000 }, (_, at) => [`t${at}`, 5]));
    const result = validate(draft({ strings: strings(texts) }));
    expect(result.ok ? [] : result.refusals).toHaveLength(MAX_REFUSED_ENTRIES + 1);
  });

  it('refuses a document that is no object, or is nested past what the parser reads, without throwing', () => {
    for (const text of ['null', '7', '"terrain"', '[]', '', '['.repeat(200_000)]) {
      const result = validate(draft({ terrain: text }));
      expect(result, text.slice(0, 12)).toMatchObject({ ok: false, stage: 'parse' });
    }
  });

  it('lists the first findings of a stage and counts the rest', () => {
    const extra = 5;
    const units = new Array(MAX_LISTED_FINDINGS + extra + 1).fill(PERSON);
    const raw = { op: 'raw', tokens: ['SetLandspace'] };
    const rules = [rule('r1', [], new Array(MAX_LISTED_FINDINGS + extra).fill(raw))];
    const result = validate(draft({ script: scriptWithRules(rules, { units }) }));
    expect(result).toMatchObject({ ok: false, stage: 'identity', omitted: extra, omittedWarnings: extra });
    expect(result.ok ? 0 : result.refusals.length).toBe(MAX_LISTED_FINDINGS);
    expect(result.warnings).toHaveLength(MAX_LISTED_FINDINGS);
  });

  it('names a malformed entry of the sub-map listing instead of calling its sub-maps unlisted', () => {
    const listed = meta({
      subMaps: [
        { id: 's1', title: { pol: 'Jaskinia' } },
        { id: 'cave', title: { pol: 'Grota' } },
      ],
    });
    expect(refusalsOf(draft({ meta: listed, subMaps: { s1: subMap('s1') } }))).toEqual([
      'shape.invalid @ meta subMaps.1.id',
    ]);
  });
});
