import {
  BriefingDocument,
  MAX_LABEL_CHARS,
  type MapDocuments,
  MetaDocument,
  type Rule,
  ScriptDocument,
  StringsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { scriptIndex } from '../../src/rules/index.js';
import {
  addPage,
  commitTextEdit,
  deletePage,
  renamePage,
  replaceConvertedPage,
} from '../../src/texts/index.js';
import { TEXTS_CONTENT, textsFixture } from '../fixtures/texts.js';

const PICTURE = '0123456789abcdef';
const VOICE_EN = '2222222222222222';
const label = (n: number) => `Strona ${n}`;

/** Rule `r3` shows the editor page `pg1` twice and the converted page `pg2` once. */
const SHOWS_PAGES: Rule = {
  id: 'r3',
  label: 'Odprawy',
  active: true,
  visible: false,
  require: 'all',
  conditions: [{ op: 'True' }],
  actions: [
    { op: 'PlayCutscene', page: 'pg1', replay: false },
    { op: 'PlayCutscene', page: 'pg2', replay: true },
    { op: 'PlayCutscene', page: 'pg1', replay: true },
  ],
};

/** The texts fixture with `SHOWS_PAGES` in its first folder, and its stored files. */
function opened() {
  const { map, stored } = textsFixture();
  const script = map.main.script;
  const [first, ...rest] = script.folders;
  if (first === undefined) throw new Error('the fixture has a folder');
  const folders = [{ ...first, rules: [...first.rules, SHOWS_PAGES] }, ...rest];
  const documents: MapDocuments = { ...map, main: { ...map.main, script: { ...script, folders } } };
  return { model: openMapModel(documents), stored, history: createHistory() };
}

/** Whether the main map's documents as `model` holds them pass the format's checks. */
function valid(model: MapModel, stored: ReturnType<typeof textsFixture>['stored']): boolean {
  return validateMap(
    {
      copy: 'whole',
      assets: null,
      subMaps: stored.subMaps,
      documents: {
        ...stored.documents,
        meta: writeMapDocument(MetaDocument, model.meta),
        script: writeMapDocument(ScriptDocument, model.main.script),
        strings: writeMapDocument(StringsDocument, model.main.strings),
        briefing: writeMapDocument(BriefingDocument, model.main.briefing),
      },
    },
    TEXTS_CONTENT,
  ).ok;
}

const pageLabels = (model: MapModel) => model.main.briefing.pages.map((page) => page.label);
const shownPages = (model: MapModel) =>
  model.main.script.folders
    .flatMap((folder) => folder.rules)
    .flatMap((rule) => rule.actions)
    .flatMap((line) => (line.op === 'PlayCutscene' ? [line.page] : []));

describe('a new briefing page', () => {
  it('takes the next label no page holds and two empty texts, in one undo step', () => {
    const { model, stored, history } = opened();
    const first = addPage(model, null, label);
    commitTextEdit(model, history, first.edit);
    expect(first.page).toBe('pg3');
    expect(model.main.briefing.pages.at(-1)).toEqual({
      id: 'pg3',
      label: 'Strona 3',
      layout: [
        { kind: 'title', text: 't14' },
        { kind: 'body', text: 't15' },
      ],
    });
    expect([model.main.strings.texts.t14, model.main.strings.texts.t15]).toEqual([{}, {}]);
    expect(valid(model, stored)).toBe(true);

    commitTextEdit(model, history, renamePage(model, null, 'pg1', 'Strona 4'));
    commitTextEdit(model, history, addPage(model, null, label).edit);
    expect(pageLabels(model)).toEqual(['Strona 4', 'Stara strona', 'Strona 3', 'Strona 5']);

    history.undo();
    history.undo();
    history.undo();
    expect(model.main.briefing.pages.map((page) => page.id)).toEqual(['pg1', 'pg2']);
    expect(model.main.strings.texts.t14).toBeUndefined();
  });
});

describe('renaming a briefing page', () => {
  it('keeps every rule`s reference, keeps a label for an empty one and makes a taken one unique', () => {
    const { model, history } = opened();
    const script = model.main.script;
    const usesBefore = scriptIndex(model.main).usesOf('pg1');
    commitTextEdit(model, history, renamePage(model, null, 'pg1', '  Przybycie  '));
    expect(pageLabels(model)).toEqual(['Przybycie', 'Stara strona']);
    expect(model.main.script).toBe(script);
    expect(shownPages(model)).toEqual(['pg1', 'pg2', 'pg1']);
    expect(scriptIndex(model.main).usesOf('pg1')).toEqual(usesBefore);

    const empty = renamePage(model, null, 'pg1', '   ');
    expect(empty.swaps.every((swap) => swap.document !== 'briefing' || swap.next === swap.base)).toBe(true);
    commitTextEdit(model, history, renamePage(model, null, 'pg1', 'Stara strona'));
    expect(pageLabels(model)).toEqual(['Stara strona (2)', 'Stara strona']);

    const long = renamePage(model, null, 'pg2', 'x'.repeat(MAX_LABEL_CHARS + 1));
    expect(long.clipped).toBe(true);
    commitTextEdit(model, history, long);
    expect(model.main.briefing.pages[1]?.label).toHaveLength(MAX_LABEL_CHARS);
  });
});

describe('deleting a briefing page', () => {
  it('empties every rule field that shows it, keeps its texts, and one undo brings both back', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, deletePage(model, null, 'pg1'));
    expect(model.main.briefing.pages.map((page) => page.id)).toEqual(['pg2']);
    expect(shownPages(model)).toEqual([null, 'pg2', null]);
    expect(model.main.strings.texts.t10).toEqual({ pol: 'Wstęp', eng: 'Introduction' });

    history.undo();
    expect(model.main.briefing.pages.map((page) => page.id)).toEqual(['pg1', 'pg2']);
    expect(shownPages(model)).toEqual(['pg1', 'pg2', 'pg1']);
    expect(valid(model, stored)).toBe(true);
  });

  it('leaves the script as it was when no rule shows the page', () => {
    const { map } = textsFixture();
    const model = openMapModel(map);
    const script = model.main.script;
    commitTextEdit(model, createHistory(), deletePage(model, null, 'pg2'));
    expect(model.main.script).toBe(script);
  });
});

describe('replacing a converted page with an editor page', () => {
  it('keeps the title and text of each language, the first picture and each first recording', () => {
    const { model, stored, history } = opened();
    const text = (style: 'title' | 'body', words: string) => ({ kind: 'text', style, text: words }) as const;
    const converted: BriefingDocument = {
      ...model.main.briefing,
      pages: [
        model.main.briefing.pages[0] ?? { id: 'pg1', label: 'Wstęp', layout: [] },
        {
          id: 'pg2',
          label: 'Stara strona',
          converted: {
            pol: [
              text('title', 'Wyprawa\n na północ'),
              text('body', 'Linia 1\nLinia 2'),
              { kind: 'blank', lines: 2 },
              { kind: 'picture', file: `${PICTURE}.png`, width: 64, height: 64 },
              text('body', 'Akapit'),
              { kind: 'icons', icons: [[1000, 4, 4, 0]] },
            ],
            eng: [text('title', 'Voyage'), { kind: 'callback', args: [2000, 1, 0] }, text('body', 'Line')],
          },
          voices: { eng: { '1': VOICE_EN } },
        },
      ],
    };
    model.setDocument(null, 'briefing', converted, ['texts']);
    commitTextEdit(model, history, replaceConvertedPage(model, null, 'pg2'));
    expect(model.main.briefing.pages[1]).toEqual({
      id: 'pg2',
      label: 'Stara strona',
      layout: [
        { kind: 'title', text: 't14' },
        { kind: 'picture', asset: PICTURE },
        { kind: 'body', text: 't15' },
        { kind: 'voice', assets: { eng: VOICE_EN } },
      ],
    });
    expect(model.main.strings.texts.t14).toEqual({ pol: 'Wyprawa na północ', eng: 'Voyage' });
    expect(model.main.strings.texts.t15).toEqual({ pol: 'Linia 1\nLinia 2\n\n\nAkapit', eng: 'Line' });
    expect(shownPages(model)).toEqual(['pg1', 'pg2', 'pg1']);
    expect(valid(model, stored)).toBe(true);

    history.undo();
    expect(model.main.briefing.pages[1]).toEqual(converted.pages[1]);
    expect(model.main.strings.texts.t14).toBeUndefined();
  });
});
