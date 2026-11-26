import type { Page } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { assetUses, setMapPicture } from '../../src/assets/index.js';
import { commitDocumentEdit, createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import { textsFixture } from '../fixtures/texts.js';

/** The texts fixture's files: a picture on page `pg1`, its Polish and English recordings, the English
 *  one also clip 1 of the converted page `pg2`. */
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const VOICE_EN = '2222222222222222';

function opened() {
  return { model: openMapModel(textsFixture().map), history: createHistory() };
}

describe('the uses of a file', () => {
  it('lists the menu picture and each page once per picture and per recorded language', () => {
    const { model, history } = opened();
    commitDocumentEdit(model, history, setMapPicture(model, PICTURE, 'obraz'));
    const uses = assetUses(model);
    const page = (id: string, label: string, language: string | null, at = 1, of = 1) => ({
      kind: 'page',
      subMap: null,
      page: id,
      label,
      language,
      at,
      of,
    });
    expect(uses.get(PICTURE)).toEqual([{ kind: 'mapPicture' }, page('pg1', 'Wstęp', null)]);
    expect(uses.get(VOICE_PL)).toEqual([page('pg1', 'Wstęp', 'pol')]);
    expect(uses.get(VOICE_EN)).toEqual([page('pg1', 'Wstęp', 'eng'), page('pg2', 'Stara strona', 'eng')]);
  });

  it('numbers a page`s pictures and its recordings of one language in the page`s order, each once', () => {
    const { model } = opened();
    const picture = (id: string) => ({ kind: 'picture', file: `${id}.png`, width: 64, height: 64 }) as const;
    const briefing = model.main.briefing;
    const pages = briefing.pages.map(
      (each): Page =>
        each.id !== 'pg2'
          ? each
          : {
              id: each.id,
              label: each.label,
              converted: {
                pol: [picture(VOICE_PL), picture(PICTURE), picture(VOICE_PL)],
                eng: [
                  picture(PICTURE),
                  { kind: 'callback', args: [2000, 2, 0] },
                  picture(VOICE_EN),
                  { kind: 'callback', args: [2000, 1, 0] },
                ],
              },
              voices: { eng: { '1': VOICE_EN, '2': VOICE_PL, '9': PICTURE } },
            },
    );
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts', 'assets']);
    const uses = assetUses(model);
    const placed = (id: string, language: string | null) =>
      (uses.get(id) ?? []).flatMap((use) =>
        use.kind === 'page' && use.page === 'pg2' && use.language === language ? [[use.at, use.of]] : [],
      );
    expect([VOICE_PL, PICTURE, VOICE_EN].map((id) => placed(id, null))).toEqual([
      [[1, 3]],
      [[2, 3]],
      [[3, 3]],
    ]);
    // The page plays clip 2 before clip 1; clip 9, which no callback speaks, comes last.
    expect([VOICE_PL, VOICE_EN, PICTURE].map((id) => placed(id, 'eng'))).toEqual([
      [[1, 3]],
      [[2, 3]],
      [[3, 3]],
    ]);
  });
});
