import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addChild,
  dropIgnoredFamily,
  type FamilyChange,
  type FamilyRules,
  familyIndex,
  ignoredLines,
  marry,
  removeChild,
  unmarry,
} from '../../src/objects/family.js';
import { JOB_OF, playedAs } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

/** Women and men of a trade wed; a soldier never does; babies and children are the young. */
const RULES: FamilyRules = {
  jobOf: JOB_OF,
  person: (job) => ({
    female: job === 'woman' || job === 'child_female',
    grown: !job.startsWith('child_'),
    fighter: job === 'soldier_unarmed',
  }),
};
const person = (id: Unit['id'], job: string, seat = 0): Unit => ({
  id,
  kind: 'person',
  hx: 2,
  hy: 2,
  seat,
  ...playedAs(job),
});
/** Two women (u1, u2), two farmers (u3, u4), a soldier (u5), a girl (u6), a boy (u7) and a man of no
 *  people (u8). */
const UNITS = [
  person('u1', 'woman'),
  person('u2', 'woman'),
  person('u3', 'farmer'),
  person('u4', 'farmer', 1),
  person('u5', 'soldier_unarmed'),
  person('u6', 'child_female'),
  person('u7', 'child_male'),
  { id: 'u8', kind: 'person', hx: 2, hy: 2, seat: 0, noPeople: true },
];
const scriptOf = (families: ScriptDocument['families'] = []) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units: UNITS, families });
/** Lines the game skips at 1 (a second wife) and 3 (a second mother). */
const SKIPPED: ScriptDocument['families'] = [
  { kind: 'couple', woman: 'u1', man: 'u3' },
  { kind: 'couple', woman: 'u2', man: 'u3' },
  { kind: 'child', child: 'u6', mother: 'u1' },
  { kind: 'child', child: 'u6', mother: 'u2' },
];
const changed = (change: FamilyChange): ScriptDocument => {
  if ('refused' in change) throw new Error(`refused: ${change.refused}`);
  return change.script;
};

describe('a placed person’s family', () => {
  it('reads the lines as the game binds them, whatever the owners and the order of a child’s line', () => {
    const index = familyIndex(
      scriptOf([
        { kind: 'child', child: 'u7', mother: 'u2' },
        { kind: 'couple', woman: 'u1', man: 'u4' },
        { kind: 'couple', woman: 'u1', man: 'u4' },
        { kind: 'couple', woman: 'u2', man: 'u4' },
        { kind: 'couple', woman: 'u3', man: 'u2' },
        { kind: 'child', child: 'u6', mother: 'u1' },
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
    // husband's place are. An unwed woman is a mother all the same.
    expect(index.ignored('u1')).toEqual([]);
    expect(index.mother('u7')).toBe('u2');
    expect(index.ignored('u2').map((line) => [line.at, line.refused])).toEqual([
      [3, 'married'],
      [4, 'notWoman'],
    ]);
    expect([...ignoredLines(scriptOf(SKIPPED), RULES)].sort()).toEqual([1, 3]);
  });

  it('weds a man of no people as the game does, and gives a child before the wedding to the couple', () => {
    const script = scriptOf([
      { kind: 'child', child: 'u7', mother: 'u2' },
      { kind: 'couple', woman: 'u2', man: 'u8' },
    ]);
    const index = familyIndex(script, RULES);
    expect([index.spouse('u2'), index.child('u8'), index.ignored('u8')]).toEqual(['u8', 'u7', []]);
  });

  it('weds a pair the game takes and refuses what it would not', () => {
    const script = scriptOf();
    expect(changed(marry(script, 'u3', 'u1', RULES)).families).toEqual([
      { kind: 'couple', woman: 'u1', man: 'u3' },
    ]);
    expect(marry(script, 'u3', 'u4', RULES)).toEqual({ refused: 'notWoman' });
    expect(marry(script, 'u1', 'u7', RULES)).toEqual({ refused: 'young' });
    expect(marry(script, 'u1', 'u5', RULES)).toEqual({ refused: 'fighter' });
    const wed = changed(marry(script, 'u1', 'u3', RULES));
    expect(changed(marry(wed, 'u3', 'u1', RULES))).toBe(wed);
    expect(marry(wed, 'u2', 'u3', RULES)).toEqual({ refused: 'married', by: 'u1' });
    // A new husband takes the place of the old one.
    expect(changed(marry(wed, 'u1', 'u4', RULES)).families).toEqual([
      { kind: 'couple', woman: 'u1', man: 'u4' },
    ]);
    expect(unmarry(wed, 'u3', RULES).families).toEqual([]);
  });

  it('gives a woman one child, a man his wife’s, and keeps the child when the marriage goes', () => {
    expect(changed(addChild(scriptOf(), 'u1', 'u6', RULES)).families).toEqual([
      { kind: 'child', child: 'u6', mother: 'u1' },
    ]);
    expect(addChild(scriptOf(), 'u3', 'u6', RULES)).toEqual({ refused: 'noWife' });
    const wed = changed(marry(scriptOf(), 'u1', 'u3', RULES));
    expect(addChild(wed, 'u3', 'u2', RULES)).toEqual({ refused: 'grown' });
    const parents = changed(addChild(wed, 'u3', 'u6', RULES));
    expect(parents.families.at(-1)).toEqual({ kind: 'child', child: 'u6', mother: 'u1' });
    expect(addChild(parents, 'u1', 'u7', RULES)).toEqual({ refused: 'hasChild', by: 'u6' });
    expect(addChild(parents, 'u2', 'u6', RULES)).toEqual({ refused: 'hasMother', by: 'u1' });

    const widowed = unmarry(parents, 'u1', RULES);
    expect([familyIndex(widowed, RULES).mother('u6'), ignoredLines(widowed, RULES).size]).toEqual(['u1', 0]);
    // Wed again, the line goes before her child's, which the simulation reads in order.
    const again = changed(marry(widowed, 'u1', 'u4', RULES));
    expect(again.families[0]).toEqual({ kind: 'couple', woman: 'u1', man: 'u4' });
    expect(familyIndex(again, RULES).child('u4')).toBe('u6');
    expect(removeChild(again, 'u6', RULES).families).toEqual([{ kind: 'couple', woman: 'u1', man: 'u4' }]);
  });

  it('takes off only the lines the game skips', () => {
    const script = scriptOf([
      { kind: 'couple', woman: 'u1', man: 'u3' },
      { kind: 'couple', woman: 'u2', man: 'u3' },
    ]);
    expect(dropIgnoredFamily(script, 'u3', RULES).families).toEqual([
      { kind: 'couple', woman: 'u1', man: 'u3' },
    ]);
  });
});
