import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type HypertextBlock, LANGUAGES, type Language } from '@open-northland/data';
import { BriefingDocument, type PageId, writeMapDocument } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { commitTextEdit, setConvertedText } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { decodeTerrainDocument } from '../../../src/content/map/loader.js';
import { pageText } from '../../../src/game/map/mission-brief.js';
import { hasRealIr, mapsDir } from '../helpers.js';
import { servedScript, servedTextDocuments } from './served-documents.js';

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
  readonly holds: { readonly kind: HypertextBlock['kind']; readonly count: number };
}
const SAMPLES: readonly Sample[] = [
  { map: 'czarnoksieznik_z_szeolu', page: null, holds: { kind: 'picture', count: 6 } },
  { map: 'wonder-campaign_03_03', page: 'pg70', holds: { kind: 'icons', count: 1 } },
  { map: 'walhalla', page: null, holds: { kind: 'text', count: 1 } },
  { map: 'specjalna_forteca_ragnarok', page: null, holds: { kind: 'text', count: 1 } },
];
const WORD = /\p{L}+/u;
const TYPED = 'Poprawka';
/** Decoding a map's terrain for its model; a hang guard sized for a contended machine. */
const SAMPLE_TIMEOUT_MS = 120_000;

function served(id: string): { readonly model: MapModel; readonly briefing: string } {
  const { texts, meta, strings, briefing } = servedTextDocuments(id);
  const terrain = decodeTerrainDocument(JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8')));
  const main = { terrain, script: servedScript(id).document, strings, briefing };
  return { model: openMapModel({ meta, main, subMaps: new Map() }), briefing: texts.briefing };
}

const written = (model: MapModel): string => writeMapDocument(BriefingDocument, model.main.briefing);

/** Every page of the map as the mission book reads it for a reader of each language. */
function books(model: MapModel): ReadonlyMap<string, readonly HypertextBlock[] | null> {
  const sources = { strings: model.main.strings, assets: model.meta.assets, clips: new Map() };
  const read = new Map<string, readonly HypertextBlock[] | null>();
  for (const page of model.main.briefing.pages) {
    for (const language of LANGUAGES) {
      read.set(`${page.id}/${language}`, pageText(page, sources, language)?.blocks ?? null);
    }
  }
  return read;
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('an edited paragraph of a converted page', () => {
  it.each(SAMPLES)(
    'changes one word of $map and keeps the rest of the page, $holds.kind blocks included',
    ({ map, page: wanted, holds }) => {
      const { model, briefing: stored } = served(map);
      expect(written(model)).toBe(stored);
      const page = model.main.briefing.pages.find(
        (each) =>
          'converted' in each &&
          (wanted === null
            ? Object.values(each.converted).some((blocks) => blocks.some((block) => block.kind === 'text'))
            : each.id === wanted),
      );
      if (page === undefined || !('converted' in page)) throw new Error(`${map} has no such converted page`);
      const kinds = (blocks: readonly HypertextBlock[]) => blocks.map((block) => block.kind);
      const history = createHistory();
      let edited = 0;
      for (const language of Object.keys(page.converted) as Language[]) {
        const blocks = page.converted[language] ?? [];
        const at = blocks.findIndex((block) => block.kind === 'text' && WORD.test(block.text));
        const paragraph = blocks[at];
        if (paragraph?.kind !== 'text') continue;
        expect(blocks.filter((block) => block.kind === holds.kind).length).toBeGreaterThanOrEqual(
          holds.count,
        );
        const before = books(model);
        const text = paragraph.text.replace(WORD, TYPED);
        const edit = setConvertedText(model, null, page.id, language, at, text);
        if (edit === null || typeof edit === 'string')
          throw new Error(`${map} ${page.id} ${language} takes no text`);
        commitTextEdit(model, history, edit);

        const after = books(model);
        const changed = [...after.keys()].filter((key) => after.get(key) !== before.get(key));
        // Only readers the edited language is shown to read another page.
        for (const key of changed) expect(before.get(key), key).toBe(blocks);
        expect(changed, language).toContain(`${page.id}/${language}`);
        const read = after.get(`${page.id}/${language}`) ?? [];
        expect(kinds(read)).toEqual(kinds(blocks));
        expect(read).toEqual(blocks.map((block, index) => (index === at ? { ...paragraph, text } : block)));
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
