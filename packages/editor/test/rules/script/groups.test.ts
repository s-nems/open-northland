import { describe, expect, it } from 'vitest';
import { emptyGroup, groupMembers, joinGroup, setGroupPalettes } from '../../../src/rules/script/groups.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('group members', () => {
  it('puts a placed unit into a group of its kind and refuses one of another kind', () => {
    const script = rulesScript();
    const joined = joinGroup(script, 'u3', 'gp200');
    expect(joined.script.units[2]).toMatchObject({ id: 'u3', group: 'gp200' });
    expect(joined.script.units.filter((unit, at) => unit !== script.units[at])).toHaveLength(1);
    expect(joined.parts).toContain('units');
    expect(joinGroup(script, 'u1', 'gp200').script).toBe(script);
    expect(() => joinGroup(script, 'u2', 'gp200')).toThrow(RangeError);
  });

  it('dresses a people group in the chosen looks and gives it back the look the game picks', () => {
    const script = rulesScript();
    const people = script.groups.find((group) => group.kind === 'people');
    if (people === undefined) throw new Error('the fixture holds a people group');
    const dressed = setGroupPalettes(script, people.id, ['hero_bjarni']);
    expect(dressed.step.key).toBe('rules.steps.groupClothing');
    expect(dressed.script.groups.find((group) => group.id === people.id)).toEqual({
      ...people,
      palettes: ['hero_bjarni'],
    });
    expect(setGroupPalettes(dressed.script, people.id, ['hero_bjarni']).script).toBe(dressed.script);
    const plain = setGroupPalettes(dressed.script, people.id, []).script;
    expect(plain.groups).toEqual(script.groups);
    expect(canonicalScript(dressed.script)).toStrictEqual(dressed.script);
  });

  it('takes every placed member out of a group and keeps the rest', () => {
    const script = joinGroup(rulesScript(), 'u3', 'gp200').script;
    const emptied = emptyGroup(script, 'gp200');
    expect(emptied.step.key).toBe('rules.steps.emptyGroup');
    expect(emptied.parts).toContain('units');
    expect(emptied.script.units.map((unit) => ('group' in unit ? unit.group : undefined))).toEqual([
      undefined,
      'gb300',
      undefined,
    ]);
    expect(emptied.script.groups).toBe(script.groups);
    expect(emptyGroup(emptied.script, 'gp200').script).toBe(emptied.script);
    expect(
      [...groupMembers(script.units)].map(([group, units]) => [group, units.map((unit) => unit.id)]),
    ).toEqual([
      ['gp200', ['u1', 'u3']],
      ['gb300', ['u2']],
    ]);
  });
});
