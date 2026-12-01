import { LANGUAGES, type Language, MUSIC_TYPE_LIMIT } from '@open-northland/data';
import {
  BriefingDocument,
  MAX_AUTHOR_CHARS,
  MAX_TEXT_CHARS,
  MAX_TITLE_CHARS,
  MetaDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { saveDocuments } from '../../src/io/index.js';
import { type MapContent, type MapModel, openMapModel } from '../../src/model/index.js';
import {
  commitTextEdit,
  dropText,
  type MapTextEntry,
  type MapTexts,
  mapTexts,
  removeLanguage,
  setAuthor,
  setMusic,
  setText,
  type TextEdit,
} from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { revalidated, textsFixture } from '../fixtures/texts.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };

function opened() {
  const { map, stored } = textsFixture();
  const model = openMapModel(map);
  return { model, stored, history: createHistory(), texts: mapTexts(model) };
}

function entryOf(map: MapContent, kind: string, text?: string): MapTextEntry {
  const found = mapTexts(map)
    .entries()
    .find(({ place }) =>
      place.kind === 'record' ? place.subMap === null && place.text === text : place.kind === kind,
    );
  if (found === undefined) throw new Error(`no entry ${kind} ${text}`);
  return found;
}

const nextOf = (edit: TextEdit, document: string) => {
  const swap = edit.swaps.find((each) => each.document === document);
  return swap !== undefined && 'next' in swap ? swap.next : undefined;
};

describe('writing a text', () => {
  it('writes a translation, trimmed, as „tłumaczenie tekstu”, and an emptied one leaves the record', () => {
    const { model, history } = opened();
    const added = setText(model, entryOf(model, 'record', 't4'), 'eng', '  Franks ');
    expect(added.step).toEqual({ key: 'texts.steps.translation', params: {} });
    commitTextEdit(model, history, added);
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie', eng: 'Franks' });
    commitTextEdit(model, history, setText(model, entryOf(model, 'record', 't4'), 'eng', ''));
    expect(model.main.texts.texts.t4).toEqual({ pol: 'Frankowie' });
  });

  it('names the step of the required language after the text', () => {
    const { model } = opened();
    const step = (kind: string, text?: string) =>
      setText(model, entryOf(model, kind, text), 'pol', 'Nowy').step.key;
    expect(['title', 'description', 'modeTitle'].map((kind) => step(kind))).toEqual([
      'texts.steps.mapName',
      'texts.steps.mapDescription',
      'texts.steps.modeText',
    ]);
    expect(['t1', 't2', 't10'].map((text) => step('record', text))).toEqual([
      'texts.steps.ruleText',
      'texts.steps.playerName',
      'texts.steps.pageText',
    ]);
  });

  it('keeps the last language of the title, and an emptied description or mode description leaves', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, setText(model, entryOf(model, 'title'), 'eng', ''));
    const unchanged = setText(model, entryOf(model, 'title'), 'pol', ' ');
    expect(nextOf(unchanged, 'meta')).toBe(model.meta);
    commitTextEdit(model, history, setText(model, entryOf(model, 'description'), 'pol', ''));
    commitTextEdit(model, history, setText(model, entryOf(model, 'modeDescription'), 'pol', ''));
    expect(model.meta.title).toEqual({ pol: 'Fiord' });
    expect('description' in model.meta).toBe(false);
    expect(model.meta.listing.mode).toEqual({
      of: 'dolina',
      title: { pol: 'Szybka gra', eng: 'Quick game' },
    });
  });
});

describe('removing a language', () => {
  it('takes its words from every text and its recordings from every page, and counts them', () => {
    const { model, history, stored } = opened();
    const removal = removeLanguage(model, 'eng', 'English');
    // Title, mode title, t1, t2, t5, t9, t10 and t12; the converted page; both pages' voices.
    expect([removal.texts, removal.pages, removal.voices]).toEqual([8, 1, 2]);
    expect(removal.edit.step).toEqual({ key: 'texts.steps.removeLanguage', params: { language: 'English' } });
    commitTextEdit(model, history, removal.edit);

    expect(mapTexts(model).languages()).toEqual(['pol']);
    const [editorPage, converted] = model.main.briefing.pages;
    expect(editorPage !== undefined && 'layout' in editorPage && editorPage.layout.at(-1)).toEqual({
      kind: 'voice',
      assets: { pol: '1111111111111111' },
    });
    expect(converted).toEqual({
      id: 'pg2',
      label: 'Stara strona',
      converted: { pol: [{ kind: 'paragraph', style: 'body', words: 'Stara strona' }, { kind: 'voice' }] },
    });
    expect(revalidated(model, stored).ok).toBe(true);
  });

  it("takes a sub-map's description in the language, and the description once nothing else holds it", () => {
    const { model, history, stored } = opened();
    const place = { kind: 'subMapDescription', subMap: SUB_MAP } as const;
    const write = (language: Language, text: string) => {
      const entry = mapTexts(model).entryOf(place);
      if (entry === undefined) throw new Error('a listed sub-map has a description entry');
      commitTextEdit(model, history, setText(model, entry, language, text));
    };
    write('eng', 'Dark cave.');
    write('pol', 'Ciemna grota.');
    expect(removeLanguage(model, 'eng', 'English').texts).toBe(9);
    commitTextEdit(model, history, removeLanguage(model, 'eng', 'English').edit);
    expect(model.meta.subMaps[0]?.description).toEqual({ pol: 'Ciemna grota.' });
    write('pol', '');
    write('ger', 'Dunkle Höhle.');
    commitTextEdit(model, history, removeLanguage(model, 'ger', 'Deutsch').edit);
    expect(model.meta.subMaps[0]).not.toHaveProperty('description');
    expect(revalidated(model, stored).ok).toBe(true);
  });

  it('refuses the required language', () => {
    const { model } = opened();
    expect(() => removeLanguage(model, 'pol', 'Polski')).toThrow('required language');
  });

  it('keeps what the format requires: a title’s and a converted page’s last language', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, setText(model, entryOf(model, 'title'), 'pol', ''));
    expect(model.meta.title).toEqual({ eng: 'Fjord' });
    commitTextEdit(model, history, englishOnlyBriefing(model));
    commitTextEdit(model, history, removeLanguage(model, 'eng', 'English').edit);
    expect(model.meta.title).toEqual({ eng: 'Fjord' });
    expect(model.main.briefing.pages[1]).toMatchObject({ converted: { eng: [{ words: 'Old page' }, {}] } });
  });

  it('removes a voice block whose only recording was in the language', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, englishOnlyBriefing(model));
    commitTextEdit(model, history, removeLanguage(model, 'eng', 'English').edit);
    const page = model.main.briefing.pages[0];
    expect(page !== undefined && 'layout' in page && page.layout.map((block) => block.kind)).toEqual([
      'title',
      'picture',
      'body',
    ]);
  });

  it('counts a language only a converted page or a recording holds among the map’s languages', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, removeLanguage(model, 'eng', 'English').edit);
    commitTextEdit(model, history, englishOnlyBriefing(model));
    expect(mapTexts(model).languages()).toEqual(['pol', 'eng']);
    const removal = removeLanguage(model, 'eng', 'English');
    expect([removal.texts, removal.pages, removal.voices]).toEqual([0, 0, 1]);
  });
});

/** The fixture's briefing with the editor page's voice in English alone and the converted page in
 *  English alone. */
function englishOnlyBriefing(model: MapModel): TextEdit {
  const base = model.main.briefing;
  const pages = base.pages.map((page) => {
    if ('layout' in page) {
      return {
        ...page,
        layout: page.layout.map((block) =>
          block.kind === 'voice' ? { kind: 'voice' as const, assets: { eng: '2222222222222222' } } : block,
        ),
      };
    }
    return { ...page, converted: { eng: page.converted.eng ?? [] } };
  });
  return {
    step: { key: 'texts.steps.pageText', params: {} },
    subMap: null,
    swaps: [{ document: 'briefing', subMap: null, base, next: { ...base, pages }, parts: ['texts'] }],
    clipped: false,
  };
}

describe('the bounds of a text', () => {
  it('cuts a text to the length the format holds there and says so', () => {
    const { model } = opened();
    const long = `${'ż'.repeat(MAX_TITLE_CHARS - 1)}😀tail`;
    const title = setText(model, entryOf(model, 'title'), 'pol', long);
    expect(title.clipped).toBe(true);
    const meta = title.swaps[0]?.document === 'meta' ? title.swaps[0].next : undefined;
    // The emoji's two halves would end past the bound, so the text ends before it.
    expect(meta?.title.pol).toBe('ż'.repeat(MAX_TITLE_CHARS - 1));
    expect(setText(model, entryOf(model, 'record', 't1'), 'pol', long).clipped).toBe(false);
    const record = setText(model, entryOf(model, 'record', 't1'), 'pol', 'x'.repeat(MAX_TEXT_CHARS + 1));
    expect(record.clipped).toBe(true);
    const swap = record.swaps[0];
    const written = swap?.document === 'textRecords' ? swap.records.get('t1')?.after?.pol : undefined;
    expect(written).toHaveLength(MAX_TEXT_CHARS);
    expect(setAuthor(model, 'x'.repeat(MAX_AUTHOR_CHARS + 5)).clipped).toBe(true);
  });

  it('refuses a music piece the format does not number', () => {
    const { model } = opened();
    expect(() => setMusic(model, null, MUSIC_TYPE_LIMIT)).toThrow('no music piece');
    expect(setMusic(model, null, MUSIC_TYPE_LIMIT - 1).swaps).toHaveLength(1);
  });

  it("writes and clears a sub-map's music without touching the main map's", () => {
    const { model, history, stored } = opened();
    const piece = MUSIC_TYPE_LIMIT - 1;
    commitTextEdit(model, history, setMusic(model, SUB_MAP, piece));
    expect([model.meta.subMaps[0]?.music, model.meta.listing.music]).toEqual([piece, undefined]);
    expect(history.nextUndo?.name.key).toBe('texts.steps.subMapMusic');
    expect(revalidated(model, stored).ok).toBe(true);
    commitTextEdit(model, history, setMusic(model, SUB_MAP, null));
    expect(model.meta.subMaps[0]).not.toHaveProperty('music');
    expect(() => setMusic(model, 's99', piece)).toThrow('no sub-map');
  });
});

describe('dropping an unused text', () => {
  it('removes a record nothing names, so every unnamed record can go and the map still loads', () => {
    const { model, history, stored } = opened();
    for (const { place, uses } of mapTexts(model).entries()) {
      if (place.kind === 'record' && uses.length === 0) {
        commitTextEdit(model, history, dropText(model, place.subMap, place.text));
      }
    }
    expect(Object.keys(model.main.texts.texts)).not.toContain('t12');
    expect(revalidated(model, stored).ok).toBe(true);
  });

  it('refuses a named record', () => {
    const { model } = opened();
    expect(() => dropText(model, null, 't8')).toThrow('is named');
  });
});

/** A seeded stream of whole numbers below a bound (glibc's linear congruential constants). */
function draws(seed: number): (bound: number) => number {
  let state = seed;
  return (bound) => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return Math.floor(state / 2 ** 16) % bound;
  };
}

const SEED = 20_261_125;
const STEPS = 400;
const WALK_LANGUAGES: readonly Language[] = ['pol', 'eng', 'ger', 'chs'];
const VALUES = ['', ' ', 'Nowy tekst', '  Zima  ', 'Winter', '\u202eodwrócony', 'a\u0007b'];

/** That `kept`, which followed the walk, answers as texts read anew from the map. */
function expectReadAnew(kept: MapTexts, model: MapModel): void {
  const fresh = mapTexts(model);
  expect(kept.entries()).toEqual(fresh.entries());
  expect(kept.languages()).toEqual(fresh.languages());
  expect(LANGUAGES.map((language) => kept.missingCount(language))).toEqual(
    LANGUAGES.map((language) => fresh.missingCount(language)),
  );
}

/** Each document of the map, as a store would write it and read it back. */
function expectCanonical(model: MapModel): void {
  expect(MetaDocument.parse(JSON.parse(writeMapDocument(MetaDocument, model.meta)))).toStrictEqual(
    model.meta,
  );
  for (const scope of [model.main, ...model.subMaps.values()]) {
    const strings = TextsDocument.parse(JSON.parse(writeMapDocument(TextsDocument, scope.texts)));
    const briefing = BriefingDocument.parse(JSON.parse(writeMapDocument(BriefingDocument, scope.briefing)));
    expect(strings).toStrictEqual(scope.texts);
    expect(briefing).toStrictEqual(scope.briefing);
  }
}

function randomEdit(model: MapModel, draw: (bound: number) => number): TextEdit {
  const pick = <Item>(items: readonly Item[]): Item => {
    const item = items[draw(items.length)];
    if (item === undefined) throw new Error('nothing to pick');
    return item;
  };
  const entries = mapTexts(model).entries();
  switch (draw(8)) {
    case 0:
      return removeLanguage(
        model,
        pick(WALK_LANGUAGES.filter((language) => language !== model.meta.language)),
        'język',
      ).edit;
    case 1: {
      const unnamed = entries.flatMap(({ place, uses }) =>
        place.kind === 'record' && uses.length === 0 ? [place] : [],
      );
      if (unnamed.length > 0) {
        const place = pick(unnamed);
        return dropText(model, place.subMap, place.text);
      }
      return setAuthor(model, pick(VALUES));
    }
    case 2:
      return setAuthor(model, pick(VALUES));
    case 3:
      return setMusic(model, pick([null, SUB_MAP]), pick([null, 0, MUSIC_TYPE_LIMIT - 1]));
    default:
      return setText(model, pick(entries), pick(WALK_LANGUAGES), pick(VALUES));
  }
}

describe('a seeded walk of text edits', () => {
  it('keeps every document canonical and the texts read as anew, and undoing every step writes nothing', () => {
    const { model, stored } = opened();
    const kept = mapTexts(model);
    const history = createHistory({ maxSteps: STEPS, maxBytes: Number.POSITIVE_INFINITY });
    const draw = draws(SEED);
    for (let step = 0; step < STEPS; step++) {
      const choice = draw(10);
      if (choice === 0) history.undo();
      else if (choice === 1) history.redo();
      else commitTextEdit(model, history, randomEdit(model, draw));
      expectCanonical(model);
      expectReadAnew(kept, model);
    }
    expect(revalidated(model, stored).ok).toBe(true);
    while (history.undo() !== null);
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
  });
});
