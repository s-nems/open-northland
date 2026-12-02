import { type ShortPiece, scriptIndex } from '@open-northland/editor/rules';
import { type Rule, type RuleId, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { ruleReading } from '../../../../../src/editor/stages/rules/reading/reading.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { STORED_NAMES } from '../../../support/rules-stage.js';

const TEN_MINUTES = 600;
const time = { kind: 'timePassed', seconds: TEN_MINUTES } as const;
const unnamed = (id: string, fields: Partial<Rule>): Rule => ({
  id: id as RuleId,
  active: true,
  require: 'all',
  conditions: [],
  actions: [{ kind: 'winMatch', seat: 0 }],
  ...fields,
});
const RULES: readonly Rule[] = [
  unnamed('r1', { conditions: [time] }),
  unnamed('r2', { conditions: [time], repeat: true }),
  unnamed('r3', {}),
  unnamed('r4', { conditions: [{ kind: 'seatDefeated', seat: 2 }], actions: [] }),
];
const MARKS = { selected: false, picked: false, warnings: 0, phrase: '' };
/** A seat chip reads `[n]`. */
const text = (pieces: readonly ShortPiece[] | null) =>
  pieces?.map((piece) => (piece.kind === 'text' ? piece.text : `[${piece.seat}]`)).join('') ?? null;

describe("an unnamed rule's short form in the list, in Polish", () => {
  it('leads with its first condition or how it opens, then its first action, a seat as a chip', async () => {
    const script = rulesScript();
    const folders = [{ id: 'f1', label: 'Start', rules: RULES }];
    const { model } = openWithScript(ScriptDocument.parse({ ...script, folders }));
    const reading = ruleReading(
      model,
      model.main,
      scriptIndex(model.main),
      STORED_NAMES,
      await loadEditorMessages('pol'),
    );
    const shown = RULES.map(({ id }) => {
      const short = reading.row(id, MARKS).short;
      return short === null ? null : { lead: text(short.lead), action: text(short.action) };
    });
    expect(shown).toEqual([
      { lead: 'Po 10 min gry', action: 'gracz [0] wygrywa' },
      { lead: 'Co 10 min', action: 'gracz [0] wygrywa' },
      { lead: 'Na początku gry', action: 'gracz [0] wygrywa' },
      { lead: 'Ta reguła jeszcze nic nie robi.', action: null },
    ]);
  });
});
