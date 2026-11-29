import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { TABLES } from '../../../../map-import/test/support/maps.js';
import { rawLineText, rawLineTokens, setRawLine } from '../../../src/rules/index.js';
import { rulesScript } from '../../fixtures/rules.js';

const NAMES = TABLES.script;
/** Rule `r5` holds its raw condition at this index. */
const RAW_AT = 1;
const conditionOf = (script: ScriptDocument) =>
  script.folders.flatMap((folder) => folder.rules).find((rule) => rule.id === 'r5')?.conditions[RAW_AT];

describe('a raw line edited as text', () => {
  it('reads back exactly the tokens its text shows, a token with a space or a quote quoted', () => {
    const tokens = ['SetLandspace', '35', 'fx star\r', 'Disable All', 'say "hi"', 'a\\b'];
    expect(rawLineText(tokens)).toBe('SetLandspace 35 "fx star\\r" "Disable All" "say \\"hi\\"" "a\\\\b"');
    expect(rawLineTokens(rawLineText(tokens))).toEqual(tokens);
    expect(rawLineTokens('  Population   1001 0 ')).toEqual(['Population', '1001', '0']);
    expect(rawLineTokens('Population "open')).toBeNull();
    expect(rawLineTokens('   ')).toBeNull();
  });

  it('leaves the script as it is while the text holds the tokens the line has', () => {
    const script = rulesScript();
    expect(setRawLine(script, 'r5', 'conditions', RAW_AT, 'NumberOfHumansNearPos  1 2', NAMES).script).toBe(
      script,
    );
  });

  it('turns a line the editor reads into its typed line, joining what it names to the script', () => {
    const script = rulesScript();
    const known = setRawLine(script, 'r5', 'conditions', RAW_AT, 'FindPosByHumans 200 20 22 5', NAMES);
    expect(conditionOf(known.script)).toEqual({ op: 'FindPosByHumans', people: 'g1', area: 'a1' });
    expect([known.script.places, known.script.groups]).toEqual([script.places, script.groups]);
    expect(known.step.key).toBe('rules.steps.changeCondition');
    const fresh = setRawLine(script, 'r5', 'conditions', RAW_AT, 'FindPosByHumans 201 7 8 3', NAMES);
    expect(conditionOf(fresh.script)).toEqual({ op: 'FindPosByHumans', people: 'g3', area: 'a3' });
    expect(fresh.script.places.at(-1)).toEqual({ id: 'a3', kind: 'area', hx: 7, hy: 8, range: 3 });
    expect(fresh.script.groups.at(-1)).toEqual({ id: 'g3', kind: 'people', number: 201 });
  });

  it('names a rule by its run order, and keeps a line it cannot read raw as the author wrote it', () => {
    const script = rulesScript();
    const activates = setRawLine(script, 'r5', 'conditions', RAW_AT, 'IfMissionIsActive 0', NAMES);
    expect(conditionOf(activates.script)).toEqual({ op: 'IfMissionIsActive', rule: 'r1' });
    const unknown = setRawLine(script, 'r5', 'conditions', RAW_AT, 'Nonsense "a b"', NAMES);
    expect(conditionOf(unknown.script)).toEqual({ op: 'raw', tokens: ['Nonsense', 'a b'] });
    const past = setRawLine(script, 'r5', 'conditions', RAW_AT, 'IfMissionIsActive 99', NAMES);
    expect(conditionOf(past.script)).toEqual({ op: 'raw', tokens: ['IfMissionIsActive', '99'] });
    const unnamed = setRawLine(script, 'r5', 'conditions', RAW_AT, 'IfMissionIsActive 0', null);
    expect(conditionOf(unnamed.script)).toEqual({ op: 'raw', tokens: ['IfMissionIsActive', '0'] });
    expect(() => setRawLine(script, 'r5', 'conditions', RAW_AT, ' ', NAMES)).toThrow(RangeError);
  });
});
