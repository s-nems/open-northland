import type { Language } from '@open-northland/data';
import {
  BriefingDocument,
  MetaDocument,
  StringsDocument,
  type SubMapId,
  validateMap,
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
  mapTexts,
  removeLanguage,
  setAuthor,
  setMusic,
  setText,
  type TextEdit,
} from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { TEXTS_CONTENT, textsFixture } from '../fixtures/texts.js';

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

/** The model's documents written out and read back as the validator reads a store's files. */
function revalidated(model: MapModel, stored: ReturnType<typeof textsFixture>['stored']) {
  const scope = (subMap: SubMapId | null) => (subMap === null ? model.main : model.subMaps.get(subMap));
  const sub = scope(SUB_MAP);
  if (sub === undefined) throw new Error('the fixture has a sub-map');
  return validateMap(
    {
      copy: 'whole',
      assets: null,
      documents: {
        ...stored.documents,
        meta: writeMapDocument(MetaDocument, model.meta),
        strings: writeMapDocument(StringsDocument, model.main.strings),
        briefing: writeMapDocument(BriefingDocument, model.main.briefing),
      },
      subMaps: new Map([
        [
          SUB_MAP,
          {
            ...stored.subMaps.get(SUB_MAP),
            strings: writeMapDocument(StringsDocument, sub.strings),
            briefing: writeMapDocument(BriefingDocument, sub.briefing),
          },
        ],
      ]),
    },
    TEXTS_CONTENT,
  );
}

const nextOf = (edit: TextEdit, document: string) =>
  edit.swaps.find((swap) => swap.document === document)?.next;

describe('writing a text', () => {
  it('writes a translation, trimmed, as „tłumaczenie tekstu”, and an emptied one leaves the record', () => {
    const { model, history } = opened();
    const added = setText(model, entryOf(model, 'record', 't4'), 'eng', '  Franks ');
    expect(added.step).toEqual({ key: 'texts.steps.translation', params: {} });
    commitTextEdit(model, history, added);
    expect(model.main.strings.texts.t4).toEqual({ pol: 'Frankowie', eng: 'Franks' });
    commitTextEdit(model, history, setText(model, entryOf(model, 'record', 't4'), 'eng', ''));
    expect(model.main.strings.texts.t4).toEqual({ pol: 'Frankowie' });
  });

  it('names the step of the required language after the text', () => {
    const { model } = opened();
    const step = (kind: string, text?: string) =>
      setText(model, entryOf(model, kind, text), 'pol', 'Nowy').step.key;
    expect(['title', 'description', 'modeName'].map((kind) => step(kind))).toEqual([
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

  it('keeps the last language of the title, and an emptied description or mode detail leaves', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, setText(model, entryOf(model, 'title'), 'eng', ''));
    const unchanged = setText(model, entryOf(model, 'title'), 'pol', ' ');
    expect(nextOf(unchanged, 'meta')).toBe(model.meta);
    commitTextEdit(model, history, setText(model, entryOf(model, 'description'), 'pol', ''));
    commitTextEdit(model, history, setText(model, entryOf(model, 'modeDetail'), 'pol', ''));
    expect(model.meta.title).toEqual({ pol: 'Fiord' });
    expect('description' in model.meta).toBe(false);
    expect(model.meta.listing.mode).toEqual({ of: 'dolina', name: { pol: 'Szybka gra', eng: 'Quick game' } });
  });
});

describe('removing a language', () => {
  it('takes its words from every text and its recordings from every page, and counts them', () => {
    const { model, history, stored } = opened();
    const removal = removeLanguage(model, 'eng', 'English');
    // Title, mode name, t1, t2, t5, t9, t10, t12, the converted page; the voice and the clip.
    expect([removal.texts, removal.voices]).toEqual([9, 2]);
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
      converted: { pol: [{ kind: 'text', style: 'body', text: 'Stara strona' }] },
    });
    expect(revalidated(model, stored).ok).toBe(true);
  });

  it('keeps what the format requires: a title’s and a converted page’s last language', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, removeLanguage(model, 'pol', 'Polski').edit);
    const removal = removeLanguage(model, 'eng', 'English');
    commitTextEdit(model, history, removal.edit);
    expect(model.meta.title).toEqual({ eng: 'Fjord' });
    expect(model.main.briefing.pages[1]).toMatchObject({ converted: { eng: [{ text: 'Old page' }] } });
  });

  it('removes a voice block whose only recording was in the language', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, removeLanguage(model, 'pol', 'Polski').edit);
    commitTextEdit(model, history, removeLanguage(model, 'eng', 'English').edit);
    const page = model.main.briefing.pages[0];
    expect(page !== undefined && 'layout' in page && page.layout.map((block) => block.kind)).toEqual([
      'title',
      'picture',
      'body',
    ]);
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
    expect(Object.keys(model.main.strings.texts)).not.toContain('t12');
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

/** Each document of the map, as a store would write it and read it back. */
function expectCanonical(model: MapModel): void {
  expect(MetaDocument.parse(JSON.parse(writeMapDocument(MetaDocument, model.meta)))).toStrictEqual(
    model.meta,
  );
  for (const scope of [model.main, ...model.subMaps.values()]) {
    const strings = StringsDocument.parse(JSON.parse(writeMapDocument(StringsDocument, scope.strings)));
    const briefing = BriefingDocument.parse(JSON.parse(writeMapDocument(BriefingDocument, scope.briefing)));
    expect(strings).toStrictEqual(scope.strings);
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
      return removeLanguage(model, pick(WALK_LANGUAGES), 'język').edit;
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
      return setMusic(model, pick([null, 0, 38]));
    default:
      return setText(model, pick(entries), pick(WALK_LANGUAGES), pick(VALUES));
  }
}

describe('a seeded walk of text edits', () => {
  it('keeps every document canonical, and undoing every step writes nothing', () => {
    const { model, stored } = opened();
    const history = createHistory({ maxSteps: STEPS, maxBytes: Number.POSITIVE_INFINITY });
    const draw = draws(SEED);
    for (let step = 0; step < STEPS; step++) {
      const choice = draw(10);
      if (choice === 0) history.undo();
      else if (choice === 1) history.redo();
      else commitTextEdit(model, history, randomEdit(model, draw));
      expectCanonical(model);
    }
    expect(revalidated(model, stored).ok).toBe(true);
    while (history.undo() !== null);
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
  });
});
