import { MAX_LONG_LIST_ENTRIES, type Place, type ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { TABLES } from '../../../../map-import/test/support/maps.js';
import {
  type NamedTexts,
  RAW_LINE_TOKENS_MAX,
  rawLineText,
  readRawLine,
  setRawLine,
} from '../../../src/rules/index.js';
import { rulesScript } from '../../fixtures/rules.js';

const NAMES = TABLES.script;
/** The texts and pages of the fixture's map. */
const HELD: NamedTexts = { texts: new Set(['t1']), pages: new Set(['pg1']) };
/** Rule `r5` holds its raw condition at this index. */
const RAW_AT = 1;
/** Rule `r5`'s action made raw for a test, at this index. */
const RAW_ACTION_AT = 1;
const r5 = (script: ScriptDocument) =>
  script.folders.flatMap((folder) => folder.rules).find((rule) => rule.id === 'r5');
const conditionOf = (script: ScriptDocument) => r5(script)?.conditions[RAW_AT];
/** Rewrites raw condition `r5:1` to `text`. */
const condition = (text: string, script = rulesScript()) => {
  const read = readRawLine(text);
  if ('refused' in read) throw new Error(`no tokens in ${text}`);
  return setRawLine(script, 'r5', 'conditions', RAW_AT, read.tokens, NAMES, HELD);
};

describe('a raw line edited as text', () => {
  it('reads back exactly the tokens its text shows, a token with a space or a quote quoted', () => {
    const tokens = ['SetLandspace', '35', 'fx star\r', 'Disable All', 'say "hi"', 'a\\b'];
    expect(rawLineText(tokens)).toBe('SetLandspace 35 "fx star\\r" "Disable All" "say \\"hi\\"" "a\\\\b"');
    expect(readRawLine(rawLineText(tokens))).toEqual({ tokens });
    expect(readRawLine('  Population   1001 0 ')).toEqual({ tokens: ['Population', '1001', '0'] });
    expect(readRawLine('Population "open')).toEqual({ refused: 'openQuote' });
    expect(readRawLine('   ')).toEqual({ refused: 'empty' });
    expect(readRawLine('x '.repeat(RAW_LINE_TOKENS_MAX + 1))).toEqual({ refused: 'tooLong' });
  });

  it('leaves the script as it is while the tokens are the ones the line has', () => {
    const script = rulesScript();
    const same = setRawLine(
      script,
      'r5',
      'conditions',
      RAW_AT,
      ['NumberOfHumansNearPos', '1', '2'],
      NAMES,
      HELD,
    );
    expect([same.script, same.outcome]).toEqual([script, null]);
  });

  it('turns a line the editor reads into its typed line, joining what it names to the script', () => {
    const script = rulesScript();
    const known = condition('FindPosByHumans 200 20 22 5', script);
    expect([conditionOf(known.script), known.outcome]).toEqual([
      { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
      'typed',
    ]);
    expect([known.script.places, known.script.groups]).toEqual([script.places, script.groups]);
    expect(known.step.key).toBe('rules.steps.changeCondition');
    // The same node with another size is another area.
    const fresh = condition('FindPosByHumans 201 20 22 3', script);
    expect(conditionOf(fresh.script)).toEqual({ op: 'FindPosByHumans', people: 'g3', area: 'a3' });
    expect(fresh.script.places.at(-1)).toEqual({ id: 'a3', kind: 'area', hx: 20, hy: 22, range: 3 });
    expect(fresh.script.groups.at(-1)).toEqual({ id: 'g3', kind: 'people', number: 201 });
  });

  it('says how many values a line holds where its words take another count', () => {
    const short = condition('FindPosByHumans 200 20 22');
    expect(short.counted).toEqual({ expected: 4, got: 3 });
    expect(condition('FindPosByHumans 200 20 22 5').counted).toBeNull();
  });

  it('re-reads an action, joining a signal and a tribute by slot or adding them', () => {
    const base = rulesScript();
    const script: ScriptDocument = {
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r5'
            ? {
                ...rule,
                actions: rule.actions.map((line, at) =>
                  at === RAW_ACTION_AT ? { op: 'raw', tokens: ['None'] } : line,
                ),
              }
            : rule,
        ),
      })),
    };
    const action = (text: string) => {
      const read = readRawLine(text);
      if ('refused' in read) throw new Error(text);
      return setRawLine(script, 'r5', 'actions', RAW_ACTION_AT, read.tokens, NAMES, HELD);
    };
    const signal = action('SetExternalFlag 1 3 1');
    expect(r5(signal.script)?.actions[RAW_ACTION_AT]).toEqual({
      op: 'SetExternalFlag',
      player: 1,
      signal: 'sg1',
      flag: true,
    });
    expect(signal.script.signals).toEqual(script.signals);
    const another = action('SetExternalFlag 1 7 1');
    expect(another.script.signals.at(-1)).toEqual({ id: 'sg2', slot: 7 });
    const tribute = action('ClearTribute 4');
    expect(r5(tribute.script)?.actions[RAW_ACTION_AT]).toMatchObject({ tribute: 'tr2' });
    expect(tribute.script.tributes.at(-1)).toEqual({ id: 'tr2', slot: 4 });
    // A result of the game's own, which no original map holds, reads too.
    expect(r5(action('EquipHumans 200 wood').script)?.actions[RAW_ACTION_AT]).toEqual({
      op: 'EquipHumans',
      people: 'g1',
      good: 'wood',
    });
  });

  it('names a rule by its run order, and keeps a line it cannot read raw as written, saying why', () => {
    expect(conditionOf(condition('IfMissionIsActive 0').script)).toEqual({
      op: 'IfMissionIsActive',
      rule: 'r1',
    });
    const base = rulesScript();
    const herd: ScriptDocument = {
      ...base,
      groups: [...base.groups, { id: 'g9', kind: 'animals', number: 400 }],
    };
    const outcomes = [
      condition('Nonsense "a b"'),
      condition('IfMissionIsActive 99'),
      // Number 400 is an animals group: a buildings slot does not take it.
      condition('HousesDied 400', herd),
    ];
    expect(outcomes.map((each) => each.outcome)).toEqual([
      'unknownOpcode',
      'ruleOutOfScript',
      'groupOfOtherKind',
    ]);
    expect(conditionOf(outcomes[0]?.script ?? rulesScript())).toEqual({
      op: 'raw',
      tokens: ['Nonsense', 'a b'],
    });
    const read = readRawLine('IfMissionIsActive 0');
    if ('refused' in read) throw new Error('no tokens');
    const unnamed = setRawLine(rulesScript(), 'r5', 'conditions', RAW_AT, read.tokens, null, HELD);
    expect([conditionOf(unnamed.script), unnamed.outcome]).toEqual([
      { op: 'raw', tokens: ['IfMissionIsActive', '0'] },
      'noNames',
    ]);
  });

  it('keeps a line raw that names a text or a page the map lacks, or a place a full list has no room for', () => {
    const missing = (text: string) => {
      const read = readRawLine(text);
      if ('refused' in read) throw new Error(text);
      const base = rulesScript();
      const script: ScriptDocument = {
        ...base,
        folders: base.folders.map((folder) => ({
          ...folder,
          rules: folder.rules.map((rule) =>
            rule.id === 'r5'
              ? {
                  ...rule,
                  actions: rule.actions.map((line, at) =>
                    at === RAW_ACTION_AT ? { op: 'raw', tokens: ['None'] } : line,
                  ),
                }
              : rule,
          ),
        })),
      };
      return setRawLine(script, 'r5', 'actions', RAW_ACTION_AT, read.tokens, NAMES, HELD).outcome;
    };
    expect([missing('PlayCutscene 1 0'), missing('PlayCutscene 3 0')]).toEqual(['typed', 'noPage']);
    expect(missing('InfoShowString 0 1 12')).toBe('noText');
    const base = rulesScript();
    const filler: Place[] = Array.from({ length: MAX_LONG_LIST_ENTRIES - base.places.length }, (_, at) => ({
      id: `p${at + 2}` as const,
      kind: 'point',
      hx: 0,
      hy: at,
    }));
    const full = condition('FindPosByHumans 200 7 8 3', { ...base, places: [...base.places, ...filler] });
    expect(full.outcome).toBe('listFull');
  });
});
