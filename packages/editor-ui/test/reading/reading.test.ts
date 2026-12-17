import { scopeOf } from '@open-northland/editor/model';
import { type ShortPiece, scriptIndex } from '@open-northland/editor/rules';
import { type Rule, type RuleId, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { openWithScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { ruleReading } from '../../src/reading/reading.js';
import { STORED_NAMES } from '../support/rules-stage.js';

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

describe('a row read again after an edit', () => {
  const NAMED = unnamed('r5', { label: 'Fala', actions: [{ kind: 'winMatch', seat: 1 }] });
  const NAMER = unnamed('r6', { actions: [{ kind: 'switchOnRule', rule: 'r5' as RuleId }] });
  const SWITCHES_R3 = { kind: 'switchOnRule', rule: 'r3' as RuleId } as const;

  it('shows every rule as a reading made anew does, after edits of lines, names and order', async () => {
    const words = await loadEditorMessages('pol');
    const base = rulesScript();
    const { model } = openWithScript(
      ScriptDocument.parse({
        ...base,
        folders: [{ id: 'f1', label: 'Start', rules: [...RULES, NAMED, NAMER] }],
      }),
    );
    const readingOf = () => ruleReading(model, model.main, scriptIndex(model.main), STORED_NAMES, words);
    const reading = readingOf();
    const rows = (of: ReturnType<typeof readingOf>) =>
      model.main.script.folders.flatMap((folder) => folder.rules).map((rule) => of.row(rule.id, MARKS));
    const write = (rules: readonly Rule[]) => {
      rows(reading);
      model.setDocument(
        null,
        'script',
        { ...model.main.script, folders: [{ id: 'f1', label: 'Start', rules: [...rules] }] },
        ['rules'],
      );
      expect(rows(reading)).toEqual(rows(readingOf()));
    };
    // A line of one rule; a line that switches another rule on, which changes how that one opens.
    write([...RULES, { ...NAMED, actions: [{ kind: 'winMatch', seat: 2 }] }, NAMER]);
    write([...RULES, NAMED, { ...NAMER, actions: [...NAMER.actions, SWITCHES_R3] }]);
    // A rule another names renamed, then moved before the rest.
    write([...RULES, { ...NAMED, label: 'Burza' }, NAMER]);
    write([NAMER, ...RULES, { ...NAMED, label: 'Burza' }]);
  });

  it('reads a counter the main map shares by its new name on a sub-map too', async () => {
    const words = await loadEditorMessages('pol');
    const base = rulesScript();
    const sets = unnamed('r1', { actions: [{ kind: 'setCounter', counter: 'sc1', value: 1 }] });
    const inside = { ...base, header: { ...base.header, subMap: SUB_MAP } };
    const { model } = openWithScript(
      ScriptDocument.parse({ ...base, sharedCounters: [{ id: 'sc1', label: 'Broń', start: 0 }] }),
      ScriptDocument.parse({ ...inside, folders: [{ id: 'f1', rules: [sets] }] }),
    );
    const scope = scopeOf(model, SUB_MAP);
    const reading = ruleReading(model, scope, scriptIndex(scope), STORED_NAMES, words);
    const shown = () => JSON.stringify(reading.row(sets.id, MARKS));
    expect(shown()).toContain('Broń');
    const main = { ...model.main.script, sharedCounters: [{ id: 'sc1' as const, label: 'Oręż', start: 0 }] };
    model.setDocument(null, 'script', main, ['rules']);
    expect(shown()).toContain('Oręż');
  });
});
