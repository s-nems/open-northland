// @vitest-environment jsdom

import { type MapModel, writeEditorDocument } from '@open-northland/editor/model';
import { MetaDocument, ScriptDocument as ScriptSchema, writeMapDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  listForMultiplayer,
  NO_CHOICES,
  openRulesStage,
  pickChoice,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

const GOODS = {
  ...NO_CHOICES,
  goods: [
    { slug: 'gold', name: 'Złoto' },
    { slug: 'wood', name: 'Drewno' },
  ],
};

const line = () => {
  const found = document.querySelector<HTMLElement>('.editor-rules__ending');
  if (found === null) throw new Error('no ending line');
  return found;
};
const detail = () => line().querySelector<HTMLElement>('.editor-rules__ending-detail');
const choose = (label: string) => pickChoice('ending.choice', label, line());
const choiceShown = () => line().querySelector('[data-key="ending.choice"]')?.textContent;
/** Types `text` into the detail's field `key` and leaves it, which commits it. */
function type(key: string, text: string): void {
  const field = line().querySelector<HTMLInputElement>(`[data-key="${key}"]`);
  if (field === null) throw new Error(`no field ${key}`);
  field.value = text;
  field.dispatchEvent(new Event('change'));
}
/** The canonical text of every document the ending writes. */
const documents = (model: MapModel) =>
  [
    writeMapDocument(ScriptSchema, model.main.script),
    writeMapDocument(MetaDocument, model.meta),
    writeEditorDocument(model.editor),
  ].join('\n');
const endingFolder = (model: MapModel) =>
  model.main.script.folders.find((folder) => folder.id === model.editor.ending.folder);

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the ending line', () => {
  it('writes „Pokonanie rywali” as one rule in a folder of that name, which one undo takes back', async () => {
    const { model, history } = await openRulesStage(rulesScript(), GOODS);
    const before = documents(model);
    expect(choiceShown()).toBe('Własne reguły');
    choose('Pokonanie rywali');
    const folder = endingFolder(model);
    expect(folder?.label).toBe('Pokonanie rywali');
    expect(folder?.rules[0]).toMatchObject({
      active: true,
      conditions: [
        { kind: 'seatDefeated', seat: 1 },
        { kind: 'seatDefeated', seat: 2 },
      ],
      actions: [{ kind: 'winMatch', seat: 0 }],
    });
    // The detail opens by itself and says who wins once whom is out.
    expect(detail()?.hidden).toBe(false);
    expect(detail()?.textContent).toContain(
      'Wygrywa gracz 0 (niebieski), gdy odpadną: gracz 1 (czerwony), gracz 2 (żółty).',
    );
    expect(detail()?.textContent).toContain(
      'Edytor zapisał to jako zwykłą regułę w folderze „Pokonanie rywali”.',
    );
    history.undo();
    expect(documents(model)).toBe(before);
    expect(choiceShown()).toBe('Własne reguły');
  });

  it('rewrites an untouched ending rule in place as the choice and its numbers change', async () => {
    const { model, toasts } = await openRulesStage(rulesScript(), GOODS);
    choose('Pokonanie rywali');
    const rule = endingFolder(model)?.rules[0]?.id;
    choose('Limit czasu');
    type('ending.time', '30:00');
    pickChoice('ending.outcome', 'przegrywa', line());
    const folder = endingFolder(model);
    expect(folder?.label).toBe('Limit czasu');
    expect(folder?.rules).toHaveLength(1);
    expect(folder?.rules[0]).toMatchObject({
      id: rule,
      conditions: [{ kind: 'timePassed', seconds: 1800 }],
      actions: [{ kind: 'loseMatch', seat: 0 }, { kind: 'switchOffAllRules' }],
    });
    expect(detail()?.textContent).toContain(
      'Po 30 min gry gracz 0 (niebieski) przegrywa i wszystkie reguły się wyłączają.',
    );
    // A choice that writes no rule takes the folder away and says so.
    choose('Własne reguły');
    expect(endingFolder(model)).toBeUndefined();
    expect(rulesOf(model).some((each) => each.id === rule)).toBe(false);
    expect(toasts.at(-1)).toBe('Folder „Limit czasu” zniknął razem z poprzednim zakończeniem.');
  });

  it('asks before it touches ending rules the author changed, and keeps them as the author says', async () => {
    const { model } = await openRulesStage(rulesScript(), GOODS);
    choose('Pokonanie rywali');
    const written = endingFolder(model);
    const id = written?.rules[0]?.id;
    if (written === undefined || id === undefined) throw new Error('no ending rule');
    // The author switches the written rule off at the start.
    const script = model.main.script;
    model.setDocument(
      null,
      'script',
      ScriptSchema.parse({
        ...script,
        folders: script.folders.map((folder) =>
          folder.id === written.id
            ? { ...folder, rules: folder.rules.map(({ active: _, ...rule }) => rule) }
            : folder,
        ),
      }),
      ['rules'],
    );
    const edited = documents(model);
    choose('Limit czasu');
    expect(document.querySelector('dialog')?.getAttribute('aria-label')).toBe(
      'Co zrobić z regułami w folderze „Pokonanie rywali”?',
    );
    click(buttonNamed('Anuluj'));
    expect(documents(model)).toBe(edited);
    expect(choiceShown()).toBe('Pokonanie rywali');
    choose('Limit czasu');
    click(buttonNamed('Zostaw jako moje reguły'));
    // The changed rule stays as the author's own, and the new ending writes a folder of its own.
    expect(rulesOf(model).find((rule) => rule.id === id)?.active).toBeUndefined();
    expect(endingFolder(model)?.label).toBe('Limit czasu');
    expect(endingFolder(model)?.id).not.toBe(written.id);
  });

  it('waits for the players a choice names, says so, and writes the rule once Reguły opens with them', async () => {
    const lonely = ScriptSchema.parse({ ...rulesScript(), seats: rulesScript().seats.slice(0, 1) });
    const { model, history, stage, toasts, opens } = await openRulesStage(lonely, GOODS);
    choose('Pokonanie rywali');
    expect(model.editor.ending).toEqual({ choice: 'eliminate' });
    expect(line().querySelector('.editor-rules__ending-state')?.textContent).toBe('czeka na graczy');
    expect(detail()?.textContent).toContain('Najpierw dodaj graczy');
    click(buttonNamed('Otwórz etap Gracze'));
    expect(opens).toEqual(['players']);
    // The Gracze stage adds a rival; back on Reguły the rule is written.
    model.setDocument(null, 'script', { ...model.main.script, seats: rulesScript().seats }, ['seats']);
    stage.opened();
    expect(endingFolder(model)?.rules[0]?.actions).toEqual([{ kind: 'winMatch', seat: 0 }]);
    expect(toasts.at(-1)).toBe(
      'Na mapie są już gracze, więc edytor zapisał regułę zakończenia w folderze „Pokonanie rywali”.',
    );
    // Taken back, the write waits for the author: the line says so and offers it.
    history.undo();
    stage.opened();
    expect(endingFolder(model)).toBeUndefined();
    expect(line().querySelector('.editor-rules__ending-state')?.textContent).toBe('nie zapisano');
    click(buttonNamed('Zapisz regułę'));
    expect(endingFolder(model)?.label).toBe('Pokonanie rywali');
  });

  it('asks before it rewrites a „Pokonanie rywali” rule the author took a rival out of', async () => {
    const { model, stage } = await openRulesStage(rulesScript(), GOODS);
    choose('Pokonanie rywali');
    const written = endingFolder(model);
    if (written === undefined) throw new Error('no ending folder');
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      ScriptSchema.parse({
        ...script,
        folders: script.folders.map((folder) =>
          folder.id === written.id
            ? {
                ...folder,
                rules: folder.rules.map((rule) => ({ ...rule, conditions: rule.conditions.slice(0, 1) })),
              }
            : folder,
        ),
      }),
      ['rules'],
    );
    const trimmed = documents(model);
    stage.opened();
    expect(documents(model)).toBe(trimmed);
    choose('Limit czasu');
    expect(document.querySelector('dialog')).not.toBeNull();
  });

  it('names the allies at the start, which need not be out, and the other people’s seats only for rivals', async () => {
    const script = ScriptSchema.parse({
      ...rulesScript(),
      seats: rulesScript().seats.map((row) => (row.seat === 1 ? { ...row, control: 'human' } : row)),
      relations: [
        { from: 0, to: 2, stance: 'friend' },
        { from: 2, to: 0, stance: 'friend' },
      ],
    });
    const { model } = await openRulesStage(script, GOODS);
    choose('Pokonanie rywali');
    expect(endingFolder(model)?.rules[0]?.conditions).toEqual([{ kind: 'seatDefeated', seat: 1 }]);
    expect(detail()?.textContent).toContain('Wygrywa tylko gracz 0 (niebieski).');
    expect(detail()?.textContent).toContain('w przyjaźni z gracz 0 (niebieski): gracz 2 (żółty)');
    choose('Limit czasu');
    expect(detail()?.textContent).not.toContain('Wygrywa tylko');
  });

  it('says on a multiplayer map what the game does, read from its rules as the game reads them', async () => {
    const lobby = { offers: [] };
    const { model } = await openRulesStage(ScriptSchema.parse({ ...rulesScript(), lobby }), GOODS);
    listForMultiplayer(model);
    model.setEditor({ ...model.editor, kind: 'skirmish', ending: { choice: 'eliminate' } }, ['rules']);
    const state = () => line().querySelector('.editor-rules__ending-state')?.textContent;
    // Rule r4 declares a win, so the game adds no last-one-standing rule.
    expect(state()).toBe('decydują reguły mapy');
    click(line().querySelector('.editor-rules__ending-more') as Element);
    expect(detail()?.textContent).toContain('gra nie dodaje swojej zasady „Ostatni na mapie”');
    // Without a rule that declares a verdict the game plays to the last one standing.
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      { ...script, folders: script.folders.map((folder) => ({ ...folder, rules: [] })) },
      ['rules'],
    );
    choose('Własne reguły');
    expect(state()).toBe('do ostatniego na mapie');
    expect(detail()?.textContent).toContain('gra kończy mecz zasadą „Ostatni na mapie”');
  });

  it('writes „Główny budynek” from each seat’s headquarters, and a building picked for a seat in its row', async () => {
    const base = rulesScript();
    const hut = { id: 'u10', kind: 'building', hx: 8, hy: 8, seat: 2, houseType: 'frank hut', set: 'frank' };
    const { model } = await openRulesStage(
      ScriptSchema.parse({ ...base, units: [...base.units, hut] }),
      GOODS,
    );
    choose('Główny budynek');
    const rules = () => endingFolder(model)?.rules ?? [];
    // Seat 1's headquarters stands alone in its group; seats 0 and 2 have none, so only seat 1 can lose.
    expect(rules().map((rule) => rule.actions)).toEqual([
      [{ kind: 'loseMatch', seat: 1 }],
      [{ kind: 'winMatch', seat: 0 }],
    ]);
    expect(detail()?.textContent).toContain('Bez głównego budynku: gracz 0 (niebieski), gracz 2 (żółty).');
    pickChoice('ending.building.2', 'viking hq w 4, 4: gracz 1', line());
    expect(rules().map((rule) => [rule.conditions, rule.actions])).toEqual([
      [[{ kind: 'groupGone', group: 'gb300' }], [{ kind: 'loseMatch', seat: 1 }]],
      [[{ kind: 'groupGone', group: 'gb300' }], [{ kind: 'loseMatch', seat: 2 }]],
      [
        [
          { kind: 'ruleLastHeld', rule: rules()[0]?.id },
          { kind: 'ruleLastHeld', rule: rules()[1]?.id },
        ],
        [{ kind: 'winMatch', seat: 0 }],
      ],
    ]);
    // Seat 0 has no main building to lose by.
    expect(detail()?.textContent).toContain(
      'gracz 0 (niebieski) wygrywa, gdy padną główne budynki tych rywali: gracz 1 (czerwony), gracz 2 (żółty).',
    );
    expect(detail()?.textContent).not.toContain('przegrywa');
  });

  it('gives a seat that joined a „Główny budynek” ending its headquarters once Reguły opens', async () => {
    const { model, stage, toasts } = await openRulesStage(rulesScript(), GOODS);
    choose('Główny budynek');
    // The author leaves seat 1 without a main building, which a later write keeps.
    pickChoice('ending.building.1', 'brak', line());
    expect(endingFolder(model)?.rules).toEqual([]);
    const { script } = model.main;
    const hq = { id: 'u10', kind: 'building', hx: 8, hy: 8, seat: 3, houseType: 'frank hq', set: 'frank' };
    const seat = { seat: 3, control: 'computer', tribe: 'frank', color: 'green' };
    model.setDocument(
      null,
      'script',
      ScriptSchema.parse({ ...script, seats: [...script.seats, seat], units: [...script.units, hq] }),
      ['seats', 'units'],
    );
    stage.opened();
    expect(endingFolder(model)?.rules.map((rule) => rule.actions)).toEqual([
      [{ kind: 'loseMatch', seat: 3 }],
      [{ kind: 'winMatch', seat: 0 }],
    ]);
    expect(toasts.at(-1)).toBe(
      'Gracze albo ich główne budynki się zmienili, więc edytor zapisał reguły zakończenia od nowa.',
    );
  });

  it('writes a goods ending of a skirmish as a goal table row, with no rule', async () => {
    const { model } = await openRulesStage(rulesScript(), GOODS);
    model.setEditor({ ...model.editor, kind: 'skirmish', ending: { choice: 'eliminate' } }, ['rules']);
    expect(choiceShown()).toBe('Ostatni na mapie');
    choose('Towary');
    type('ending.goods.0', '50');
    expect(model.main.script.victory).toEqual([{ kind: 'goods', goods: [{ good: 'gold', amount: 50 }] }]);
    expect(model.editor.ending).toEqual({ choice: 'goods' });
    // The one good left has no remove button: a row of no goods would end the match at once.
    const removes = () => [
      ...line().querySelectorAll<HTMLElement>('.editor-recipe__amount .editor-form__remove'),
    ];
    expect(removes().map((each) => each.hidden)).toEqual([true]);
    pickChoice('ending.goods.add', 'Drewno', line());
    expect(model.main.script.victory).toEqual([
      {
        kind: 'goods',
        goods: [
          { good: 'gold', amount: 50 },
          { good: 'wood', amount: 200 },
        ],
      },
    ]);
    expect(detail()?.textContent).toContain('Wygrywa, kto pierwszy zbierze 50 × Złoto, 200 × Drewno.');
    const [first] = removes();
    if (first !== undefined) click(first);
    expect(model.main.script.victory).toEqual([{ kind: 'goods', goods: [{ good: 'wood', amount: 200 }] }]);
  });
});
