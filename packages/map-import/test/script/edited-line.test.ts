import { describe, expect, it } from 'vitest';
import { liftEditedLine } from '../../src/script/edited-line.js';
import { TABLES } from '../support/maps.js';

const SCRIPT = { rules: 3, buildingNumbers: new Set<number>() };
const lift = (key: 'goal' | 'result', tokens: readonly string[]) =>
  liftEditedLine(TABLES.script, key, tokens, SCRIPT);

describe('one edited line lifted alone', () => {
  it('types the line and makes anew what it names, counting tokens its opcode reads otherwise', () => {
    const typed = lift('goal', ['FindPosByHumans', '200', '12', '8', '10']);
    expect(typed).toMatchObject({
      line: { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
      places: [{ id: 'a1', kind: 'area', hx: 12, hy: 8, range: 10 }],
      groups: [{ id: 'g1', kind: 'people', number: 200 }],
      raw: null,
      counted: null,
    });
    // A missing value reads as 0, as the game reads it.
    expect(lift('goal', ['FindPosByHumans', '200', '12', '8'])).toMatchObject({
      places: [{ range: 0 }],
      counted: { expected: 4, got: 3 },
    });
  });

  it('reads the results as the game does, its own among them', () => {
    expect(lift('result', ['EquipHumans', '200', 'wood']).line).toEqual({
      op: 'EquipHumans',
      people: 'g1',
      good: 'wood',
    });
  });

  it('keeps a line it cannot type raw, with nothing made and the reason', () => {
    expect(lift('goal', ['IfMissionIsActive', '5'])).toEqual({
      line: { op: 'raw', tokens: ['IfMissionIsActive', '5'] },
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      raw: 'ruleOutOfScript',
      counted: null,
    });
    expect(lift('goal', ['Nonsense']).raw).toBe('unknownOpcode');
  });
});
