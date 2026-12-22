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
});
