import type { Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type RuleSituation, ruleSentence } from '../../../src/rules/index.js';
import { type ShortForm, type ShortPiece, shortForm } from '../../../src/rules/sentences/short.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();

const ONCE: RuleSituation = { switchedOnAgain: false, named: false };
const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r9',
  active: true,
  require: 'all',
  conditions: [],
  actions: [{ kind: 'winMatch', seat: 3 }],
  ...fields,
});
/** A seat chip reads `[n]`. */
const text = (pieces: readonly ShortPiece[] | null) =>
  pieces?.map((piece) => (piece.kind === 'text' ? piece.text : `[${piece.seat}]`)).join('') ?? null;
const short = (of: Rule, situation = ONCE): ShortForm =>
  shortForm(of, situation, ruleSentence(of, situation, context), context, '…', 'pl');
const read = (form: ShortForm) => ({ lead: text(form.lead), action: text(form.action) });

describe("a rule row's short form", () => {
  it('leads with the first condition its sentence lists, a seat as a chip, then its first action', () => {
    const form = short(
      rule({
        conditions: [
          { kind: 'seatDefeated', seat: 2 },
          { kind: 'inhabitantCount', seat: 3, count: 50 },
        ],
        actions: [
          { kind: 'winMatch', seat: 3 },
          { kind: 'switchOnRule', rule: 'r1' },
          { kind: 'switchOnRule', rule: 'r2' },
        ],
      }),
    );
    expect(read(form)).toEqual({ lead: 'SeatDefeated seat=[2]', action: 'winMatch seat=[3]' });
    expect([form.moreConditions, form.moreActions]).toEqual([1, 2]);
  });

  it("reads a time in the role the rule's sentence gives it", () => {
    const time = { kind: 'timePassed', seconds: 600 } as const;
    expect(text(short(rule({ conditions: [time] })).lead)).toBe('After 10 min of play');
    expect(text(short(rule({ conditions: [time], repeat: true })).lead)).toBe('Every 10 min');
    expect(text(short(rule({ conditions: [time] }), { switchedOnAgain: true, named: false }).lead)).toBe(
      'TimePassed seconds=10 min',
    );
    // A pause beside a condition that always holds is all the rule waits for: its interval.
    const paused = rule({
      repeat: true,
      conditions: [{ kind: 'always' }, { kind: 'timePassed', seconds: 60 }],
    });
    expect(text(short(paused).lead)).toBe('Every 1 min');
  });
});
