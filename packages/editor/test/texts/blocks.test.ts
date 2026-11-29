import { type HypertextBlock, voiceCallback } from '@open-northland/data';
import {
  BriefingDocument,
  MAX_BLANK_LINES,
  MetaDocument,
  type PageBlock,
  type PictureAsset,
  StringsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import {
  addParagraph,
  type BlockAt,
  type ConvertedPage,
  commitTextEdit,
  laidLike,
  removeRows,
  setBlockPicture,
  setBlockVoice,
  setConvertedText,
  setGapBefore,
  setTextLook,
  swapRows,
  type TextEdit,
} from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { TEXTS_CONTENT, textsFixture } from '../fixtures/texts.js';

const PICTURE: PictureAsset = {
  id: '0123456789abcdef',
  type: 'image/png',
  bytes: 100,
  width: 64,
  height: 64,
};
const VOICE_PL = '1111111111111111';
const VOICE_EN = '2222222222222222';

function opened() {
  const { map, stored } = textsFixture();
  return { model: openMapModel(map), stored, history: createHistory() };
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
        strings: writeMapDocument(StringsDocument, model.main.strings),
        briefing: writeMapDocument(BriefingDocument, model.main.briefing),
      },
    },
    TEXTS_CONTENT,
  ).ok;
}

function made(edit: TextEdit | null): TextEdit {
  if (edit === null) throw new Error('nothing made');
  return edit;
}

/** Block `at` of page `page` of the main map, read in Polish. */
const at = (block: number, page: 'pg1' | 'pg2' = 'pg1'): BlockAt => ({
  subMap: null,
  page,
  at: block,
  lead: 'pol',
});
const layoutOf = (model: MapModel, id = 'pg1') => {
  const page = model.main.briefing.pages.find((each) => each.id === id);
  return page !== undefined && 'layout' in page ? page.layout : [];
};
const convertedOf = (model: MapModel) => {
  const page = model.main.briefing.pages.find((each) => each.id === 'pg2');
  return page !== undefined && 'converted' in page ? page.converted : {};
};

/** The fixture's editor page `pg1`: a heading, a picture, a paragraph and a voice block. */
const PG1 = [
  { kind: 'title', text: 't10' },
  { kind: 'picture', asset: PICTURE.id },
  { kind: 'body', text: 't11' },
  { kind: 'voice', assets: { pol: VOICE_PL, eng: VOICE_EN } },
] as const;

describe('the blocks of an editor page', () => {
  it('adds a paragraph with a new empty text and removes it with that text, one undo step each', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, made(addParagraph(model, at(1))));
    expect(layoutOf(model)).toEqual([PG1[0], { kind: 'body', text: 't14' }, ...PG1.slice(1)]);
    expect(model.main.strings.texts.t14).toEqual({});
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newBlock', params: {} });
    expect(valid(model, stored)).toBe(true);

    // The removed paragraph's text held no words and nothing else named it, so it goes in the same step.
    commitTextEdit(model, history, made(removeRows(model, at(1), [1])));
    expect(layoutOf(model)).toEqual(PG1);
    expect(model.main.strings.texts.t14).toBeUndefined();
    expect(valid(model, stored)).toBe(true);
    history.undo();
    expect(model.main.strings.texts.t14).toEqual({});
    history.undo();
    expect(layoutOf(model)).toEqual(PG1);

    expect(addParagraph(model, at(9))).toBeNull();
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t999999999: {} } }, [
      'texts',
    ]);
    expect(addParagraph(model, at(0))).toBeNull();
  });

  it('keeps a removed block`s text that holds words or that something else names', () => {
    const { model, history } = opened();
    const strings = model.main.strings;
    model.setDocument(null, 'strings', { ...strings, texts: { ...strings.texts, t1: {} } }, ['texts']);
    const briefing = model.main.briefing;
    const shared: PageBlock[] = [
      ...PG1,
      { kind: 'body', text: 't1' },
      { kind: 'body', text: 't13' },
      { kind: 'title', text: 't13' },
    ];
    const pages = briefing.pages.map((page) => (page.id === 'pg1' ? { ...page, layout: shared } : page));
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts']);

    // `t10` holds words; the empty `t1` is a rule's goal text too; the empty `t13` names two blocks.
    for (const block of [5, 4, 0])
      commitTextEdit(model, history, made(removeRows(model, at(block), [block])));
    expect(model.main.strings.texts).toMatchObject({ t1: {}, t10: { pol: 'Wstęp' }, t13: {} });
    // The last block naming `t13` takes it along.
    commitTextEdit(model, history, made(removeRows(model, at(3), [3])));
    expect(model.main.strings.texts.t13).toBeUndefined();
  });

  it('sets a style, an alignment and an ink on the paragraphs named, keeping their words, the default unwritten', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, made(setTextLook(model, at(0), [2], { style: 'title', color: 'red' })));
    commitTextEdit(model, history, made(setTextLook(model, at(0), [1, 2], { align: 'center' })));
    expect(layoutOf(model)[2]).toEqual({ kind: 'title', text: 't11', align: 'center', color: 'red' });
    // A picture among the rows takes no look.
    expect(layoutOf(model)[1]).toEqual(PG1[1]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.blockAlign', params: {} });
    expect(valid(model, stored)).toBe(true);

    commitTextEdit(model, history, made(setTextLook(model, at(0), [2], { align: null, color: null })));
    expect(layoutOf(model)[2]).toEqual({ kind: 'title', text: 't11' });
    const same = made(setTextLook(model, at(0), [2], { style: 'title' }));
    expect(same.swaps.every((swap) => swap.document !== 'briefing' || swap.next === swap.base)).toBe(true);
    history.undo();
    expect(layoutOf(model)[2]).toEqual({ kind: 'title', text: 't11', align: 'center', color: 'red' });
  });

  it('makes a paragraph a spoken line or a signature, the speaker a new empty text that goes with the line', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, made(setTextLook(model, at(0), [2], { align: 'center', color: 'red' })));
    commitTextEdit(model, history, made(setTextLook(model, at(0), [2], { style: 'speech' })));
    const spoken = layoutOf(model)[2];
    const speaker = spoken?.kind === 'speech' ? spoken.speaker : 't0';
    expect(spoken).toEqual({ kind: 'speech', speaker, text: 't11' });
    expect(model.main.strings.texts[speaker]).toEqual({});
    expect(valid(model, stored)).toBe(true);
    // The book sets a spoken line its own way, so an alignment does not reach it.
    const aligned = made(setTextLook(model, at(0), [2], { align: 'right' }));
    expect(aligned.swaps.every((swap) => swap.document !== 'briefing' || swap.next === swap.base)).toBe(true);
    commitTextEdit(model, history, made(setTextLook(model, at(0), [2], { style: 'signature' })));
    expect(layoutOf(model)[2]).toEqual({ kind: 'signature', text: 't11' });
    expect(model.main.strings.texts[speaker]).toBeUndefined();
    expect(valid(model, stored)).toBe(true);
    history.undo();
    expect([layoutOf(model)[2], model.main.strings.texts[speaker]]).toEqual([spoken, {}]);
  });

  it('holds the empty lines before a row to the format`s count', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, made(setGapBefore(model, at(2), MAX_BLANK_LINES + 1)));
    expect(layoutOf(model)[2]).toEqual({ kind: 'blank', lines: MAX_BLANK_LINES });
  });

  it('adds a second picture, takes another one into a block and lets a picture block go for none', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, made(setBlockPicture(model, at(4), PICTURE, true, 'fiord.png')));
    expect(layoutOf(model)[4]).toEqual({ kind: 'picture', asset: PICTURE.id });
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.pagePicture', params: { name: 'fiord.png' } });
    commitTextEdit(model, history, made(setBlockPicture(model, at(1), null, false, 'bez obrazu')));
    expect(layoutOf(model)).toEqual([PG1[0], PG1[2], PG1[3], { kind: 'picture', asset: PICTURE.id }]);
    expect(valid(model, stored)).toBe(true);
    expect(setBlockPicture(model, at(0), PICTURE, false, 'fiord.png')).toBeNull();
  });

  it('sets a recording per language, the voice block going with its last one, and adds a new one', () => {
    const { model, stored, history } = opened();
    commitTextEdit(model, history, made(setBlockVoice(model, at(3), 'ger', VOICE_EN, false, 'lektor.wav')));
    const voice = layoutOf(model)[3];
    expect(voice?.kind === 'voice' ? Object.keys(voice.assets) : []).toEqual(['pol', 'eng', 'ger']);
    commitTextEdit(model, history, made(setBlockVoice(model, at(3), 'pol', null, false, 'bez nagrania')));
    commitTextEdit(model, history, made(setBlockVoice(model, at(3), 'eng', null, false, 'bez nagrania')));
    commitTextEdit(model, history, made(setBlockVoice(model, at(3), 'ger', null, false, 'bez nagrania')));
    expect(layoutOf(model)).toEqual(PG1.slice(0, 3));
    commitTextEdit(model, history, made(setBlockVoice(model, at(0), 'pol', VOICE_PL, true, 'wstep.wav')));
    expect(layoutOf(model)[0]).toEqual({ kind: 'voice', assets: { pol: VOICE_PL } });
    expect(valid(model, stored)).toBe(true);
    expect(setBlockVoice(model, at(0), 'pol', null, true, 'bez nagrania')).toBeNull();
    expect(setBlockVoice(model, at(1), 'pol', VOICE_PL, false, 'wstep.wav')).toBeNull();
  });

  it('writes a sub-map`s page alone and makes no edit for a page that is gone', () => {
    const { model, history } = opened();
    const sub = { subMap: SUB_MAP, page: 'pg1', at: 1, lead: 'pol' } as const;
    commitTextEdit(model, history, made(addParagraph(model, sub)));
    const page = model.subMaps.get(SUB_MAP)?.briefing.pages[0];
    expect(page !== undefined && 'layout' in page ? page.layout[1] : null).toMatchObject({ kind: 'body' });
    expect(layoutOf(model)).toEqual(PG1);
    expect(swapRows(model, { ...sub, page: 'pg9' }, 1)).toBeNull();
    expect(removeRows(model, { ...sub, subMap: 's9' }, [1])).toBeNull();
  });
});

describe('the blocks of a converted page', () => {
  const text = (words: string, style: 'title' | 'body' = 'body') =>
    ({ kind: 'text', style, text: words }) as const;
  const picture = { kind: 'picture', file: `${PICTURE.id}.png`, width: 64, height: 64 } as const;
  const view: HypertextBlock = { kind: 'icons', icons: [[1, 4, 4, 0]] };
  /** Polish and English laid out alike, German with a paragraph of its own. */
  const page: ConvertedPage = {
    id: 'pg2',
    label: 'Stara strona',
    converted: {
      pol: [text('Wyprawa', 'title'), picture, text('Płyniemy.'), view],
      eng: [text('Voyage', 'title'), picture, text('We sail.'), view],
      ger: [text('Reise', 'title'), text('Wir segeln.'), text('Morgen.')],
    },
  };
  function withPage() {
    const opening = opened();
    const briefing = opening.model.main.briefing;
    const pages = briefing.pages.map((each) => (each.id === 'pg2' ? page : each));
    opening.model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts']);
    return opening;
  }

  it('writes each language laid out like the one read, and keeps a language laid out otherwise', () => {
    const { model, history } = withPage();
    const { converted } = page;
    expect(laidLike(page, 'pol')).toEqual(['pol', 'eng']);
    commitTextEdit(model, history, made(addParagraph(model, at(2, 'pg2'))));
    commitTextEdit(model, history, made(setTextLook(model, at(2, 'pg2'), [2], { align: 'right' })));
    commitTextEdit(model, history, made(setTextLook(model, at(2, 'pg2'), [2], { color: 'dimmed' })));
    commitTextEdit(model, history, made(swapRows(model, at(3, 'pg2'), 1)));
    const added = { kind: 'text', style: 'body', text: '', align: 'right', color: 'dimmed' };
    expect(convertedOf(model)).toEqual({
      pol: [text('Wyprawa', 'title'), picture, added, view, text('Płyniemy.')],
      eng: [text('Voyage', 'title'), picture, added, view, text('We sail.')],
      ger: converted.ger,
    });
    commitTextEdit(model, history, made(setTextLook(model, at(4, 'pg2'), [4], { style: 'title' })));
    commitTextEdit(model, history, made(removeRows(model, at(1, 'pg2'), [1])));
    expect(convertedOf(model).eng).toEqual([text('Voyage', 'title'), added, view, text('We sail.', 'title')]);

    for (let step = 0; step < 6; step++) history.undo();
    expect(convertedOf(model)).toEqual(converted);
  });

  it('leaves every other language its title when a heading comes before it', () => {
    const { model, history } = withPage();
    const opening = () => [convertedOf(model).pol?.[0], convertedOf(model).eng?.[0]];
    // Above the title the read language takes the empty heading as its title, English an empty paragraph.
    commitTextEdit(model, history, made(addParagraph(model, at(0, 'pg2'))));
    commitTextEdit(model, history, made(setTextLook(model, at(0, 'pg2'), [0], { style: 'title' })));
    expect(convertedOf(model).eng?.slice(0, 2)).toEqual([text(''), text('Voyage', 'title')]);
    expect(opening()).toEqual([text('', 'title'), text('')]);
    // Below it the heading is a sub-heading in every language.
    commitTextEdit(model, history, made(addParagraph(model, at(2, 'pg2'))));
    commitTextEdit(model, history, made(setTextLook(model, at(2, 'pg2'), [2], { style: 'title' })));
    expect(convertedOf(model).eng?.[2]).toEqual(text('', 'title'));

    commitTextEdit(model, history, made(setTextLook(model, at(0, 'pg2'), [0], { style: 'body' })));
    commitTextEdit(model, history, made(setTextLook(model, at(0, 'pg2'), [0], { style: 'title' })));
    expect(opening()).toEqual([text('', 'title'), text('')]);
    // A paragraph with words takes the heading as the read language does.
    const written = setConvertedText(model, null, 'pg2', 'eng', 0, 'Prologue');
    if (written === null || written === 'emptyLine') throw new Error('the paragraph takes words');
    commitTextEdit(model, history, written);
    commitTextEdit(model, history, made(setTextLook(model, at(0, 'pg2'), [0], { style: 'body' })));
    commitTextEdit(model, history, made(setTextLook(model, at(0, 'pg2'), [0], { style: 'title' })));
    expect(opening()).toEqual([text('', 'title'), text('Prologue', 'title')]);
  });

  it('lets a recording go with the last callback that plays it in a language', () => {
    const { model, stored, history } = withPage();
    const speech = (clip: number): HypertextBlock => ({ kind: 'callback', args: voiceCallback(clip) });
    const voiced: ConvertedPage = {
      ...page,
      converted: {
        pol: [text('Wyprawa', 'title'), speech(3), text('Płyniemy.'), speech(4), speech(3)],
        eng: [text('Voyage', 'title'), speech(3), text('We sail.'), speech(4), speech(3)],
        ger: [text('Reise', 'title'), speech(4)],
      },
      voices: { pol: { 3: VOICE_PL, 4: VOICE_PL }, eng: { 3: VOICE_EN }, ger: { 4: VOICE_EN } },
    };
    const briefing = model.main.briefing;
    const pages = briefing.pages.map((each) => (each.id === 'pg2' ? voiced : each));
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts']);
    const voicesOf = () => {
      const held = model.main.briefing.pages.find((each) => each.id === 'pg2');
      return held !== undefined && 'converted' in held ? held.voices : undefined;
    };

    // Another callback still plays clip 3.
    commitTextEdit(model, history, made(removeRows(model, at(1, 'pg2'), [1])));
    expect(voicesOf()).toBe(voiced.voices);
    commitTextEdit(model, history, made(removeRows(model, at(3, 'pg2'), [3])));
    expect(voicesOf()).toEqual({ pol: { 4: VOICE_PL }, ger: { 4: VOICE_EN } });
    commitTextEdit(model, history, made(removeRows(model, at(2, 'pg2'), [2])));
    commitTextEdit(model, history, made(removeRows(model, { ...at(1, 'pg2'), lead: 'ger' }, [1])));
    expect(voicesOf()).toBeUndefined();
    expect(valid(model, stored)).toBe(true);
    for (let step = 0; step < 4; step++) history.undo();
    expect(voicesOf()).toBe(voiced.voices);
  });

  it('keeps a recording no callback of the page played', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, made(setGapBefore(model, at(0, 'pg2'), 1)));
    const held = model.main.briefing.pages.find((each) => each.id === 'pg2');
    expect(held !== undefined && 'converted' in held ? held.voices : undefined).toEqual({
      eng: { 1: VOICE_EN },
    });
  });

  it('takes a picture into a block and adds one with the picture`s size, and sets no recording', () => {
    const { model, history } = withPage();
    const wide: PictureAsset = { ...PICTURE, id: 'fedcba9876543210', width: 320, height: 200 };
    commitTextEdit(model, history, made(setBlockPicture(model, at(1, 'pg2'), wide, false, 'mapa.png')));
    commitTextEdit(model, history, made(setBlockPicture(model, at(0, 'pg2'), PICTURE, true, 'fiord.png')));
    const shown = { kind: 'picture', file: `${wide.id}.png`, width: 320, height: 200 };
    expect(convertedOf(model).pol?.slice(0, 3)).toEqual([picture, text('Wyprawa', 'title'), shown]);
    expect(convertedOf(model).ger?.[0]).toEqual(text('Reise', 'title'));
    expect(setBlockVoice(model, at(0, 'pg2'), 'pol', VOICE_PL, true, 'wstep.wav')).toBeNull();
    // A page read in a language it lacks takes no edit.
    expect(addParagraph(model, { ...at(0, 'pg2'), lead: 'ita' })).toBeNull();
  });
});
