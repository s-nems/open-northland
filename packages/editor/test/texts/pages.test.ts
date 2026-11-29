import {
  BriefingDocument,
  MAX_LABEL_CHARS,
  type MapDocuments,
  MetaDocument,
  type Page,
  type Rule,
  ScriptDocument,
  StringsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { assetUses } from '../../src/assets/index.js';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { scriptIndex } from '../../src/rules/index.js';
import {
  addPage,
  commitTextEdit,
  deletePage,
  hasMadeUpLabel,
  missingParagraphs,
  renamePage,
  setConvertedText,
  startPageTranslation,
} from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { TEXTS_CONTENT, textsFixture } from '../fixtures/texts.js';

const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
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

/** What an edit made, which a map with ids left always makes. */
function made<Made>(edit: Made | string | null): Made {
  if (edit === null || typeof edit === 'string') throw new Error(`nothing made: ${edit}`);
  return edit;
}

describe('a new briefing page', () => {
  it('takes the next label no page holds and two empty texts, in one undo step', () => {
    const { model, stored, history } = opened();
    const first = made(addPage(model, null, label));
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
    commitTextEdit(model, history, made(addPage(model, null, label)).edit);
    expect(pageLabels(model)).toEqual(['Strona 4', 'Stara strona', 'Strona 3', 'Strona 5']);

    history.undo();
    history.undo();
    history.undo();
    expect(model.main.briefing.pages.map((page) => page.id)).toEqual(['pg1', 'pg2']);
    expect(model.main.strings.texts.t14).toBeUndefined();
  });

  it('makes no page once the text ids ran out', () => {
    const { model } = opened();
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t999999999: {} } }, [
      'texts',
    ]);
    expect(addPage(model, null, label)).toBeNull();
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

/** A title as long as a label holds, so its repeat is cut to make room for its number. */
const LONG_TITLE = 'T'.repeat(MAX_LABEL_CHARS);
const paragraph = (style: 'title' | 'body', words: string) => ({ kind: 'text', style, text: words }) as const;
const picture = (id: string) => ({ kind: 'picture', file: `${id}.png`, width: 64, height: 64 }) as const;

/** The fixture's briefing with `page` in place of its converted page `pg2`. */
function withConverted(model: MapModel, page: Page): BriefingDocument {
  const briefing = model.main.briefing;
  const next = { ...briefing, pages: briefing.pages.map((each) => (each.id === page.id ? page : each)) };
  model.setDocument(null, 'briefing', next, ['texts']);
  return next;
}

describe('a paragraph of a converted page', () => {
  /** A page with a centred red title, a picture, a map view and a recording, in two languages. */
  const page: Page = {
    id: 'pg2',
    label: 'Stara strona',
    converted: {
      pol: [
        { ...paragraph('title', 'Wyprawa'), align: 'center', color: 'red' },
        picture(PICTURE),
        paragraph('body', 'Płyniemy na pułnoc.\nJutro.'),
        { kind: 'icons', icons: [[1, 4, 4, 0]] },
        { kind: 'callback', args: [2000, 1, 0] },
      ],
      eng: [paragraph('title', 'Voyage'), paragraph('body', 'North.')],
    },
    voices: { pol: { '1': VOICE_PL } },
  };

  it('takes the new text and keeps every other block, language and recording as it was', () => {
    const { model, stored, history } = opened();
    const before = withConverted(model, page);
    const edit = made(setConvertedText(model, null, 'pg2', 'pol', 2, '  Płyniemy na północ.\r\nJutro. '));
    commitTextEdit(model, history, edit);
    const after = model.main.briefing.pages[1];
    if (after === undefined || !('converted' in after)) throw new Error('the page stays converted');
    expect(after.converted.pol?.[2]).toEqual(paragraph('body', 'Płyniemy na północ.\nJutro.'));
    for (const at of [0, 1, 3, 4]) expect(after.converted.pol?.[at]).toBe(page.converted.pol?.[at]);
    expect(after.converted.eng).toBe(page.converted.eng);
    expect(after.voices).toBe(page.voices);
    expect(model.main.briefing.pages[0]).toBe(before.pages[0]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pageText', params: {} });
    expect(valid(model, stored)).toBe(true);

    history.undo();
    expect(model.main.briefing).toBe(before);

    commitTextEdit(model, history, made(setConvertedText(model, null, 'pg2', 'pol', 0, 'Rejs')));
    const titled = model.main.briefing.pages[1];
    expect(titled !== undefined && 'converted' in titled ? titled.converted.pol?.[0] : null).toEqual({
      ...paragraph('title', 'Rejs'),
      align: 'center',
      color: 'red',
    });
  });

  it('is a translation in another language, keeps an emptied paragraph in place and makes no step of the same text', () => {
    const { model, history } = opened();
    const before = withConverted(model, page);
    commitTextEdit(model, history, made(setConvertedText(model, null, 'pg2', 'eng', 0, ' ')));
    expect(history.nextUndo?.name.key).toBe('texts.steps.translation');
    const after = model.main.briefing.pages[1];
    expect(after !== undefined && 'converted' in after ? after.converted.eng : []).toEqual([
      paragraph('title', ''),
      paragraph('body', 'North.'),
    ]);
    history.undo();
    const same = made(setConvertedText(model, null, 'pg2', 'eng', 1, 'North.'));
    expect(same.swaps.every((swap) => swap.document !== 'briefing' || swap.next === before)).toBe(true);
  });

  it('writes a sub-map`s page into that sub-map`s briefing alone, and undo gives its document back byte for byte', () => {
    const { model, history } = opened();
    const sub = model.subMaps.get(SUB_MAP);
    if (sub === undefined) throw new Error('the fixture has a sub-map');
    const converted: Page = {
      id: 'pg7',
      label: 'Jaskinia',
      converted: { pol: [paragraph('body', 'Ciemno.')] },
    };
    model.setDocument(SUB_MAP, 'briefing', { ...sub.briefing, pages: [...sub.briefing.pages, converted] }, [
      'texts',
    ]);
    const main = model.main.briefing;
    const stored = () => writeMapDocument(BriefingDocument, model.subMaps.get(SUB_MAP)?.briefing ?? main);
    const before = stored();
    commitTextEdit(model, history, made(setConvertedText(model, SUB_MAP, 'pg7', 'pol', 0, 'Jasno.')));
    expect(model.main.briefing).toBe(main);
    expect(model.subMaps.get(SUB_MAP)?.briefing.pages.at(-1)).toMatchObject({
      converted: { pol: [{ text: 'Jasno.' }] },
    });
    expect(history.nextUndo?.subMap).toBe(SUB_MAP);
    history.undo();
    expect(stored()).toBe(before);
  });

  it('refuses a text with an empty line inside, which would read as two paragraphs of one block', () => {
    const { model } = opened();
    withConverted(model, page);
    expect(setConvertedText(model, null, 'pg2', 'pol', 2, 'Płyniemy.\n \nJutro.')).toBe('emptyLine');
    expect(setConvertedText(model, null, 'pg2', 'pol', 2, 'Płyniemy.\r\n\r\nJutro.')).toBe('emptyLine');
    expect(typeof setConvertedText(model, null, 'pg2', 'pol', 2, '\n\nPłyniemy.\nJutro.\n\n')).toBe('object');
  });

  it('writes nothing where the page holds no paragraph', () => {
    const { model } = opened();
    withConverted(model, page);
    expect(setConvertedText(model, null, 'pg2', 'pol', 1, 'x')).toBeNull();
    expect(setConvertedText(model, null, 'pg2', 'pol', 9, 'x')).toBeNull();
    expect(setConvertedText(model, null, 'pg2', 'ger', 0, 'x')).toBeNull();
    expect(setConvertedText(model, null, 'pg1', 'pol', 0, 'x')).toBeNull();
    expect(setConvertedText(model, null, 'pg9', 'pol', 0, 'x')).toBeNull();
  });
});

describe('a translation of a converted page started from its layout', () => {
  const page: Page = {
    id: 'pg2',
    label: 'Stara strona',
    converted: {
      pol: [
        { ...paragraph('title', 'Wyprawa'), align: 'center', color: 'red' },
        { kind: 'blank', lines: 2 },
        picture(PICTURE),
        paragraph('body', 'Płyniemy.'),
        { kind: 'icons', icons: [[1, 4, 4, 0]] },
        { kind: 'callback', args: [1000, 4, 6] },
        { kind: 'callback', args: [2000, 1, 0] },
      ],
    },
    voices: { pol: { '1': VOICE_PL } },
  };

  it('copies the layout with empty paragraphs in one step, and the map still loads with the same files in use', () => {
    const { model, stored, history } = opened();
    const before = withConverted(model, page);
    // A language the page lacks misses every paragraph its reader gets in another one.
    const absent = [
      { page: 'pg2', block: 0, absent: true },
      { page: 'pg2', block: 3, absent: true },
    ];
    expect(missingParagraphs(model.main.briefing, 'ger')).toEqual(absent);
    const uses = () => JSON.stringify([...assetUses(model)]);
    const usedBefore = uses();
    commitTextEdit(model, history, made(startPageTranslation(model, null, 'pg2', 'ger', 'pol', 'Deutsch')));
    const after = model.main.briefing.pages[1];
    if (after === undefined || !('converted' in after) || !('converted' in page))
      throw new Error('converted');
    expect(Object.keys(after.converted)).toEqual(['pol', 'ger']);
    expect(after.converted.pol).toBe(page.converted.pol);
    expect(after.voices).toBe(page.voices);
    expect(after.converted.ger).toEqual(
      page.converted.pol?.map((block) => (block.kind === 'text' ? { ...block, text: '' } : block)),
    );
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.startTranslation',
      params: { language: 'Deutsch' },
    });
    expect(valid(model, stored)).toBe(true);
    expect(uses()).toBe(usedBefore);
    // As many are missing once the translation is started, each an empty paragraph of its own.
    expect(missingParagraphs(model.main.briefing, 'ger')).toEqual(
      absent.map((each) => ({ ...each, absent: false })),
    );
    expect(missingParagraphs(model.main.briefing, 'pol')).toEqual([]);
    history.undo();
    expect(model.main.briefing).toBe(before);
  });

  it('starts none for a language the page holds or from one it lacks', () => {
    const { model } = opened();
    withConverted(model, page);
    expect(startPageTranslation(model, null, 'pg2', 'pol', 'pol', 'Polski')).toBeNull();
    expect(startPageTranslation(model, null, 'pg2', 'ger', 'eng', 'Deutsch')).toBeNull();
    expect(startPageTranslation(model, null, 'pg1', 'ger', 'pol', 'Deutsch')).toBeNull();
  });
});

describe('a label the conversion made up', () => {
  it('is the number of an untitled page or the repeat of a title another page holds', () => {
    const { model } = opened();
    const converted = (id: Page['id'], label: string): Page => ({ id, label, converted: {} });
    const pages: Page[] = [
      converted('pg70', 'Strona 70'),
      converted('pg71', 'Strona 70 (2)'),
      converted('pg72', 'ZADANIE'),
      converted('pg73', 'ZADANIE (2)'),
      converted('pg74', 'Rok (1066)'),
      converted('pg75', 'Strona 9'),
      converted('pg76', LONG_TITLE),
      converted('pg77', `${LONG_TITLE.slice(0, MAX_LABEL_CHARS - ' (2)'.length)} (2)`),
      { id: 'pg1', label: 'Strona 1', layout: [] },
    ];
    const briefing = { ...model.main.briefing, pages };
    expect(pages.map((page) => hasMadeUpLabel(briefing, page))).toEqual([
      true,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
      false,
    ]);
  });
});
