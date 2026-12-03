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

  it('reads the first condition of a rule that requires none as failing', () => {
    const dead = { kind: 'seatDefeated', seat: 2 } as const;
    const met = { kind: 'seatMet', seer: 2, seen: 3 } as const;
    expect(text(short(rule({ require: 'none', conditions: [dead] })).lead)).toBe('Not seatDefeated seat=[2]');
    expect(text(short(rule({ require: 'none', conditions: [met] })).lead)).toBe(
      'Not so: seatMet seer=[2] seen=[3]',
    );
    const both = short(rule({ require: 'none', conditions: [dead, met] }));
    expect(text(both.lead)).toBe('None of: seatDefeated seat=[2]');
    expect(both.moreConditions).toBe(1);
  });

  it('opens a rule without a condition as its sentence opens it', () => {
    expect(read(short(rule({})))).toEqual({ lead: 'At start', action: 'winMatch seat=[3]' });
    // Switched on by another rule, it fires whenever that happens.
    expect(text(short(rule({}), { switchedOnAgain: true, named: false }).lead)).toBe('On switch');
    // A condition that always holds under „którykolwiek” fires it at once whatever the others say.
    const any = rule({ require: 'any', conditions: [{ kind: 'seatDefeated', seat: 2 }, { kind: 'always' }] });
    expect(text(short(any).lead)).toBe('At start');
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

  it('is the whole sentence for a rule without an action', () => {
    const form = short(rule({ conditions: [{ kind: 'seatDefeated', seat: 2 }], actions: [] }));
    expect(read(form)).toEqual({ lead: 'Nothing yet.', action: null });
  });

  it("reads a shortcut's two lines as one action", () => {
    const form = short(
      rule({
        actions: [
          { kind: 'setStance', from: 2, to: 3, stance: 'friend' },
          { kind: 'setStance', from: 3, to: 2, stance: 'friend' },
          { kind: 'winMatch', seat: 3 },
        ],
      }),
    );
    expect(read(form).action).toBe('bothWays from=[2] to=[3] stance=friend');
  });
});
