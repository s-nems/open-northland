import {
  ASSET_MAX_BYTES,
  type Asset,
  BriefingDocument,
  MAX_FILM_BYTES,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_FILM_BYTES,
  type MetaDocument,
  type Page,
  ScriptDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addAsset,
  assetAt,
  assetUses,
  defaultAssetLabel,
  removeAsset,
  removeUnusedAssets,
  renameAsset,
  replaceAsset,
  setFilmSubtitles,
} from '../../src/assets/index.js';
import { commitDocumentEdit, createHistory, type DocumentEdit } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { revalidated, textsFixture } from '../fixtures/texts.js';

/** The texts fixture's files: a picture on page `pg1`, its Polish and English recordings, the English
 *  one also clip 1 of the converted page `pg2`. */
const PICTURE = '0123456789abcdef';
const VOICE_PL = '1111111111111111';
const VOICE_EN = '2222222222222222';
const SIDE = 64;
const LIST = { kind: 'list' } as const;
const MAP_PICTURE = { kind: 'mapPicture' } as const;

function opened() {
  const { map, stored } = textsFixture();
  return { model: openMapModel(map), stored, history: createHistory() };
}

function accepted(
  result: ReturnType<typeof addAsset | typeof removeAsset | typeof setFilmSubtitles>,
): DocumentEdit {
  if ('refused' in result) throw new Error(`refused: ${JSON.stringify(result.refused)}`);
  return result.edit;
}

/** The asset entry of `bytes`, kept in the model's files. */
function stored(model: MapModel, bytes: Uint8Array, type: 'audio/ogg' | 'image/png' | 'image/webp'): Asset {
  const id = model.assetFiles.put({ type, bytes });
  return type === 'audio/ogg'
    ? { id, type, bytes: bytes.length }
    : { id, type, bytes: bytes.length, width: SIDE, height: SIDE };
}

const ids = (meta: MetaDocument) => meta.assets.map((asset) => asset.id);
/** The blocks of an editor page; none for a converted or missing one. */
const blocks = (page: Page | undefined) => (page !== undefined && 'layout' in page ? page.layout : []);

describe('adding a file', () => {
  it('lists equal bytes once, under the id their hash gives', () => {
    const { model, history } = opened();
    const first = stored(model, new Uint8Array([1, 2, 3]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(addAsset(model, first, LIST, 'plik')));
    const again = stored(model, new Uint8Array([1, 2, 3]), 'audio/ogg');
    expect(again.id).toBe(first.id);
    const repeat = accepted(addAsset(model, again, LIST, 'plik'));
    commitDocumentEdit(model, history, repeat);
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN, first.id]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newFile', params: { name: 'plik' } });
    // A listed picture put in the slot again becomes the menu picture and is still listed once.
    commitDocumentEdit(
      model,
      history,
      accepted(addAsset(model, stored(model, new Uint8Array([7]), 'image/png'), LIST, 'plik')),
    );
    const known = stored(model, new Uint8Array([7]), 'image/png');
    commitDocumentEdit(model, history, accepted(addAsset(model, known, MAP_PICTURE, 'plik')));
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
    commitDocumentEdit(model, history, accepted(addAsset(model, picture, MAP_PICTURE, 'plik')));
    expect(model.meta.picture).toBe(picture.id);
    expect(history.nextUndo?.name.key).toBe('texts.steps.mapPicture');
    expect(revalidated(model, files).ok).toBe(true);
    history.undo();
    expect(model.meta.picture).toBeUndefined();
    expect(ids(model.meta)).not.toContain(picture.id);
    const recording = stored(model, new Uint8Array([8]), 'audio/ogg');
    expect(addAsset(model, recording, MAP_PICTURE, 'plik')).toEqual({
      refused: { kind: 'otherType', expected: 'picture' },
    });
  });

  it('puts a file on a page in the same step, named for the page, and refuses the other type', () => {
    const { model, history, stored: files } = opened();
    const page = { kind: 'page', at: 1, lead: 'pol', adds: false, film: false } as const;
    const picturePlace = { ...page, subMap: SUB_MAP, page: 'pg1', adds: true, language: null } as const;
    const voicePlace = { ...page, subMap: null, page: 'pg1', at: 3, language: 'ger' } as const;
    const picture = stored(model, new Uint8Array([9]), 'image/png');
    const recording = stored(model, new Uint8Array([8]), 'audio/ogg');
    expect(addAsset(model, recording, picturePlace, 'a.wav')).toEqual({
      refused: { kind: 'otherType', expected: 'picture' },
    });
    expect(addAsset(model, picture, voicePlace, 'a.png')).toEqual({
      refused: { kind: 'otherType', expected: 'recording' },
    });
    const onPage = accepted(addAsset(model, picture, picturePlace, 'jaskinia.png'));
    expect([onPage.subMap, onPage.step]).toEqual([
      SUB_MAP,
      { key: 'texts.steps.pagePicture', params: { name: 'jaskinia.png' } },
    ]);
    commitDocumentEdit(model, history, onPage);
    commitDocumentEdit(model, history, accepted(addAsset(model, recording, voicePlace, 'lektor.wav')));
    expect(ids(model.meta).slice(3)).toEqual([picture.id, recording.id]);
    expect(blocks(model.subMaps.get(SUB_MAP)?.briefing.pages[0])).toContainEqual({
      kind: 'picture',
      asset: picture.id,
    });
    expect(blocks(model.main.briefing.pages[0]).at(-1)).toEqual({
      kind: 'voice',
      assets: { pol: VOICE_PL, eng: VOICE_EN, ger: recording.id },
    });
    expect(revalidated(model, files).ok).toBe(true);
    history.undo();
    expect(ids(model.meta)).not.toContain(recording.id);
    expect(assetUses(model).has(recording.id)).toBe(false);
  });

  it('leaves the file in the list alone when its page went while it converted', () => {
    const { model } = opened();
    const recording = stored(model, new Uint8Array([8]), 'audio/ogg');
    const gone = {
      kind: 'page',
      subMap: null,
      page: 'pg9',
      at: 0,
      lead: 'pol',
      adds: true,
      language: 'pol',
      film: false,
    } as const;
    const edit = accepted(addAsset(model, recording, gone, 'lektor.wav'));
    expect(edit.step).toEqual({ key: 'texts.steps.newFile', params: { name: 'lektor.wav' } });
    expect(edit.swaps.map((swap) => swap.document)).toEqual(['meta']);
  });

  it('refuses a file over its type’s cap, the file past the count cap and bytes past the map’s cap', () => {
    const { model } = opened();
    const recording = ASSET_MAX_BYTES['audio/ogg'] + 1;
    expect(
      addAsset(model, { id: 'aaaaaaaaaaaaaaaa', type: 'audio/ogg', bytes: recording }, LIST, 'plik'),
    ).toEqual({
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
    expect(addAsset(full, next, LIST, 'plik')).toEqual({ refused: { kind: 'full', max: MAX_MAP_ASSETS } });
    // A file the map lists already adds nothing, so the cap does not refuse it.
    expect('edit' in addAsset(full, filler(1, 1)[0] as Asset, LIST, 'plik')).toBe(true);

    const used = MAX_MAP_ASSET_BYTES - 10;
    const heavy = openMapModel({ ...textsFixture().map, meta: { ...model.meta, assets: filler(1, used) } });
    expect(addAsset(heavy, { ...next, bytes: 11 }, LIST, 'plik')).toEqual({
      refused: { kind: 'budget', used, bytes: 11, max: MAX_MAP_ASSET_BYTES },
    });
    expect('edit' in addAsset(heavy, { ...next, bytes: 10 }, LIST, 'plik')).toBe(true);
  });
});

describe('removing a file', () => {
  it('leaves every place that used it empty and the map loads', () => {
    const { model, history, stored: files } = opened();
    commitDocumentEdit(model, history, accepted(removeAsset(model, VOICE_EN, 'plik')));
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

    commitDocumentEdit(model, history, accepted(removeAsset(model, PICTURE, 'plik')));
    expect(model.main.briefing.pages[0]).toMatchObject({ layout: [{ kind: 'title' }, { kind: 'body' }, {}] });
    history.undo();
    history.undo();
    expect(assetUses(model).get(VOICE_EN)).toHaveLength(2);
  });

  it('removes only the files nothing uses', () => {
    const { model, history } = opened();
    const idle = stored(model, new Uint8Array([7]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(addAsset(model, idle, LIST, 'plik')));
    commitDocumentEdit(model, history, removeUnusedAssets(model));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.removeUnused', params: { count: 1 } });
  });
});

describe('replacing a file', () => {
  it('moves every use to the new file in the old one’s place in the list', () => {
    const { model, history, stored: files } = opened();
    const voice = stored(model, new Uint8Array([5, 5]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_EN, voice, 'stary')));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, voice.id]);
    expect(assetUses(model).get(voice.id)).toHaveLength(2);
    expect(assetUses(model).has(VOICE_EN)).toBe(false);
    expect(revalidated(model, files).ok).toBe(true);
    expect(history.nextUndo?.name.key).toBe('texts.steps.replaceFile');
  });

  it('gives a converted page’s picture block the new file, of either picture type', () => {
    const { model, history } = opened();
    const pages = model.main.briefing.pages.map((page) =>
      'converted' in page
        ? {
            ...page,
            converted: {
              pol: [{ kind: 'picture' as const, asset: PICTURE }],
            },
          }
        : page,
    );
    const briefing = BriefingDocument.parse({ ...model.main.briefing, pages });
    model.setDocument(null, 'briefing', briefing, []);
    // A converted page's PNG may give way to a WebP.
    const picture = stored(model, new Uint8Array([3]), 'image/webp');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, PICTURE, picture, 'stary')));
    const converted = model.main.briefing.pages[1];
    expect(converted !== undefined && 'converted' in converted ? converted.converted.pol : null).toEqual([
      { kind: 'picture', asset: picture.id },
    ]);
  });

  it('refuses a file of the other type, and merges into a file the map lists already', () => {
    const { model, history } = opened();
    const picture = stored(model, new Uint8Array([4]), 'image/png');
    expect(replaceAsset(model, VOICE_PL, picture, 'stary')).toEqual({
      refused: { kind: 'otherType', expected: 'recording' },
    });
    const listed = model.meta.assets.find((asset) => asset.id === VOICE_EN);
    if (listed === undefined) throw new Error('the fixture lists the English recording');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_PL, listed, 'stary')));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_EN]);
    expect(assetUses(model).get(VOICE_EN)).toHaveLength(3);
  });
});

describe('a map’s own audio', () => {
  const MAIN_MUSIC = { kind: 'music', subMap: null } as const;

  /** The fixture with a rule that plays the Polish voice as a sound and as music. */
  function withAudioRule(model: MapModel): void {
    const script = model.main.script;
    const [folder] = script.folders;
    if (folder === undefined) throw new Error('the fixture has a rule folder');
    const rule = {
      id: 'r9',
      label: 'Dźwięk',
      require: 'all',
      conditions: [],
      actions: [
        { kind: 'playSound', seat: 'every', sound: { recording: VOICE_PL }, point: 'everywhere' },
        { kind: 'playMusic', seat: 0, music: { recording: VOICE_PL } },
      ],
    };
    const folders = [{ ...folder, rules: [...folder.rules, rule] }, ...script.folders.slice(1)];
    model.setDocument(null, 'script', ScriptDocument.parse({ ...script, folders }), []);
  }

  const audioLines = (model: MapModel) =>
    model.main.script.folders[0]?.rules.find((rule) => rule.id === 'r9')?.actions ?? [];

  it('makes an added file the music of the map or a sub-map, which keeps it in use', () => {
    const { model, history } = opened();
    const song = stored(model, new Uint8Array([8]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(addAsset(model, song, MAIN_MUSIC, 'pieśń')));
    expect(model.meta.listing.music).toEqual({ recording: song.id });
    commitDocumentEdit(
      model,
      history,
      accepted(addAsset(model, song, { kind: 'music', subMap: SUB_MAP }, 'pieśń')),
    );
    expect(model.meta.subMaps[0]?.music).toEqual({ recording: song.id });
    expect(assetUses(model).get(song.id)).toEqual([
      { kind: 'music', subMap: null },
      { kind: 'music', subMap: SUB_MAP },
    ]);
    commitDocumentEdit(model, history, removeUnusedAssets(model));
    expect(ids(model.meta)).toContain(song.id);

    commitDocumentEdit(model, history, accepted(removeAsset(model, song.id, 'pieśń')));
    expect(model.meta.listing.music).toBeUndefined();
    expect(model.meta.subMaps[0]?.music).toBeUndefined();
  });

  it('counts a rule that plays a file as its use, and moves the rule to a replacement', () => {
    const { model, history } = opened();
    withAudioRule(model);
    // Its sound line plays the file first, its music line after: the one use says it plays as music.
    expect(assetUses(model).get(VOICE_PL)).toContainEqual(
      expect.objectContaining({ kind: 'rule', subMap: null, rule: 'r9', label: 'Dźwięk', music: true }),
    );
    const voice = stored(model, new Uint8Array([6]), 'audio/ogg');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_PL, voice, 'stary')));
    expect(audioLines(model)).toMatchObject([
      { sound: { recording: voice.id } },
      { music: { recording: voice.id } },
    ]);

    commitDocumentEdit(model, history, accepted(removeAsset(model, voice.id, 'plik')));
    expect(audioLines(model)).toMatchObject([{ sound: null }, { music: null }]);
  });
});

describe('a film’s files', () => {
  const FILM = 'f000000000000000';
  const POSTER = 'f000000000000001';
  const SUBTITLES_EN = 'f000000000000002';
  const SUBTITLES_PL = 'f000000000000003';

  /** The fixture with a film, its poster, English and Polish subtitles, and a rule that plays it. */
  function withFilm(model: MapModel): void {
    model.setMeta(
      {
        ...model.meta,
        assets: [
          ...model.meta.assets,
          {
            id: FILM,
            type: 'video/webm',
            bytes: 1,
            poster: POSTER,
            subtitles: { eng: SUBTITLES_EN, pol: SUBTITLES_PL },
          },
          { id: POSTER, type: 'image/png', bytes: 1, width: SIDE, height: SIDE },
          { id: SUBTITLES_EN, type: 'text/vtt', bytes: 1 },
          { id: SUBTITLES_PL, type: 'text/vtt', bytes: 1 },
        ],
      },
      [],
    );
    const script = model.main.script;
    const [folder] = script.folders;
    if (folder === undefined) throw new Error('the fixture has a rule folder');
    const rule = {
      id: 'r9',
      label: 'Film',
      require: 'all',
      conditions: [],
      actions: [{ kind: 'playVideo', seat: 'every', film: FILM }],
    };
    const folders = [{ ...folder, rules: [...folder.rules, rule] }, ...script.folders.slice(1)];
    model.setDocument(null, 'script', ScriptDocument.parse({ ...script, folders }), []);
  }

  const film = (model: MapModel) => model.meta.assets.find((asset) => asset.id === FILM);
  const filmLine = (model: MapModel) =>
    model.main.script.folders[0]?.rules.find((rule) => rule.id === 'r9')?.actions[0];

  it('counts a film’s poster and subtitles as used by it, and the rule as the film’s use', () => {
    const { model } = opened();
    withFilm(model);
    const uses = assetUses(model);
    expect(uses.get(POSTER)).toEqual([{ kind: 'film', film: FILM, language: null }]);
    expect(uses.get(SUBTITLES_EN)).toEqual([{ kind: 'film', film: FILM, language: 'eng' }]);
    expect(uses.get(FILM)).toEqual([expect.objectContaining({ kind: 'rule', rule: 'r9', music: false })]);
  });

  it('keeps a poster while its film stands, and takes removed subtitles out of the film', () => {
    const { model, history, stored: files } = opened();
    withFilm(model);
    expect(removeAsset(model, POSTER, 'kadr')).toEqual({ refused: { kind: 'poster', film: FILM } });
    commitDocumentEdit(model, history, accepted(removeAsset(model, SUBTITLES_EN, 'napisy')));
    expect(film(model)).toMatchObject({ subtitles: { pol: SUBTITLES_PL } });
    commitDocumentEdit(model, history, accepted(removeAsset(model, SUBTITLES_PL, 'napisy')));
    expect(film(model)).not.toHaveProperty('subtitles');
    expect(revalidated(model, files).ok).toBe(true);
  });

  it('moves a film’s subtitles and poster to their replacements, and its rule to a new film', () => {
    const { model, history } = opened();
    withFilm(model);
    const subtitles: Asset = { id: 'f00000000000000a', type: 'text/vtt', bytes: 2 };
    commitDocumentEdit(model, history, accepted(replaceAsset(model, SUBTITLES_EN, subtitles, 'napisy')));
    const poster = stored(model, new Uint8Array([9]), 'image/webp');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, POSTER, poster, 'kadr')));
    expect(film(model)).toMatchObject({
      poster: poster.id,
      subtitles: { eng: subtitles.id, pol: SUBTITLES_PL },
    });

    const next: Asset = { id: 'f00000000000000b', type: 'video/webm', bytes: 2, poster: poster.id };
    commitDocumentEdit(model, history, accepted(replaceAsset(model, FILM, next, 'film')));
    expect(filmLine(model)).toMatchObject({ film: next.id });
    commitDocumentEdit(model, history, accepted(removeAsset(model, next.id, 'film')));
    expect(filmLine(model)).toMatchObject({ film: null });
  });

  /** A film of `bytes` and its poster, both kept in the model's files. */
  function uploaded(model: MapModel, bytes: number[]): { readonly film: Asset; readonly poster: Asset } {
    const poster = stored(model, new Uint8Array([...bytes, 1]), 'image/webp');
    const film = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...bytes]);
    const id = model.assetFiles.put({ type: 'video/webm', bytes: film });
    return { film: { id, type: 'video/webm', bytes: film.length, poster: poster.id }, poster };
  }

  it('enters a film with its poster in one step, on a page as a film block', () => {
    const { model, history, stored: files } = opened();
    const { film, poster } = uploaded(model, [7]);
    const place = {
      kind: 'page',
      subMap: null,
      page: 'pg1',
      at: 0,
      lead: 'pol',
      adds: true,
      language: null,
      film: true,
    } as const;
    expect(addAsset(model, poster, place, 'a.png')).toEqual({
      refused: { kind: 'otherType', expected: 'film' },
    });
    const edit = accepted(addAsset(model, film, place, 'intro.mp4', [poster]));
    expect(edit.step).toEqual({ key: 'texts.steps.pageFilm', params: { name: 'intro.mp4' } });
    commitDocumentEdit(model, history, edit);
    expect(ids(model.meta).slice(-2)).toEqual([film.id, poster.id]);
    expect(blocks(model.main.briefing.pages[0])[0]).toEqual({ kind: 'film', asset: film.id });
    expect(revalidated(model, files).ok).toBe(true);
    history.undo();
    expect(ids(model.meta)).not.toContain(poster.id);
  });

  it('refuses films past their own share of the map, whatever the other files hold', () => {
    const { model } = opened();
    const { film, poster } = uploaded(model, [7]);
    const heavy: Asset = {
      id: 'f00000000000000c',
      type: 'video/webm',
      bytes: MAX_FILM_BYTES,
      poster: POSTER,
    };
    const full = openMapModel({
      ...textsFixture().map,
      meta: {
        ...model.meta,
        assets: [
          heavy,
          { ...heavy, id: 'f00000000000000d' },
          { id: POSTER, type: 'image/png', bytes: 1, width: SIDE, height: SIDE },
        ],
      },
    });
    expect(addAsset(full, film, LIST, 'intro.mp4', [poster])).toEqual({
      refused: { kind: 'budget', used: MAX_MAP_FILM_BYTES, bytes: film.bytes, max: MAX_MAP_FILM_BYTES },
    });
  });

  it('removes a film with the poster and subtitles nothing else uses', () => {
    const { model, history } = opened();
    withFilm(model);
    commitDocumentEdit(model, history, accepted(removeAsset(model, FILM, 'film')));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN]);
    expect(filmLine(model)).toMatchObject({ film: null });
  });

  it('replaces a film keeping its subtitles, and lets the old poster go', () => {
    const { model, history } = opened();
    withFilm(model);
    const { film: next, poster } = uploaded(model, [8]);
    commitDocumentEdit(model, history, accepted(replaceAsset(model, FILM, next, 'film', [poster])));
    expect(film(model)).toBeUndefined();
    expect(model.meta.assets.find((asset) => asset.id === next.id)).toEqual({
      ...next,
      subtitles: { eng: SUBTITLES_EN, pol: SUBTITLES_PL },
    });
    expect(ids(model.meta)).not.toContain(POSTER);
    expect(ids(model.meta)).toContain(poster.id);
    expect(filmLine(model)).toMatchObject({ film: next.id });
  });

  it('replaces a film on a map at the file cap, since the old poster leaves with it', () => {
    const { model } = opened();
    withFilm(model);
    const fill = Array.from({ length: MAX_MAP_ASSETS - model.meta.assets.length }, (_, at) => ({
      id: `e${at.toString(16).padStart(15, '0')}`,
      type: 'audio/ogg' as const,
      bytes: 1,
    }));
    model.setMeta({ ...model.meta, assets: [...model.meta.assets, ...fill] }, []);
    const { film: next, poster } = uploaded(model, [8]);
    expect('edit' in replaceAsset(model, FILM, next, 'film', [poster])).toBe(true);
    expect(addAsset(model, next, LIST, 'film', [poster])).toEqual({
      refused: { kind: 'full', max: MAX_MAP_ASSETS },
    });
  });

  it('gives a film subtitles in a language, replaces and removes them, dropping the ones it gave up', () => {
    const { model, history } = opened();
    withFilm(model);
    const names = { name: 'film', language: 'niemiecki' };
    const german: Asset = { id: 'f00000000000000e', type: 'text/vtt', bytes: 3 };
    const added = accepted(setFilmSubtitles(model, FILM, 'ger', german, names));
    expect(added.step).toEqual({ key: 'texts.steps.filmSubtitles', params: names });
    commitDocumentEdit(model, history, added);
    expect(film(model)).toMatchObject({
      subtitles: { pol: SUBTITLES_PL, eng: SUBTITLES_EN, ger: german.id },
    });
    const english: Asset = { id: 'f00000000000000f', type: 'text/vtt', bytes: 4 };
    commitDocumentEdit(model, history, accepted(setFilmSubtitles(model, FILM, 'eng', english, names)));
    expect(ids(model.meta)).not.toContain(SUBTITLES_EN);
    commitDocumentEdit(model, history, accepted(setFilmSubtitles(model, FILM, 'ger', null, names)));
    expect(film(model)).toMatchObject({ subtitles: { pol: SUBTITLES_PL, eng: english.id } });
    expect(ids(model.meta)).not.toContain(german.id);
    expect(setFilmSubtitles(model, FILM, 'ger', { ...german, type: 'audio/ogg' }, names)).toEqual({
      refused: { kind: 'otherType', expected: 'subtitles' },
    });
  });

  it('removes a film nothing plays together with the poster and subtitles only it used', () => {
    const { model, history } = opened();
    withFilm(model);
    const script = model.main.script;
    const folders = script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.filter((rule) => rule.id !== 'r9'),
    }));
    model.setDocument(null, 'script', ScriptDocument.parse({ ...script, folders }), []);
    commitDocumentEdit(model, history, removeUnusedAssets(model));
    expect(ids(model.meta)).toEqual([PICTURE, VOICE_PL, VOICE_EN]);
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.removeUnused', params: { count: 4 } });
  });
});

describe('a question’s picture', () => {
  const QUESTION = { kind: 'question', subMap: null, question: 'q1' } as const;
  /** The texts fixture with question q1 on the main map, titled and offering texts the fixture holds. */
  function withQuestion() {
    const { map } = textsFixture();
    const questions = [{ id: 'q1', title: 't1', answers: [{ text: 't2' }, { text: 't5' }] }] as const;
    const script = ScriptDocument.parse({ ...map.main.script, questions });
    return { model: openMapModel({ ...map, main: { ...map.main, script } }), history: createHistory() };
  }

  it('enters an uploaded picture and shows it on the question in one step of the rules', () => {
    const { model, history } = withQuestion();
    const portrait = stored(model, new Uint8Array([9]), 'image/png');
    expect(addAsset(model, stored(model, new Uint8Array([8]), 'audio/ogg'), QUESTION, 'a.wav')).toEqual({
      refused: { kind: 'otherType', expected: 'picture' },
    });
    const edit = accepted(addAsset(model, portrait, QUESTION, 'druid.png'));
    expect([edit.stage, edit.subMap, edit.step.key]).toEqual(['rules', null, 'rules.steps.questionPicture']);
    commitDocumentEdit(model, history, edit);
    expect(model.main.script.questions?.[0]?.picture).toBe(portrait.id);
    expect(assetAt(model, QUESTION)).toBe(portrait.id);
    expect(assetUses(model).get(portrait.id)).toEqual([
      { kind: 'question', subMap: null, question: 'q1', label: undefined },
    ]);
    history.undo();
    expect(model.main.script.questions?.[0]).not.toHaveProperty('picture');
    expect(ids(model.meta)).not.toContain(portrait.id);
    // A question that went while the file converted leaves the file in the list alone.
    const gone = accepted(addAsset(model, portrait, { ...QUESTION, question: 'q9' }, 'druid.png'));
    expect([gone.stage, gone.step.key, gone.swaps.map((swap) => swap.document)]).toEqual([
      'texts',
      'texts.steps.newFile',
      ['meta'],
    ]);
  });

  it('keeps a picture a question shows, which follows its replacement and leaves with its removal', () => {
    const { model, history } = withQuestion();
    const portrait = stored(model, new Uint8Array([9]), 'image/png');
    commitDocumentEdit(model, history, accepted(addAsset(model, portrait, QUESTION, 'druid.png')));
    commitDocumentEdit(model, history, removeUnusedAssets(model));
    expect(ids(model.meta)).toContain(portrait.id);
    const other = stored(model, new Uint8Array([10]), 'image/png');
    commitDocumentEdit(model, history, accepted(replaceAsset(model, portrait.id, other, 'druid.png')));
    expect(model.main.script.questions?.[0]?.picture).toBe(other.id);
    commitDocumentEdit(model, history, accepted(removeAsset(model, other.id, 'druid.png')));
    expect(model.main.script.questions?.[0]).not.toHaveProperty('picture');
    expect(ids(model.meta)).not.toContain(other.id);
  });
});

describe('naming a file', () => {
  it('derives an initial label from an uploaded filename without its extension', () => {
    expect(defaultAssetLabel('Bitwa o północ.mp3')).toBe('Bitwa o północ');
    expect(defaultAssetLabel('01. Wioska.ogg')).toBe('01. Wioska');
    expect(defaultAssetLabel('01. Wioska')).toBe('01. Wioska');
    expect(defaultAssetLabel('.ogg')).toBe('.ogg');
    expect(defaultAssetLabel('   ')).toBeUndefined();
  });

  it('renames and clears a file label in one undoable step, and keeps the label on replace', () => {
    const { model, history, stored: files } = opened();
    commitDocumentEdit(model, history, renameAsset(model, VOICE_PL, '  Muzyka bitwy  ', 'fallback'));
    expect(model.meta.assets.find((asset) => asset.id === VOICE_PL)?.label).toBe('Muzyka bitwy');
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.renameFile',
      params: { name: 'Muzyka bitwy' },
    });
    expect(revalidated(model, files).ok).toBe(true);

    // An unchanged label leaves no step.
    const before = history.state;
    commitDocumentEdit(model, history, renameAsset(model, VOICE_PL, 'Muzyka bitwy', 'fallback'));
    expect(history.state).toBe(before);

    // Replacing the file preserves its authored label over the new file's own label.
    const next: Asset = { ...stored(model, new Uint8Array([42]), 'audio/ogg'), label: 'export_v2' };
    commitDocumentEdit(model, history, accepted(replaceAsset(model, VOICE_PL, next, 'Muzyka bitwy')));
    expect(model.meta.assets.find((asset) => asset.id === next.id)?.label).toBe('Muzyka bitwy');

    // Clearing the label removes it and falls back on undo.
    commitDocumentEdit(model, history, renameAsset(model, next.id, '   ', 'muzyka mapy'));
    expect(model.meta.assets.find((asset) => asset.id === next.id)?.label).toBeUndefined();
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.renameFile',
      params: { name: 'muzyka mapy' },
    });
    history.undo();
    expect(model.meta.assets.find((asset) => asset.id === next.id)?.label).toBe('Muzyka bitwy');
  });
});
