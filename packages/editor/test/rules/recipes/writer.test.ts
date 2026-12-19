import {
  BriefingDocument,
  type Folder,
  MAX_LIST_ENTRIES,
  ScriptDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { commitDocumentEdit, createHistory } from '../../../src/history/index.js';
import type { MapModel } from '../../../src/model/index.js';
import { type RecipeRule, type RecipeWriter, writeRecipe } from '../../../src/rules/recipes/writer.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** The canonical text of every document a recipe writes. */
const documents = (model: MapModel) =>
  [
    writeMapDocument(ScriptDocument, model.main.script),
    writeMapDocument(TextsDocument, model.main.texts),
    writeMapDocument(BriefingDocument, model.main.briefing),
  ].join('\n');

/** A recipe that makes one of everything: a point, a group with a member, a page, a text, a tribute
 *  and a rule that names them all. */
function everything(model: MapModel) {
  return writeRecipe(model, null, 'Wszystko', (writer) => {
    const point = writer.place({ place: { kind: 'point', hx: 7, hy: 9 }, label: 'Plaża' });
    const group = writer.group({ label: 'Bjarni', members: ['u3'] }, 'people');
    const page = writer.page({ title: 'Atak', body: 'Wróg nadchodzi.' }, 'Odprawa');
    const text = writer.text('Przetrwaj');
    const tribute = writer.tribute('Okup');
    const [id] = writer.ruleIds(1) ?? [];
    if (point === null || group === null || page === null || text === null || tribute === null) return [];
    if (id === undefined) return [];
    return [
      {
        id,
        label: 'Wszystko naraz',
        active: true,
        conditions: [{ kind: 'groupInArea', group: group, area: 'a1' }],
        actions: [
          { kind: 'showPage', page, current: false },
          { kind: 'sendGroup', group: group, destination: point },
          { kind: 'withdrawTribute', tribute },
        ],
        goal: text,
      },
    ];
  });
}

describe('a recipe', () => {
  it('writes its rules into a new folder at the end, with what it made, as one undo step', () => {
    const { model } = openWithScript(rulesScript());
    const history = createHistory();
    const before = documents(model);
    const written = everything(model);
    expect(written.refused).toBeNull();
    commitDocumentEdit(model, history, written.edit);
    const { script, texts: document, briefing } = model.main;
    const folder = script.folders.at(-1);
    expect(folder).toMatchObject({ id: written.folder, label: 'Wszystko' });
    expect(folder?.rules.map((rule) => rule.id)).toEqual(written.rules);
    // A name another place or group of its kind holds is told apart.
    expect(script.places.at(-1)).toMatchObject({ kind: 'point', hx: 7, hy: 9, label: 'Plaża (2)' });
    const group = script.groups.at(-1);
    expect(group).toMatchObject({ kind: 'people', label: 'Bjarni (2)' });
    expect(script.units.find((unit) => unit.id === 'u3')).toMatchObject({ group: group?.id });
    const page = briefing.pages.at(-1);
    expect(page?.label).toBe('Odprawa');
    const texts = page !== undefined && 'layout' in page ? page.layout : [];
    expect(texts.map((block) => ('text' in block ? document.texts[block.text]?.pol : null))).toEqual([
      'Atak',
      'Wróg nadchodzi.',
    ]);
    const rule = folder?.rules[0];
    expect(rule).toMatchObject({ visible: true, require: 'all' });
    expect(document.texts[rule?.objective ?? 't0']).toEqual({ pol: 'Przetrwaj' });
    expect(script.tributes.at(-1)).toEqual({ id: 'tr0', label: 'Okup' });
    expect(canonicalScript(script)).toStrictEqual(script);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.recipe', params: { name: 'Wszystko' } });
    history.undo();
    expect(documents(model)).toBe(before);
    history.redo();
    expect(model.main.script).toBe(script);
  });

  it('is refused, every document as it was, once the map ran out of room for what it makes', () => {
    const base = rulesScript();
    const filler = (n: number): Folder => ({ id: `f${n + 3}`, rules: [] });
    const full = ScriptDocument.parse({
      ...base,
      folders: [
        ...base.folders,
        ...Array.from({ length: MAX_LIST_ENTRIES - base.folders.length }, (_, n) => filler(n)),
      ],
    });
    const { model } = openWithScript(full);
    const written = everything(model);
    expect(written.refused).toBe('listFull');
    expect(written.edit.swaps.every((swap) => swap.document !== 'script' || swap.next === swap.base)).toBe(
      true,
    );
    const history = createHistory();
    commitDocumentEdit(model, history, written.edit);
    expect(history.nextUndo).toBeNull();
  });

  it('is refused where a place, group, person or page it names went from the map meanwhile', () => {
    const { model } = openWithScript(rulesScript());
    const naming = (pick: (writer: RecipeWriter) => unknown) =>
      writeRecipe(model, null, 'Stare', (writer) => {
        pick(writer);
        const [id] = writer.ruleIds(1) ?? [];
        return id === undefined
          ? []
          : [{ id, label: 'Stare', active: true, conditions: [], actions: [{ kind: 'switchOffAllRules' }] }];
      }).refused;
    expect(naming((writer) => writer.place({ held: 'p9' }))).toBe('gone');
    expect(naming((writer) => writer.group({ held: 'gp9' }, 'people'))).toBe('gone');
    // A group of buildings is no people group.
    expect(naming((writer) => writer.group({ held: 'gb300' }, 'people'))).toBe('gone');
    expect(naming((writer) => writer.group({ label: 'Nowa', members: ['u9'] }, 'people'))).toBe('gone');
    expect(naming((writer) => writer.page({ held: 'pg9' }, 'Strona'))).toBe('gone');
    expect(naming((writer) => writer.place({ held: 'p1' }))).toBeNull();
  });

  it('writes words in each language given and names a text the map holds', () => {
    const { model } = openWithScript(rulesScript());
    const made: { text?: string | null; held?: string | null; page?: string | null } = {};
    const written = writeRecipe(model, null, 'Języki', (writer) => {
      made.text = writer.text({ pol: 'Przetrwaj', eng: 'Survive' });
      made.held = writer.text({ held: 't1' });
      made.page = writer.page({ title: { pol: 'Atak', eng: 'Attack' }, body: 'Wróg nadchodzi.' }, 'Odprawa');
      const [id] = writer.ruleIds(1) ?? [];
      if (id === undefined || made.page === null) return [];
      return [
        { id, label: 'Języki', active: true, conditions: [], actions: [{ kind: 'switchOffAllRules' }] },
      ];
    });
    expect(written.refused).toBeNull();
    commitDocumentEdit(model, createHistory(), written.edit);
    const { texts: document, briefing } = model.main;
    expect(document.texts[made.text ?? 't0']).toEqual({ pol: 'Przetrwaj', eng: 'Survive' });
    expect(made.held).toBe('t1');
    const page = briefing.pages.find((each) => each.id === made.page);
    const layout = page !== undefined && 'layout' in page ? page.layout : [];
    expect(layout.map((block) => ('text' in block ? document.texts[block.text] : null))).toEqual([
      { pol: 'Atak', eng: 'Attack' },
      { pol: 'Wróg nadchodzi.' },
    ]);
  });

  it('writes into a folder the script holds, at its end, named after it, and is refused once it went', () => {
    const { model } = openWithScript(rulesScript());
    const rule = (writer: RecipeWriter): RecipeRule[] => {
      const [id] = writer.ruleIds(1) ?? [];
      return id === undefined
        ? []
        : [{ id, label: 'Dalej', active: true, conditions: [], actions: [{ kind: 'switchOffAllRules' }] }];
    };
    const held = model.main.script.folders.find((folder) => folder.id === 'f1');
    const written = writeRecipe(model, null, { held: 'f1' }, rule);
    expect(written.folder).toBe('f1');
    const history = createHistory();
    commitDocumentEdit(model, history, written.edit);
    const folders = model.main.script.folders;
    expect(folders.length).toBe(rulesScript().folders.length);
    expect(folders[0]?.rules.map((each) => each.id)).toEqual([
      ...(held?.rules.map((each) => each.id) ?? []),
      ...written.rules,
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.recipe', params: { name: held?.label } });
    expect(writeRecipe(model, null, { held: 'f9' }, rule).refused).toBe('gone');
    expect(
      writeRecipe(model, null, 'Nowy', (writer) => [writer.text({ held: 't9' })].flatMap(() => rule(writer)))
        .refused,
    ).toBe('gone');
  });

  it('is refused where it has no rule to write, writing no empty folder', () => {
    const { model } = openWithScript(rulesScript());
    const written = writeRecipe(model, null, 'Pusto', () => []);
    expect(written.refused).toBe('empty');
    expect(written.folder).toBeNull();
  });

  it('never writes a rule with a field left empty', () => {
    const { model } = openWithScript(rulesScript());
    expect(() =>
      writeRecipe(model, null, 'Dziura', (writer) => {
        const [id] = writer.ruleIds(1) ?? [];
        if (id === undefined) return [];
        return [
          {
            id,
            label: 'Dziura',
            active: true,
            conditions: [],
            actions: [{ kind: 'sendGroup', group: 'gp200', destination: null }],
          },
        ];
      }),
    ).toThrow(/empty/);
  });
});
