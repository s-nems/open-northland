import {
  ASSET_MAX_BYTES,
  type Asset,
  BriefingDocument,
  convertedPictureFile,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  type MetaDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  addAsset,
  assetUses,
  removeAsset,
  removeUnusedAssets,
  replaceAsset,
  setMapPicture,
} from '../../src/assets/index.js';
import { commitDocumentEdit, createHistory, type DocumentEdit } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { revalidated, textsFixture } from '../fixtures/texts.js';

/** The texts fixture's files: a picture on page `pg1`, its Polish and English recordings, the English
 *  one also clip 1 of the converted page `pg2`. */
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const VOICE_EN = '2222222222222222';
const SIDE = 64;

function opened() {
  const { map, stored } = textsFixture();
  return { model: openMapModel(map), stored, history: createHistory() };
}

function accepted(result: ReturnType<typeof addAsset>): DocumentEdit {
  if ('refused' in result) throw new Error(`refused: ${JSON.stringify(result.refused)}`);
  return result.edit;
}

/** The asset entry of `bytes`, kept in the model's files. */
function stored(model: MapModel, bytes: Uint8Array, type: Asset['type']): Asset {
  const id = model.assetFiles.put({ type, bytes });
  return type === 'image/png'
    ? { id, type, bytes: bytes.length, width: SIDE, height: SIDE }
    : { id, type, bytes: bytes.length };
}

const ids = (meta: MetaDocument) => meta.assets.map((asset) => asset.id);

describe('adding a file', () => {
  it('lists equal bytes once, under the id their hash gives', () => {
    const { model, history } = opened();
    const first = stored(model, new Uint8Array([1, 2, 3]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(addAsset(model, first, 'list')));
    const again = stored(model, new Uint8Array([1, 2, 3]), 'audio/ogg');
    expect(again.id).toBe(first.id);
    const repeat = accepted(addAsset(model, again, 'list'));
    commitDocumentEdit(model, history, repeat);
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN, first.id]);
    expect(history.nextUndo?.name.key).toBe('texts.steps.newFile');
    // A listed picture put in the slot again becomes the menu picture and is still listed once.
    commitDocumentEdit(
      model,
      history,
      accepted(addAsset(model, stored(model, new Uint8Array([7]), 'image/png'), 'list')),
    );
    const known = stored(model, new Uint8Array([7]), 'image/png');
    commitDocumentEdit(model, history, accepted(addAsset(model, known, 'mapPicture')));
    expect(model.meta.picture).toBe(known.id);
    expect(ids(model.meta).filter((id) => id === known.id)).toHaveLength(1);
    history.undo();
    history.undo();
    history.undo();
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN]);
  });

  it('makes a file the menu picture in the same step, and its undo takes both back', () => {
    const { model, history, stored: files } = opened();
    const picture = stored(model, new Uint8Array([9]), 'image/png');
    commitDocumentEdit(model, history, accepted(addAsset(model, picture, 'mapPicture')));
    expect(model.meta.picture).toBe(picture.id);
    expect(history.nextUndo?.name.key).toBe('texts.steps.mapPicture');
    expect(revalidated(model, files).ok).toBe(true);
    history.undo();
    expect(model.meta.picture).toBeUndefined();
    expect(ids(model.meta)).not.toContain(picture.id);
    const recording = stored(model, new Uint8Array([8]), 'audio/ogg');
    expect(addAsset(model, recording, 'mapPicture')).toEqual({
      refused: { kind: 'otherType', expected: 'image/png' },
    });
  });

  it('refuses a file over its type’s cap, the file past the count cap and bytes past the map’s cap', () => {
    const { model } = opened();
    const recording = ASSET_MAX_BYTES['audio/ogg'] + 1;
    expect(addAsset(model, { id: 'aaaaaaaaaaaaaaaa', type: 'audio/ogg', bytes: recording }, 'list')).toEqual({
      refused: {
        kind: 'fileTooLarge',
        type: 'audio/ogg',
        bytes: recording,
        max: ASSET_MAX_BYTES['audio/ogg'],
      },
    });

    const filler = (count: number, bytes: number): Asset[] =>
      Array.from({ length: count }, (_, at) => ({
        id: at.toString(16).padStart(16, '0'),
        type: 'audio/ogg',
        bytes,
      }));
    const full = openMapModel({
      ...textsFixture().map,
      meta: { ...model.meta, assets: filler(MAX_MAP_ASSETS, 1) },
    });
    const next: Asset = { id: 'ffffffffffffffff', type: 'audio/ogg', bytes: 1 };
    expect(addAsset(full, next, 'list')).toEqual({ refused: { kind: 'full', max: MAX_MAP_ASSETS } });
    // A file the map lists already adds nothing, so the cap does not refuse it.
    expect('edit' in addAsset(full, filler(1, 1)[0] as Asset, 'list')).toBe(true);

    const used = MAX_MAP_ASSET_BYTES - 10;
    const heavy = openMapModel({ ...textsFixture().map, meta: { ...model.meta, assets: filler(1, used) } });
    expect(addAsset(heavy, { ...next, bytes: 11 }, 'list')).toEqual({
      refused: { kind: 'budget', used, bytes: 11, max: MAX_MAP_ASSET_BYTES },
    });
    expect('edit' in addAsset(heavy, { ...next, bytes: 10 }, 'list')).toBe(true);
  });
});

describe('the uses of a file', () => {
  it('lists the menu picture and each page once per picture and per recorded language', () => {
    const { model, history } = opened();
    commitDocumentEdit(model, history, setMapPicture(model, PICTURE));
    const uses = assetUses(model);
    const page = (id: string, label: string, language: string | null) => ({
      kind: 'page',
      subMap: null,
      page: id,
      label,
      language,
    });
    expect(uses.get(PICTURE)).toEqual([{ kind: 'mapPicture' }, page('pg1', 'Wstęp', null)]);
    expect(uses.get(VOICE_PL)).toEqual([page('pg1', 'Wstęp', 'pol')]);
    expect(uses.get(VOICE_EN)).toEqual([page('pg1', 'Wstęp', 'eng'), page('pg2', 'Stara strona', 'eng')]);
  });
});

describe('removing a file', () => {
  it('leaves every place that used it empty and the map loads', () => {
    const { model, history, stored: files } = opened();
    commitDocumentEdit(model, history, removeAsset(model, VOICE_EN));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL]);
    const [editorPage, convertedPage] = model.main.briefing.pages;
    expect(editorPage && 'layout' in editorPage ? editorPage.layout.at(-1) : null).toEqual({
      kind: 'voice',
      assets: { pol: VOICE_PL },
    });
    // The converted page's only clip went, so it keeps no voices at all.
    expect(convertedPage !== undefined && 'voices' in convertedPage).toBe(false);
    expect(revalidated(model, files).ok).toBe(true);
    expect(history.nextUndo?.name.key).toBe('texts.steps.removeFile');

    commitDocumentEdit(model, history, removeAsset(model, PICTURE));
    expect(model.main.briefing.pages[0]).toMatchObject({ layout: [{ kind: 'title' }, { kind: 'body' }, {}] });
    history.undo();
    history.undo();
    expect(assetUses(model).get(VOICE_EN)).toHaveLength(2);
  });

  it('removes only the files nothing uses', () => {
    const { model, history } = opened();
    const idle = stored(model, new Uint8Array([7]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(addAsset(model, idle, 'list')));
    commitDocumentEdit(model, history, removeUnusedAssets(model));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN]);
    expect(history.nextUndo?.name.key).toBe('texts.steps.removeUnused');
  });
});

describe('replacing a file', () => {
  it('moves every use to the new file in the old one’s place in the list', () => {
    const { model, history, stored: files } = opened();
    const voice = stored(model, new Uint8Array([5, 5]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_EN, voice)));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, voice.id]);
    expect(assetUses(model).get(voice.id)).toHaveLength(2);
    expect(assetUses(model).has(VOICE_EN)).toBe(false);
    expect(revalidated(model, files).ok).toBe(true);
    expect(history.nextUndo?.name.key).toBe('texts.steps.replaceFile');
  });

  it('gives a converted page’s picture block the new file and its size', () => {
    const { model, history } = opened();
    const pages = model.main.briefing.pages.map((page) =>
      'converted' in page
        ? {
            ...page,
            converted: {
              pol: [{ kind: 'picture' as const, file: convertedPictureFile(PICTURE), width: 1, height: 1 }],
            },
          }
        : page,
    );
    const briefing = BriefingDocument.parse({ ...model.main.briefing, pages });
    model.setDocument(null, 'briefing', briefing, []);
    const picture = stored(model, new Uint8Array([3]), 'image/png');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, PICTURE, picture)));
    const converted = model.main.briefing.pages[1];
    expect(converted !== undefined && 'converted' in converted ? converted.converted.pol : null).toEqual([
      { kind: 'picture', file: convertedPictureFile(picture.id), width: SIDE, height: SIDE },
    ]);
  });

  it('refuses a file of the other type, and merges into a file the map lists already', () => {
    const { model, history } = opened();
    const picture = stored(model, new Uint8Array([4]), 'image/png');
    expect(replaceAsset(model, VOICE_PL, picture)).toEqual({
      refused: { kind: 'otherType', expected: 'audio/ogg' },
    });
    const listed = model.meta.assets.find((asset) => asset.id === VOICE_EN);
    if (listed === undefined) throw new Error('the fixture lists the English recording');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_PL, listed)));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_EN]);
    expect(assetUses(model).get(VOICE_EN)).toHaveLength(3);
  });
});
