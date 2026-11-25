import type { Rule } from '@open-northland/data/map-format';
import { type RuleSituation, ruleSentence, type SentenceContext } from '@open-northland/editor/rules';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CHECK_SECONDS,
  polishPlural,
  testNames,
} from '../../../../../../editor/test/support/rule-vocabulary.js';
import {
  type ShortForm,
  type ShortPiece,
  shortForm,
} from '../../../../../src/entries/editor/stages/rules/short.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

let context: SentenceContext;
beforeAll(async () => {
  const words = await loadEditorMessages('pol');
  context = {
    vocabulary: words.rules.vocabulary,
    names: testNames(),
    plural: polishPlural,
    checkSeconds: CHECK_SECONDS,
  };
});

const ONCE: RuleSituation = { switchedOnAgain: false };
const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r9',
  active: true,
  visible: false,
  require: 'all',
  conditions: [],
  actions: [{ op: 'MissionWon', player: 3 }],
  ...fields,
});
/** A seat chip reads `[n]`. */
const text = (pieces: readonly ShortPiece[] | null) =>
  pieces?.map((piece) => (piece.kind === 'text' ? piece.text : `[${piece.seat}]`)).join('') ?? null;
const short = (of: Rule, situation = ONCE): ShortForm =>
  shortForm(of, situation, ruleSentence(of, situation, context), context, '…', 'pl');
const read = (form: ShortForm) => ({
  lead: text(form.lead),
  more: form.moreConditions,
  action: text(form.action),
  actions: form.moreActions,
});

describe("a rule row's short form", () => {
  it('leads with the first condition its sentence lists, a seat as a chip, and counts the rest', () => {
    const form = short(
      rule({
        conditions: [
          { op: 'PlayerDied', player: 2 },
          { op: 'Population', player: 3, amount: 50 },
        ],
        actions: [
          { op: 'MissionWon', player: 3 },
          { op: 'ActivateMission', rule: 'r1' },
          { op: 'ActivateMission', rule: 'r2' },
        ],
      }),
    );
    expect(read(form)).toEqual({
      lead: 'Gracz [2] odpadł z gry',
      more: 1,
      action: 'gracz [3] wygrywa',
      actions: 2,
    });
  });

  it('opens a rule without a condition as its sentence opens it', () => {
    expect(read(short(rule({})))).toEqual({
      lead: 'Na początku gry',
      more: 0,
      action: 'gracz [3] wygrywa',
      actions: 0,
    });
    // Switched on by another rule, it fires whenever that happens.
    expect(text(short(rule({}), { switchedOnAgain: true }).lead)).toBe('Od razu po włączeniu');
    // A condition that always holds under „którykolwiek” fires it at once whatever the others say.
    const any = rule({ require: 'any', conditions: [{ op: 'PlayerDied', player: 2 }, { op: 'True' }] });
    expect(text(short(any).lead)).toBe('Na początku gry');
  });

  it("reads a time in the role the rule's sentence gives it", () => {
    const time = { op: 'TimeGone', seconds: 600 } as const;
    expect(text(short(rule({ conditions: [time] })).lead)).toBe('Po 10 min gry');
    expect(text(short(rule({ conditions: [time], repeat: true })).lead)).toBe('Co 10 min');
    expect(text(short(rule({ conditions: [time] }), { switchedOnAgain: true }).lead)).toBe(
      'Minęło 10 min, odkąd tę regułę włączono',
    );
    // A pause beside a condition that always holds is all the rule waits for: its interval.
    const paused = rule({ repeat: true, conditions: [{ op: 'True' }, { op: 'TimeGone', seconds: 60 }] });
    expect(text(short(paused).lead)).toBe('Co 1 min');
  });

  it('is the whole sentence for a rule without an action', () => {
    const form = short(rule({ conditions: [{ op: 'PlayerDied', player: 2 }], actions: [] }));
    expect(read(form)).toEqual({
      lead: 'Ta reguła jeszcze nic nie robi.',
      more: 0,
      action: null,
      actions: 0,
    });
  });

  it("counts the actions as the rule lists them, a shortcut's two lines as one", () => {
    const form = short(
      rule({
        actions: [
          { op: 'SetDiplomacy', player: 2, otherPlayer: 3, stance: 'friend' },
          { op: 'SetDiplomacy', player: 3, otherPlayer: 2, stance: 'friend' },
          { op: 'MissionWon', player: 3 },
        ],
      }),
    );
    expect(read(form)).toMatchObject({
      action: 'ustaw stosunek gracza [2] wobec gracza [3]: friend, w obie strony',
      actions: 1,
    });
  });
});
