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
  type ConvertedPage,
  commitTextEdit,
  convertedReplacement,
  deletePage,
  hasMadeUpLabel,
  missingParagraphs,
  renamePage,
  replaceConvertedPage,
  setConvertedText,
  setPagePicture,
  setPageVoice,
  startPageTranslation,
} from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { TEXTS_CONTENT, textsFixture } from '../fixtures/texts.js';

const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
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
    commitTextEdit(model, history, made(replaceConvertedPage(model, null, 'pg2')));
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

  it('makes no page once the page or text ids ran out', () => {
    const { model } = opened();
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t999999999: {} } }, [
      'texts',
    ]);
    expect(addPage(model, null, label)).toBeNull();
    expect(replaceConvertedPage(model, null, 'pg2')).toBeNull();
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

describe('what a converted page keeps and loses as an editor page', () => {
  const NOTHING = {
    views: 0,
    moves: 0,
    pictures: 0,
    recordings: 0,
    headings: 0,
    titleLines: 0,
    coloured: 0,
    centred: 0,
    justified: 0,
    right: 0,
    links: 0,
  };
  const page = (converted: ConvertedPage['converted'], voices?: ConvertedPage['voices']): ConvertedPage => ({
    id: 'pg2',
    label: 'Stara strona',
    converted,
    ...(voices === undefined ? {} : { voices }),
  });

  it('counts the views, the pictures and recordings past the first, and the set paragraphs', () => {
    const rich = page(
      {
        pol: [
          { ...paragraph('title', 'Wyprawa'), align: 'center', color: 'red' },
          picture(PICTURE),
          { ...paragraph('body', 'Dalej'), link: 'pg3', align: 'right' },
          picture(VOICE_PL),
          {
            kind: 'icons',
            icons: [
              [1, 4, 4, 0],
              [0, 7, 0, 0],
            ],
          },
          { kind: 'callback', args: [2000, 1, 0] },
          { kind: 'callback', args: [2000, 2, 0] },
        ],
        eng: [
          { ...paragraph('title', 'Voyage'), align: 'center' },
          { ...paragraph('body', 'On'), align: 'center' },
          { ...paragraph('body', 'And on'), align: 'justify' },
          picture(PICTURE),
          { kind: 'icons', icons: [[1, 4, 4, 0]] },
        ],
      },
      { pol: { '1': VOICE_PL, '2': VOICE_EN }, eng: { '7': VOICE_EN } },
    );
    expect(convertedReplacement(rich)).toEqual({
      keeps: { title: true, text: true, picture: true, recording: true },
      loses: {
        ...NOTHING,
        views: 2,
        pictures: 1,
        recordings: 2,
        coloured: 1,
        centred: 2,
        justified: 1,
        right: 1,
        links: 1,
      },
    });
  });

  it('counts each time the page moves the view, and no recording`s callback', () => {
    const moving = page({
      pol: [
        paragraph('body', 'Tekst'),
        { kind: 'callback', args: [1000, 40, 60] },
        { kind: 'callback', args: [1001, 7, 0] },
        { kind: 'callback', args: [2000, 1, 0] },
      ],
      eng: [paragraph('body', 'Text'), { kind: 'callback', args: [1003, 7, 0] }],
    });
    expect(convertedReplacement(moving)).toEqual({
      keeps: { title: false, text: true, picture: false, recording: false },
      loses: { ...NOTHING, moves: 2 },
    });
  });

  it('counts a picture shown again, and every picture of a language that opens with another one', () => {
    const repeated = page({
      pol: [picture(PICTURE), paragraph('body', 'Tekst'), picture(PICTURE), picture(PICTURE)],
      eng: [picture(VOICE_PL)],
    });
    expect(convertedReplacement(repeated).loses).toEqual({ ...NOTHING, pictures: 2 });
    const other = page({ pol: [picture(PICTURE)], eng: [picture(VOICE_PL), picture(VOICE_PL)] });
    expect(convertedReplacement(other).loses).toEqual({ ...NOTHING, pictures: 2 });
  });

  it('counts the headings after the first, which the layout reads as text, and promises no title a page lacks', () => {
    const headed = page({
      pol: [
        paragraph('title', ''),
        paragraph('title', 'Jeden'),
        paragraph('title', 'Dwa'),
        paragraph('title', 'Trzy'),
      ],
    });
    expect(convertedReplacement(headed)).toEqual({
      keeps: { title: true, text: true, picture: false, recording: false },
      loses: { ...NOTHING, headings: 2 },
    });
    // A title set in several lines is joined into one.
    expect(convertedReplacement(page({ pol: [paragraph('title', 'Wyprawa\n\n na\npółnoc')] })).loses).toEqual(
      {
        ...NOTHING,
        titleLines: 3,
      },
    );
    expect(convertedReplacement(page({ pol: [paragraph('body', 'Tekst')] }))).toEqual({
      keeps: { title: false, text: true, picture: false, recording: false },
      loses: NOTHING,
    });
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

/** The blocks of an editor page; none for a converted or missing one. */
const blocks = (page: Page | undefined) => (page !== undefined && 'layout' in page ? page.layout : []);

describe('a page`s picture and recordings', () => {
  it('writes the one layout, each change one undo step named after the file, and the map loads', () => {
    const { model, stored, history } = opened();
    const layout = () => blocks(model.main.briefing.pages[0]);
    commitTextEdit(model, history, made(setPagePicture(model, null, 'pg1', null, 'bez obrazu')));
    expect(layout()).toEqual([
      { kind: 'title', text: 't10' },
      { kind: 'body', text: 't11' },
      { kind: 'voice', assets: { pol: VOICE_PL, eng: VOICE_EN } },
    ]);
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.pagePicture',
      params: { name: 'bez obrazu' },
    });
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'pol', null, 'bez nagrania')));
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'eng', null, 'bez nagrania')));
    expect(layout()).toEqual([
      { kind: 'title', text: 't10' },
      { kind: 'body', text: 't11' },
    ]);
    expect(valid(model, stored)).toBe(true);

    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'ger', VOICE_EN, 'wstep.wav')));
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'pol', VOICE_PL, 'wstep.wav')));
    commitTextEdit(model, history, made(setPagePicture(model, null, 'pg1', PICTURE, 'fiord.png')));
    expect(layout()).toEqual([
      { kind: 'title', text: 't10' },
      { kind: 'picture', asset: PICTURE },
      { kind: 'body', text: 't11' },
      { kind: 'voice', assets: { pol: VOICE_PL, ger: VOICE_EN } },
    ]);
    const voice = layout().at(-1);
    expect(voice?.kind === 'voice' ? Object.keys(voice.assets) : []).toEqual(['pol', 'ger']);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pagePicture', params: { name: 'fiord.png' } });
    history.undo();
    expect(layout().some((block) => block.kind === 'picture')).toBe(false);
    expect(valid(model, stored)).toBe(true);
  });

  it('changes only the first picture and the first voice block of a page and keeps every other block', () => {
    const { model, stored, history } = opened();
    const briefing = model.main.briefing;
    const handMade: Page = {
      id: 'pg1',
      label: 'Wstęp',
      layout: [
        { kind: 'voice', assets: { eng: VOICE_EN } },
        { kind: 'title', text: 't10', align: 'center' },
        { kind: 'body', text: 't11' },
        { kind: 'picture', asset: PICTURE },
        { kind: 'blank', lines: 2 },
        { kind: 'body', text: 't12' },
        { kind: 'picture', asset: PICTURE },
        { kind: 'voice', assets: { pol: VOICE_PL } },
      ],
    };
    model.setDocument(null, 'briefing', { ...briefing, pages: [handMade, ...briefing.pages.slice(1)] }, [
      'texts',
    ]);
    const layout = () => blocks(model.main.briefing.pages[0]);
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'pol', VOICE_PL, 'wstep.wav')));
    commitTextEdit(model, history, made(setPagePicture(model, null, 'pg1', null, 'bez obrazu')));
    expect(layout()).toEqual([
      { kind: 'voice', assets: { pol: VOICE_PL, eng: VOICE_EN } },
      { kind: 'title', text: 't10', align: 'center' },
      { kind: 'body', text: 't11' },
      { kind: 'blank', lines: 2 },
      { kind: 'body', text: 't12' },
      { kind: 'picture', asset: PICTURE },
      { kind: 'voice', assets: { pol: VOICE_PL } },
    ]);
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'pol', null, 'bez nagrania')));
    commitTextEdit(model, history, made(setPageVoice(model, null, 'pg1', 'eng', null, 'bez nagrania')));
    expect(layout().slice(0, 2)).toEqual([
      { kind: 'title', text: 't10', align: 'center' },
      { kind: 'body', text: 't11' },
    ]);
    expect(layout().at(-1)).toEqual({ kind: 'voice', assets: { pol: VOICE_PL } });
    expect(valid(model, stored)).toBe(true);
    // A sub-map's page with a title alone takes a picture under it.
    commitTextEdit(model, history, made(setPagePicture(model, SUB_MAP, 'pg1', PICTURE, 'fiord.png')));
    expect(blocks(model.subMaps.get(SUB_MAP)?.briefing.pages[0])).toEqual([
      { kind: 'title', text: 't1' },
      { kind: 'picture', asset: PICTURE },
    ]);
  });

  it('keeps the briefing when the file stays, and makes no edit for a page that is gone or converted', () => {
    const { model } = opened();
    const same = made(setPagePicture(model, null, 'pg1', PICTURE, 'fiord.png'));
    expect(same.swaps.every((swap) => swap.document !== 'briefing' || swap.next === swap.base)).toBe(true);
    expect(setPagePicture(model, null, 'pg9', PICTURE, 'fiord.png')).toBeNull();
    expect(setPageVoice(model, null, 'pg2', 'pol', VOICE_PL, 'wstep.wav')).toBeNull();
    expect(setPagePicture(model, 's9', 'pg1', PICTURE, 'fiord.png')).toBeNull();
  });
});
