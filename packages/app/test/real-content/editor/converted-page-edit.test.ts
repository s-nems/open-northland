import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type HypertextBlock,
  HypertextBook,
  LANGUAGES,
  type Language,
  type SubMapId,
} from '@open-northland/data';
import {
  BriefingDocument,
  briefingVoices,
  type ConvertedBlock,
  lowerBriefingPage,
  MAP_DOCUMENT_SUFFIXES,
  type MapScope,
  type PageId,
  ScriptDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { commitTextEdit, setConvertedText } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { decodeTerrainDocument } from '../../../src/content/map/loader.js';
import { convertedView } from '../../../src/editor/stages/texts/pages/converted.js';
import { pageSegments } from '../../../src/hud/dom/mission-book/page-segments.js';
import { contentDir, hasRealIr, mapIds, mapsDir } from '../helpers.js';
import { servedScript, servedTextDocuments } from '../maps/served-documents.js';

/**
 * A paragraph of a converted briefing page edited in the editor, on served maps: the mission book
 * reads the same page except for the changed word, every other page and language keeps its blocks,
 * and an undo gives back the briefing document byte for byte.
 */

/** A page edited: `page` null is the map's first converted page that holds a paragraph, and `holds`
 *  the least blocks of a kind the sample is there for. */
interface Sample {
  readonly map: string;
  readonly page: PageId | null;
  readonly holds: { readonly kind: ConvertedBlock['kind']; readonly count: number };
  /** The least languages the page plays a recording in. */
  readonly voiced?: number;
}
const SAMPLES: readonly Sample[] = [
  { map: 'czarnoksieznik_z_szeolu', page: null, holds: { kind: 'picture', count: 6 } },
  { map: 'wonder-campaign_03_03', page: 'pg70', holds: { kind: 'views', count: 1 } },
  // Recordings in four languages.
  { map: 'wonder-campaign_03_03', page: 'pg0', holds: { kind: 'voice', count: 1 }, voiced: 4 },
  // A move of the view to a group.
  { map: 'wonder-campaign_03_03', page: 'pg100', holds: { kind: 'lookAtGroup', count: 1 } },
  { map: 'walhalla', page: null, holds: { kind: 'paragraph', count: 1 } },
  { map: 'specjalna_forteca_ragnarok', page: null, holds: { kind: 'paragraph', count: 1 } },
];
const WORD = /\p{L}+/u;
const TYPED = 'Poprawka';
/** Decoding a map's terrain for its model; a hang guard sized for a contended machine. */
const SAMPLE_TIMEOUT_MS = 120_000;

function served(
  id: string,
  subMap?: MapScope & { readonly subMap: SubMapId },
): { readonly model: MapModel; readonly briefing: string } {
  const { files, meta, texts, briefing } = servedTextDocuments(id);
  const terrain = decodeTerrainDocument(
    JSON.parse(readFileSync(resolve(mapsDir(), `${id}${MAP_DOCUMENT_SUFFIXES.terrain}`), 'utf8')),
  );
  const main = { terrain, script: servedScript(id).document, texts, briefing };
  const subMaps = new Map<SubMapId, MapScope>(subMap === undefined ? [] : [[subMap.subMap, subMap]]);
  return { model: openMapModel({ meta, main, subMaps }), briefing: files.briefing };
}

const written = (model: MapModel): string => writeMapDocument(BriefingDocument, model.main.briefing);

/** The sources the mission book reads the map's main pages with. */
const sourcesOf = (model: MapModel) => ({
  texts: model.main.texts,
  assets: model.meta.assets,
  voices: briefingVoices(model.main.briefing),
  groups: model.main.script.groups,
});

/** Every page of the map as the mission book reads it for a reader of each language. */
function books(model: MapModel): ReadonlyMap<string, readonly HypertextBlock[] | null> {
  const sources = sourcesOf(model);
  const read = new Map<string, readonly HypertextBlock[] | null>();
  for (const page of model.main.briefing.pages) {
    for (const language of LANGUAGES) {
      read.set(`${page.id}/${language}`, lowerBriefingPage(page, sources, language)?.blocks ?? null);
    }
  }
  return read;
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('an edited paragraph of a converted page', () => {
  it('finds no paragraph without words on a served page or in a history book, which the book would now pass over', () => {
    const words = (blocks: readonly (HypertextBlock | ConvertedBlock)[]) =>
      blocks.flatMap((block) =>
        block.kind === 'text' ? [block.text] : block.kind === 'paragraph' ? [block.words] : [],
      );
    const wordless = (blocks: readonly (HypertextBlock | ConvertedBlock)[]) =>
      words(blocks).filter((text) => text.trim() === '').length;
    let paragraphs = 0;
    for (const id of mapIds()) {
      for (const page of servedTextDocuments(id).briefing.pages) {
        if (!('converted' in page)) continue;
        for (const blocks of Object.values(page.converted)) {
          if (blocks === undefined) continue;
          paragraphs += blocks.length;
          expect(wordless(blocks), `${id} ${page.id}`).toBe(0);
        }
      }
    }
    const history = resolve(contentDir(), 'gui', 'history');
    for (const file of readdirSync(history)) {
      const book = HypertextBook.parse(JSON.parse(readFileSync(resolve(history, file), 'utf8')));
      for (const [page, blocks] of Object.entries(book.pages))
        expect(wordless(blocks), `${file} ${page}`).toBe(0);
    }
    expect(paragraphs).toBeGreaterThan(0);
  });

  it('sets no translation beside the wrong paragraph where one language opens with a title the other lacks', () => {
    const page = servedTextDocuments('asgard-campaign_01_10').briefing.pages.find(
      (each) => each.id === 'pg0',
    );
    if (page === undefined || !('converted' in page)) throw new Error('no converted page pg0');
    const rows = convertedView(page, 'pol', 'eng').rows.flatMap((row) =>
      row.kind === 'paragraph' ? [row.cells] : row.kind === 'alone' ? [[row.cell] as const] : [],
    );
    const [first, ...rest] = rows;
    expect(first).toMatchObject([{ language: 'eng', style: 'title', number: 1 }]);
    expect(rest.length).toBeGreaterThan(0);
    for (const cells of rest) {
      expect(cells.map((cell) => [cell.language, cell.style, cell.number])).toEqual([
        ['pol', 'body', cells[0].number],
        ['eng', 'body', cells[0].number],
      ]);
    }
  });

  it('pairs none of a page whose languages hold other counts of paragraphs between the blocks they share', () => {
    const paired = (map: string, id: PageId, required: Language, beside: Language): number => {
      const page = servedTextDocuments(map).briefing.pages.find((each) => each.id === id);
      if (page === undefined || !('converted' in page)) throw new Error(`${map} has no converted ${id}`);
      const rows = convertedView(page, required, beside).rows;
      expect(rows.some((row) => row.kind === 'paragraph')).toBe(true);
      return rows.filter((row) => row.kind === 'paragraph' && row.cells.length === 2).length;
    };
    // Polish holds three views of the map and a paragraph Russian lacks.
    expect(paired('cn_0', 'pg513', 'pol', 'rus')).toBe(0);
    expect(paired('asgard-campaign_01_07', 'pg5', 'pol', 'ger')).toBe(0);
  });

  it('shows the same pairs for every page read from its end, so none hangs on how a tie between common runs breaks', () => {
    let views = 0;
    for (const id of mapIds()) {
      for (const page of servedTextDocuments(id).briefing.pages) {
        if (!('converted' in page)) continue;
        const mirrored = {
          ...page,
          converted: Object.fromEntries(
            Object.entries(page.converted).map(([language, blocks]) => [
              language,
              [...(blocks ?? [])].reverse(),
            ]),
          ),
        };
        const languages = Object.keys(page.converted) as Language[];
        for (const [at, required] of languages.entries()) {
          for (const beside of languages.slice(at + 1)) {
            const count = page.converted[required]?.length ?? 0;
            const besideCount = page.converted[beside]?.length ?? 0;
            const pairs = (of: typeof page, flip: boolean): string[] =>
              convertedView(of, required, beside)
                .rows.flatMap((row) =>
                  row.kind === 'paragraph' && row.cells.length === 2 ? [row.cells] : [],
                )
                .map(([left, right]) =>
                  flip
                    ? `${count - 1 - left.block}/${besideCount - 1 - (right?.block ?? 0)}`
                    : `${left.block}/${right?.block}`,
                )
                .sort();
            expect(pairs(mirrored, true), `${id} ${page.id} ${required} ${beside}`).toEqual(
              pairs(page, false),
            );
            views++;
          }
        }
      }
    }
    expect(views).toBeGreaterThan(0);
  });

  it('writes a paragraph of a sub-map`s page into that sub-map`s briefing, and undo gives its file back byte for byte', () => {
    const map = 'saga-campaign_04_05';
    const subMap = 's1';
    const read = (suffix: string) =>
      readFileSync(resolve(mapsDir(), `${map}.sub-${subMap}${suffix}`), 'utf8');
    const stored = read('.briefing.json');
    const { model } = served(map, {
      subMap,
      terrain: decodeTerrainDocument(JSON.parse(read('.terrain.json'))),
      script: ScriptDocument.parse(JSON.parse(read('.script.json'))),
      texts: TextsDocument.parse(JSON.parse(read('.texts.json'))),
      briefing: BriefingDocument.parse(JSON.parse(stored)),
    });
    const sub = () => model.subMaps.get(subMap)?.briefing ?? model.main.briefing;
    const main = model.main.briefing;
    const [page] = sub().pages;
    if (page === undefined || !('converted' in page)) throw new Error('the sub-map has a converted page');
    const blocks = page.converted.pol ?? [];
    const at = blocks.findIndex((block) => block.kind === 'paragraph' && WORD.test(block.words));
    const paragraph = blocks[at];
    if (paragraph?.kind !== 'paragraph') throw new Error('the page holds a paragraph');
    const history = createHistory();
    const edit = setConvertedText(model, subMap, page.id, 'pol', at, paragraph.words.replace(WORD, TYPED));
    if (edit === null || typeof edit === 'string') throw new Error('the page takes no text');
    commitTextEdit(model, history, edit);
    expect(model.main.briefing).toBe(main);
    expect(writeMapDocument(BriefingDocument, sub())).not.toBe(stored);
    expect(sub().pages[0]).toMatchObject({
      converted: { pol: { [at]: { words: expect.stringContaining(TYPED) } } },
    });
    history.undo();
    expect(writeMapDocument(BriefingDocument, sub())).toBe(stored);
  });

  it.each(SAMPLES)(
    'changes one word of $map and keeps the rest of the page, $holds.kind blocks included',
    ({ map, page: wanted, holds, voiced = 0 }) => {
      const { model, briefing: stored } = served(map);
      expect(written(model)).toBe(stored);
      const page = model.main.briefing.pages.find(
        (each) =>
          'converted' in each &&
          (wanted === null
            ? Object.values(each.converted).some((blocks) =>
                (blocks ?? []).some((block) => block.kind === 'paragraph'),
              )
            : each.id === wanted),
      );
      if (page === undefined || !('converted' in page)) throw new Error(`${map} has no such converted page`);
      const voicedLanguages = Object.values(page.converted).filter((blocks) =>
        (blocks ?? []).some((block) => block.kind === 'voice' && block.asset !== undefined),
      );
      expect(voicedLanguages.length).toBeGreaterThanOrEqual(voiced);
      /** The page's blocks in `language` as `blocks`, as the mission book reads them. */
      const lowered = (language: Language, blocks: readonly ConvertedBlock[]) =>
        lowerBriefingPage(
          { ...page, converted: { [language]: [...blocks] } },
          { ...sourcesOf(model), voices: briefingVoices({ pages: [page] }) },
          language,
        )?.blocks ?? [];
      const history = createHistory();
      let edited = 0;
      for (const language of Object.keys(page.converted) as Language[]) {
        const blocks = page.converted[language] ?? [];
        const at = blocks.findIndex((block) => block.kind === 'paragraph' && WORD.test(block.words));
        const paragraph = blocks[at];
        if (paragraph?.kind !== 'paragraph') continue;
        expect(blocks.filter((block) => block.kind === holds.kind).length).toBeGreaterThanOrEqual(
          holds.count,
        );
        const before = books(model);
        const words = paragraph.words.replace(WORD, TYPED);
        const edit = setConvertedText(model, null, page.id, language, at, words);
        if (edit === null || typeof edit === 'string')
          throw new Error(`${map} ${page.id} ${language} takes no text`);
        commitTextEdit(model, history, edit);

        const after = books(model);
        const same = (key: string) => JSON.stringify(after.get(key)) === JSON.stringify(before.get(key));
        const changed = [...after.keys()].filter((key) => !same(key));
        // Only readers the edited language is shown to read another page.
        for (const key of changed) expect(before.get(key), key).toEqual(lowered(language, blocks));
        expect(changed, language).toContain(`${page.id}/${language}`);
        const read = after.get(`${page.id}/${language}`) ?? [];
        const wanted = blocks.map((block, index) => (index === at ? { ...paragraph, words } : block));
        expect(read).toEqual(lowered(language, wanted));
        // The whole page is the page it was but for that one text: every other language's blocks are
        // the objects they were.
        const now = model.main.briefing.pages.find((each) => each.id === page.id);
        if (now === undefined || !('converted' in now)) throw new Error('the page stays converted');
        expect(now).toEqual({ ...page, converted: { ...page.converted, [language]: wanted } });
        for (const other of Object.keys(page.converted) as Language[]) {
          if (other !== language) expect(now.converted[other]).toBe(page.converted[other]);
        }
        // The book sets the same segments and acts on the same callbacks, but for the word.
        const set = pageSegments(read);
        const was = pageSegments(lowered(language, blocks));
        expect(set).toEqual(pageSegments(lowered(language, wanted)));
        expect(set.callbacks).toEqual(was.callbacks);
        expect(set.segments.map((segment) => segment.kind)).toEqual(
          was.segments.map((segment) => segment.kind),
        );
        expect(written(model)).not.toBe(stored);

        history.undo();
        expect(written(model)).toBe(stored);
        edited++;
      }
      expect(edited).toBeGreaterThan(0);
    },
    SAMPLE_TIMEOUT_MS,
  );
});
