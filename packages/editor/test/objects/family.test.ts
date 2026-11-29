import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  addChild,
  dropIgnoredFamily,
  type FamilyChange,
  type FamilyRules,
  familyIndex,
  marry,
  removeChild,
  unmarry,
} from '../../src/objects/family.js';
import { playersScript, seatRow } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

/** Women and men of a trade wed; a soldier never does; babies and children are the young. */
const RULES: FamilyRules = {
  person(job) {
    if (job === 'unknown') return undefined;
    return {
      female: job === 'woman' || job === 'child_female',
      grown: !job.startsWith('child_'),
      fighter: job === 'soldier',
    };
  },
};
const person = (id: Unit['id'], job: string, seat = 0): Unit => ({
  id,
  kind: 'person',
  hx: 2,
  hy: 2,
  seat,
  tribe: 'viking',
  job,
});
/** Two women (u1, u2), two farmers (u3, u4), a soldier (u5), a girl (u6) and a boy (u7). */
const UNITS = [
  person('u1', 'woman'),
  person('u2', 'woman'),
  person('u3', 'farmer'),
  person('u4', 'farmer', 1),
  person('u5', 'soldier'),
  person('u6', 'child_female'),
  person('u7', 'child_male'),
];
const scriptOf = (families: ScriptDocument['families'] = []) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: UNITS, families });
const changed = (change: FamilyChange): ScriptDocument => {
  if ('refused' in change) throw new Error(`refused: ${change.refused}`);
  return change.script;
};

describe('a placed person’s family', () => {
  it('reads the lines in order as the game binds them, whatever the owners', () => {
    const index = familyIndex(
      scriptOf([
        { kind: 'childOf', child: 'u7', woman: 'u2' },
        { kind: 'marry', woman: 'u1', man: 'u4' },
        { kind: 'marry', woman: 'u1', man: 'u4' },
        { kind: 'marry', woman: 'u2', man: 'u4' },
        { kind: 'marry', woman: 'u3', man: 'u2' },
        { kind: 'childOf', child: 'u6', woman: 'u1' },
      ]),
      RULES,
    );
    expect([index.spouse('u1'), index.spouse('u4'), index.child('u4'), index.mother('u6')]).toEqual([
      'u4',
      'u1',
      'u6',
      'u1',
    ]);
    // A repeat of a marriage the game took is no skipped line; a second husband and a woman in the
    // husband's place are.
    expect(index.ignored('u1')).toEqual([]);
    expect(index.ignored('u2').map((line) => [line.at, line.refused])).toEqual([
      [0, 'unmarried'],
      [3, 'married'],
      [4, 'notWoman'],
    ]);
  });

  it('weds a pair the game takes and refuses what it would not', () => {
    const script = scriptOf();
    expect(changed(marry(script, 'u3', 'u1', RULES)).families).toEqual([
      { kind: 'marry', woman: 'u1', man: 'u3' },
    ]);
    expect(marry(script, 'u3', 'u4', RULES)).toEqual({ refused: 'notWoman' });
    expect(marry(script, 'u1', 'u7', RULES)).toEqual({ refused: 'young' });
    expect(marry(script, 'u1', 'u5', RULES)).toEqual({ refused: 'fighter' });
    const wed = changed(marry(script, 'u1', 'u3', RULES));
    expect(changed(marry(wed, 'u3', 'u1', RULES))).toBe(wed);
    expect(marry(wed, 'u2', 'u3', RULES)).toEqual({ refused: 'married', by: 'u1' });
    // A new husband takes the place of the old one.
    expect(changed(marry(wed, 'u1', 'u4', RULES)).families).toEqual([
      { kind: 'marry', woman: 'u1', man: 'u4' },
    ]);
    expect(unmarry(wed, 'u3', RULES).families).toEqual([]);
  });

  it('gives a couple one child, through the husband too, and the marriage comes before it', () => {
    const wed = changed(marry(scriptOf(), 'u1', 'u3', RULES));
    expect(addChild(scriptOf(), 'u1', 'u6', RULES)).toEqual({ refused: 'unmarried' });
    expect(addChild(wed, 'u3', 'u2', RULES)).toEqual({ refused: 'grown' });
    const parents = changed(addChild(wed, 'u3', 'u6', RULES));
    expect(parents.families.at(-1)).toEqual({ kind: 'childOf', child: 'u6', woman: 'u1' });
    expect(addChild(parents, 'u1', 'u7', RULES)).toEqual({ refused: 'hasChild', by: 'u6' });

    // Wed again after the marriage went, the line goes before her child's, so the child is the couple's.
    const widowed = unmarry(parents, 'u1', RULES);
    expect(
      familyIndex(widowed, RULES)
        .ignored('u6')
        .map((line) => line.refused),
    ).toEqual(['unmarried']);
    const again = changed(marry(widowed, 'u1', 'u4', RULES));
    expect(familyIndex(again, RULES).child('u4')).toBe('u6');
    expect(removeChild(again, 'u6', RULES).families).toEqual([{ kind: 'marry', woman: 'u1', man: 'u4' }]);
  });

  it('takes off only the lines the game skips', () => {
    const script = scriptOf([
      { kind: 'marry', woman: 'u1', man: 'u3' },
      { kind: 'marry', woman: 'u2', man: 'u3' },
    ]);
    expect(dropIgnoredFamily(script, 'u3', RULES).families).toEqual([
      { kind: 'marry', woman: 'u1', man: 'u3' },
    ]);
  });
});
