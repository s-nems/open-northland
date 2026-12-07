import { MAX_SUB_MAPS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MAX_LONG_LIST_ENTRIES, MAX_REFUSED_ENTRIES } from '../../src/bounded.js';
import { MAX_RULE_LINES, MAX_SCRIPT_RULES } from '../../src/script/document.js';
import { MAX_LISTED_FINDINGS } from '../../src/validate/findings.js';
import { validateMap } from '../../src/validate/validate.js';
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
  subMap,
  terrain,
  textsDocument,
} from './fixture.js';

const validate = (map: Draft) => validateMap(filesOf(map), NAMES);
const SUB_MAPS = ['s1', 's2', 's3', 's4'];
const listing = (count: number) =>
  meta({ subMaps: Array.from({ length: count }, (_, at) => ({ id: `s${at + 1}`, title: { pol: 'x' } })) });

const LISTING = listing(SUB_MAPS.length);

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

  it('refuses more rules over all folders than one script may judge', () => {
    const half = MAX_SCRIPT_RULES / 2;
    const folder = (id: string, from: number) => ({
      id,
      rules: Array.from({ length: half + 1 }, (_, at) => rule(`r${from + at}`, [], [])),
    });
    const result = validate(
      draft({ script: script({ folders: [folder('f1', 0), folder('f2', half + 1)] }) }),
    );
    expect(result).toMatchObject({
      ok: false,
      refusals: [
        {
          reason: 'shape.listTooLong',
          path: ['folders'],
          params: { length: MAX_SCRIPT_RULES + 2, max: MAX_SCRIPT_RULES },
        },
      ],
    });
  });

  it('refuses a rule of more lines than the format lets one rule hold', () => {
    const conditions = new Array(MAX_RULE_LINES + 1).fill({ kind: 'never' });
    expect(refusalsOf(draft({ script: scriptWithRules([rule('r0', conditions, [])]) }))).toEqual([
      'shape.listTooLong @ script folders.0.rules.0.conditions',
    ]);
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
    const result = validate(draft({ texts: textsDocument(texts) }));
    expect(result.ok ? [] : result.refusals).toHaveLength(MAX_REFUSED_ENTRIES + 1);
  });

  it('refuses a document that is no object or is cut short, without throwing', () => {
    for (const text of ['null', '7', '"terrain"', '[]', '', '['.repeat(200_000)]) {
      const result = validate(draft({ terrain: text }));
      expect(result, text.slice(0, 12)).toMatchObject({ ok: false, stage: 'parse' });
    }
  });

  it('refuses a value nested deeply inside a list, without throwing', () => {
    for (const depth of [1000, 200_000]) {
      const units = `${'['.repeat(depth)}${']'.repeat(depth)}`;
      const text = JSON.stringify(script({ units: 'UNITS' })).replace('"UNITS"', units);
      const result = validate(draft({ script: text }));
      expect(result.ok, `depth ${depth}`).toBe(false);
    }
  });

  it('lists the first findings of a stage and counts the rest', () => {
    const extra = 5;
    const count = MAX_LISTED_FINDINGS + extra;
    const units = Array.from({ length: count }, (_, at) => ({ ...PERSON, id: `u${at}`, hx: 99 }));
    // A repeating rule that waits for no time: a warning a rule.
    const rules = Array.from({ length: count }, (_, at) => ({ ...rule(`r${at}`, [], []), repeat: true }));
    const result = validate(draft({ script: scriptWithRules(rules, { units }) }));
    expect(result).toMatchObject({ ok: false, stage: 'fit', omitted: extra, omittedWarnings: extra });
    expect(result.ok ? 0 : result.refusals.length).toBe(MAX_LISTED_FINDINGS);
    expect(result.warnings).toHaveLength(MAX_LISTED_FINDINGS);
  });

  it('names a few repeats of a dictionary name and of a unit id, however many there are', () => {
    const found = (repeats: number) => {
      const names = new Array(repeats).fill('meadow 01');
      const ground = terrain();
      const repeated = (id?: string) =>
        terrain({ ground: { ...ground.ground, names }, objects: { ...ground.objects, names } }, id);
      const subMaps = Object.fromEntries(SUB_MAPS.map((id) => [id, subMap(id, { terrain: repeated(id) })]));
      const result = validate(draft({ meta: LISTING, terrain: repeated(), subMaps }));
      return result.ok ? 0 : result.refusals.length + result.omitted;
    };
    // Two dictionaries in each of the main map and four sub-maps.
    const dictionaries = 2 * (SUB_MAPS.length + 1);
    expect(found(50)).toBe(dictionaries * MAX_REFUSED_ENTRIES);
    expect(found(5000)).toBe(dictionaries * MAX_REFUSED_ENTRIES);

    const units = new Array(5000).fill(PERSON);
    const subMaps = Object.fromEntries(
      SUB_MAPS.map((id) => [id, subMap(id, { script: script({ units }, id) })]),
    );
    const result = validate(draft({ meta: LISTING, script: script({ units }), subMaps }));
    expect(result).toMatchObject({ ok: false, stage: 'identity', omitted: 0 });
    expect(result.ok ? 0 : result.refusals.length).toBe((SUB_MAPS.length + 1) * MAX_REFUSED_ENTRIES);
  });

  it('parses no further document once the refusals have filled their list', () => {
    const rules = new Array(MAX_REFUSED_ENTRIES).fill({ conditions: new Array(MAX_REFUSED_ENTRIES).fill(1) });
    const wrong = (id?: string) => script({ folders: new Array(MAX_REFUSED_ENTRIES).fill({ rules }) }, id);
    const refusals = (subMaps: readonly string[]) => {
      const documents = Object.fromEntries(subMaps.map((id) => [id, subMap(id, { script: wrong(id) })]));
      const result = validate(draft({ meta: listing(subMaps.length), script: wrong(), subMaps: documents }));
      return result.ok ? 0 : result.refusals.length + result.omitted;
    };
    const one = refusals([]);
    expect(one).toBeGreaterThan(MAX_LISTED_FINDINGS / 2);
    // The second document fills the list; the forty after it are not parsed.
    expect(refusals(Array.from({ length: 41 }, (_, at) => `s${at + 1}`))).toBe(2 * one);
  });

  it('refuses a name longer than a name may be', () => {
    const longName = script({
      seats: [{ seat: 0, control: 'human', tribe: 'v'.repeat(257), color: 'blue' }],
    });
    expect(refusalsOf(draft({ script: longName }))).toEqual(['shape.invalid @ script seats.0.tribe']);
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
