import { type AssetId, type CustomItem, LANGUAGES, type Language, type SubMapId } from '@open-northland/data';
import {
  ASSET_MAX_BYTES,
  type Asset,
  type AssetKind,
  type AssetShare,
  assetKindOf,
  type BriefingDocument,
  type ConvertedBlock,
  clipText,
  isPictureAsset,
  MAP_SHARE_BYTES,
  MAX_LABEL_CHARS,
  MAX_MAP_ASSETS,
  type MapMusicChoice,
  type MetaDocument,
  type Page,
  type PageBlock,
  type QuestionId,
  RESULT_FIELDS,
  type ScriptDocument,
  shareBytes,
} from '@open-northland/map-format';
import type { DocumentEdit, DocumentSwap } from '../history/index.js';
import type { CatalogueText, EditableMeta, MapContent } from '../model/index.js';
import { setQuestion } from '../rules/script/questions.js';
import { type BlockAt, setBlockFilm, setBlockPicture, setBlockVoice } from '../texts/blocks.js';
import type { TextEdit } from '../texts/edit.js';
import { assetUses } from './uses.js';

/** The undo steps of the map's files, each a key under `texts.steps` of the editor catalogue. */
export type AssetStep =
  | 'newFile'
  | 'removeFile'
  | 'removeUnused'
  | 'replaceFile'
  | 'renameFile'
  | 'mapPicture'
  | 'music'
  | 'filmSubtitles';

/** A trailing ASCII extension after at least one stem character (e.g. `.mp3`, `.webp`). */
const FILE_EXTENSION = /(?<=.)\.[A-Za-z0-9]{1,8}$/;

/** The author label taken from an uploaded file's name: its stem without a trailing file extension,
 *  trimmed and cut to the format's length, or undefined when nothing is left. */
export function defaultAssetLabel(fileName: string): string | undefined {
  const trimmed = fileName.trim();
  const stem = trimmed.replace(FILE_EXTENSION, '').trim();
  const kept = clipText(stem === '' ? trimmed : stem, MAX_LABEL_CHARS);
  return kept === '' ? undefined : kept;
}

/** A step naming the file it is about by `name`, or how many files it removed by `count`. */
function assetStep(step: AssetStep, params: CatalogueText['params']): CatalogueText {
  return { key: `texts.steps.${step}`, params };
}

/** Why a file does not enter or leave the map: one file over its type's cap, a map at the count cap,
 *  a map whose files of the file's share would hold more than the share's byte cap, a file of another
 *  kind than its place takes, or the poster of film `film`, which stays while the film does. */
export type AssetRefusal =
  | {
      readonly kind: 'fileTooLarge';
      readonly type: Asset['type'];
      readonly bytes: number;
      readonly max: number;
    }
  | { readonly kind: 'full'; readonly max: number }
  | { readonly kind: 'budget'; readonly used: number; readonly bytes: number; readonly max: number }
  | { readonly kind: 'otherType'; readonly expected: AssetKind }
  | { readonly kind: 'poster'; readonly film: AssetId };

export type AssetEditResult = { readonly edit: DocumentEdit } | { readonly refused: AssetRefusal };

/** Where an added file goes besides the list of the map's files: nowhere else, the menu picture, a
 *  question's picture, or a page's picture block or an editor page's voice block. */
export type AssetPlace =
  | { readonly kind: 'list' }
  | { readonly kind: 'mapPicture' }
  /** The picture beside the words of question `question` of the main map (`subMap` null) or a sub-map. */
  | { readonly kind: 'question'; readonly subMap: SubMapId | null; readonly question: QuestionId }
  /** The music of the main map (`subMap` null) or a sub-map, which loops the recording. */
  | { readonly kind: 'music'; readonly subMap: SubMapId | null }
  | (BlockAt & {
      readonly kind: 'page';
      /** A new block takes the file before the block at `at`, or at the page's end for its length. */
      readonly adds: boolean;
      /** The language of the block's recording; null for a picture or a film. */
      readonly language: Language | null;
      /** The block shows a film rather than a picture. */
      readonly film: boolean;
    });

/** The kind of file `place` takes; null where any kind goes. */
export function placeKind(place: AssetPlace): AssetKind | null {
  switch (place.kind) {
    case 'list':
      return null;
    case 'mapPicture':
    case 'question':
      return 'picture';
    case 'music':
      return 'recording';
    case 'page':
      return place.film ? 'film' : place.language === null ? 'picture' : 'recording';
  }
}

/** The file `place` holds now: the menu picture, a question's picture, or a page's picture or its
 *  recording in a language; null for the list and for a place that holds none. */
export function assetAt(map: MapContent, place: AssetPlace): AssetId | null {
  switch (place.kind) {
    case 'list':
      return null;
    case 'mapPicture':
      return map.meta.picture ?? null;
    case 'music': {
      const music = musicOf(map.meta, place.subMap);
      return music !== null && typeof music === 'object' ? music.recording : null;
    }
    case 'question':
      return questionOf(map, place)?.picture ?? null;
    case 'page':
      return place.adds ? null : blockFile(map, place, place.language, place.film);
  }
}

/** The parts of the map model an edit of the map's files touches. */
const ASSET_PARTS = ['assets'] as const;

/** How many files the map holds, and the bytes of those of `share` together, against the format's
 *  caps; by default the share every file but a film counts against. */
export function assetBudget(
  meta: MetaDocument,
  share: AssetShare = 'files',
): {
  readonly count: number;
  readonly bytes: number;
  readonly maxCount: number;
  readonly maxBytes: number;
} {
  const bytes = shareBytes(meta.assets, share);
  return { count: meta.assets.length, bytes, maxCount: MAX_MAP_ASSETS, maxBytes: MAP_SHARE_BYTES[share] };
}

/** Why the files of `entering` that the map does not list yet would not fit its caps, or null. */
function capRefusal(meta: MetaDocument, entering: readonly Asset[]): AssetRefusal | null {
  const fresh = entering.filter(
    (asset, at) =>
      !meta.assets.some((each) => each.id === asset.id) &&
      entering.findIndex((each) => each.id === asset.id) === at,
  );
  if (fresh.length === 0) return null;
  if (meta.assets.length + fresh.length > MAX_MAP_ASSETS) return { kind: 'full', max: MAX_MAP_ASSETS };
  for (const share of ['files', 'films'] as const) {
    const bytes = shareBytes(fresh, share);
    if (bytes === 0) continue;
    const budget = assetBudget(meta, share);
    if (budget.bytes + bytes > budget.maxBytes)
      return { kind: 'budget', used: budget.bytes, bytes, max: budget.maxBytes };
  }
  return null;
}

/** Why `asset` is over its type's cap on one file, or null. */
function fileCapRefusal(asset: Asset): AssetRefusal | null {
  const max = ASSET_MAX_BYTES[asset.type];
  return asset.bytes > max ? { kind: 'fileTooLarge', type: asset.type, bytes: asset.bytes, max } : null;
}

/**
 * The map with `asset` among its files and in `place`, in one step that names the file `name`, or the
 * page's step for a page and the question's picture step for a question. `parts` are the files that enter
 * with it, a film's poster, listed after it. Equal bytes are one asset: a file the map lists already is
 * not listed again, and a film it lists keeps its own poster. Refused past the caps of the format's
 * "Assets" and for a file of another kind than its place takes. A page or a question that went while the
 * file converted leaves the file in the list alone.
 */
export function addAsset(
  map: MapContent,
  asset: Asset,
  place: AssetPlace,
  name: string,
  parts: readonly Asset[] = [],
): AssetEditResult {
  const expected = placeKind(place);
  if (expected !== null && assetKindOf(asset.type) !== expected)
    return { refused: { kind: 'otherType', expected } };
  const base = map.meta;
  const listed = base.assets.some((each) => each.id === asset.id);
  const entering = listed ? [] : [asset, ...parts];
  for (const each of entering) {
    const refused = fileCapRefusal(each);
    if (refused !== null) return { refused };
  }
  const refused = capRefusal(base, entering);
  if (refused !== null) return { refused };
  const assets = [...base.assets, ...entering.filter((each, at) => !listedIn(base, each, entering, at))];
  const menu = place.kind === 'mapPicture' && base.picture !== asset.id;
  const added = menu ? { ...base, assets, picture: asset.id } : listed ? base : { ...base, assets };
  if (place.kind === 'music') {
    const next = withMusic(added, place.subMap, { recording: asset.id });
    return { edit: assetEdit(assetStep('music', { name }), [metaSwap(base, next)]) };
  }
  const meta = metaSwap(base, added);
  if (place.kind === 'question') {
    const question = questionPictureSwap(map, place, asset.id);
    if (question !== null)
      return {
        edit: { stage: 'rules', subMap: place.subMap, step: question.step, swaps: [meta, question.swap] },
      };
  }
  const page = place.kind === 'page' ? pageEdit(map, place, asset, name) : null;
  if (page !== null) {
    return { edit: { stage: 'texts', subMap: page.subMap, step: page.step, swaps: [meta, ...page.swaps] } };
  }
  const step = place.kind === 'mapPicture' ? 'mapPicture' : 'newFile';
  return { edit: assetEdit(assetStep(step, { name }), [meta]) };
}

/** Whether `asset`, entry `at` of `entering`, is listed by `meta` or earlier in `entering`. */
function listedIn(meta: MetaDocument, asset: Asset, entering: readonly Asset[], at: number): boolean {
  return (
    meta.assets.some((each) => each.id === asset.id) ||
    entering.findIndex((each) => each.id === asset.id) < at
  );
}

/** The question `place` names; undefined once it or its sub-map went. */
function questionOf(
  map: MapContent,
  place: Extract<AssetPlace, { readonly kind: 'question' }>,
): { readonly picture?: AssetId | undefined } | undefined {
  const scope = place.subMap === null ? map.main : map.subMaps.get(place.subMap);
  return scope?.script.questions?.find((each) => each.id === place.question);
}

/** The script swap that makes `picture` the picture of the question `place` names, and its step; null
 *  without that question. */
function questionPictureSwap(
  map: MapContent,
  place: Extract<AssetPlace, { readonly kind: 'question' }>,
  picture: AssetId,
): { readonly step: CatalogueText; readonly swap: DocumentSwap } | null {
  const scope = place.subMap === null ? map.main : map.subMaps.get(place.subMap);
  if (scope === undefined || questionOf(map, place) === undefined) return null;
  const edit = setQuestion(scope.script, place.question, { setting: 'picture', value: picture });
  return {
    step: edit.step,
    swap: { document: 'script', subMap: place.subMap, base: edit.base, next: edit.script, parts: edit.parts },
  };
}

/** The page edit that puts `asset` in its place on the page; null without that page. */
function pageEdit(
  map: MapContent,
  place: Extract<AssetPlace, { readonly kind: 'page' }>,
  asset: Asset,
  name: string,
): TextEdit | null {
  if (place.language !== null) return setBlockVoice(map, place, place.language, asset.id, place.adds, name);
  if (place.film)
    return asset.type === 'video/webm' ? setBlockFilm(map, place, asset.id, place.adds, name) : null;
  return isPictureAsset(asset) ? setBlockPicture(map, place, asset, place.adds, name) : null;
}

/** The file the block at `where` shows, or plays in `language`; null for a block that holds none. */
function blockFile(
  map: MapContent,
  where: BlockAt,
  language: Language | null,
  film: boolean,
): AssetId | null {
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const page = scope?.briefing.pages.find((each) => each.id === where.page);
  if (page === undefined) return null;
  if ('layout' in page) {
    const block = page.layout[where.at];
    if (film) return block?.kind === 'film' ? block.asset : null;
    if (block?.kind === 'picture') return language === null ? block.asset : null;
    return block?.kind === 'voice' && language !== null ? (block.assets[language] ?? null) : null;
  }
  const block = page.converted[where.lead]?.[where.at];
  return block?.kind === 'picture' && language === null && !film ? block.asset : null;
}

/** The map with `picture`, one of its files, as its menu picture, or with none; the step names the
 *  picture, or the lack of one, `name`. */
export function setMapPicture(map: MapContent, picture: AssetId | null, name: string): DocumentEdit {
  const base = map.meta;
  const { picture: _, ...rest } = base;
  const next = (base.picture ?? null) === picture ? base : picture === null ? rest : { ...base, picture };
  return assetEdit(assetStep('mapPicture', { name }), [metaSwap(base, next)]);
}

/** The music the main map (null) or sub-map `subMap` lists. */
function musicOf(meta: EditableMeta, subMap: SubMapId | null): MapMusicChoice | null {
  const holder = subMap === null ? meta.listing : meta.subMaps.find((each) => each.id === subMap);
  return holder?.music ?? null;
}

/** `meta` with the main map's (null) or sub-map `subMap`'s music `music`, or none; the same meta when
 *  it lists that already, or lists no such sub-map. */
function withMusic(meta: EditableMeta, subMap: SubMapId | null, music: MapMusicChoice | null): EditableMeta {
  const write = <Holder extends { readonly music?: MapMusicChoice | undefined }>(holder: Holder): Holder => {
    const { music: _, ...without } = holder;
    return music === null ? (without as Holder) : { ...holder, music };
  };
  if (subMap === null) return { ...meta, listing: write(meta.listing) };
  if (!meta.subMaps.some((each) => each.id === subMap)) return meta;
  return { ...meta, subMaps: meta.subMaps.map((each) => (each.id === subMap ? write(each) : each)) };
}

/** The map without its file `id`, named `name`: every place that used it is left empty, and a film
 *  loses its subtitles in the languages the file gave. A film takes along its poster and subtitles
 *  where nothing else uses them. Refused for the poster of a film the map lists, which no film is
 *  without. */
export function removeAsset(map: MapContent, id: AssetId, name: string): AssetEditResult {
  const film = map.meta.assets.find((asset) => asset.type === 'video/webm' && asset.poster === id);
  if (film !== undefined && film.id !== id) return { refused: { kind: 'poster', film: film.id } };
  const removed = map.meta.assets.find((asset) => asset.id === id);
  const meta = withoutUnused(map, metaWith(map.meta, id, null), filmParts(removed));
  const swaps = [metaSwap(map.meta, meta), ...briefingSwaps(map, id, null), ...scriptSwaps(map, id, null)];
  return { edit: assetEdit(assetStep('removeFile', { name }), swaps) };
}

/** The files a film names, its poster and subtitles; none for another file. */
function filmParts(asset: Asset | undefined): AssetId[] {
  if (asset?.type !== 'video/webm') return [];
  return [asset.poster, ...Object.values(asset.subtitles ?? {}).filter((id) => id !== undefined)];
}

/** `meta` without those of `ids` that nothing uses in `map` with `meta`. A page or rule keeps no
 *  poster or subtitles in use, so the map's briefings and scripts as they stand answer for them. */
function withoutUnused(map: MapContent, meta: EditableMeta, ids: readonly AssetId[]): EditableMeta {
  if (ids.length === 0) return meta;
  const used = assetUses({ ...map, meta });
  const assets = meta.assets.filter((asset) => !ids.includes(asset.id) || used.has(asset.id));
  return assets.length === meta.assets.length ? meta : { ...meta, assets };
}

/**
 * The map with `subtitles` as film `film`'s subtitles in `language`, or without subtitles in it for
 * null, in one step that names the film `name` and the language `languageName`. Subtitles the film
 * gave up leave the map where nothing else uses them. Refused for a file that is no subtitles file
 * and past the caps.
 */
export function setFilmSubtitles(
  map: MapContent,
  film: AssetId,
  language: Language,
  subtitles: Asset | null,
  names: { readonly name: string; readonly language: string },
): AssetEditResult {
  const base = map.meta;
  const held = base.assets.find((asset) => asset.id === film);
  if (held?.type !== 'video/webm') throw new Error(`assets: the map has no film ${film}`);
  if (subtitles !== null && subtitles.type !== 'text/vtt')
    return { refused: { kind: 'otherType', expected: 'subtitles' } };
  const entering = subtitles === null ? [] : [subtitles];
  for (const each of entering) {
    const refused = fileCapRefusal(each);
    if (refused !== null) return { refused };
  }
  const refused = capRefusal(base, entering);
  if (refused !== null) return { refused };
  const step = assetStep('filmSubtitles', names);
  const before = held.subtitles?.[language] ?? null;
  const after = subtitles?.id ?? null;
  if (before === after) return { edit: assetEdit(step, []) };
  const record: Partial<Record<Language, AssetId>> = {};
  for (const each of LANGUAGES) {
    const id = each === language ? after : (held.subtitles?.[each] ?? null);
    if (id !== null) record[each] = id;
  }
  const { subtitles: _, ...bare } = held;
  const next: Asset = Object.keys(record).length === 0 ? bare : { ...bare, subtitles: record };
  const listed = subtitles === null || base.assets.some((asset) => asset.id === subtitles.id);
  const assets = [
    ...base.assets.map((asset) => (asset.id === film ? next : asset)),
    ...(listed ? [] : [subtitles]),
  ];
  const meta = withoutUnused(map, { ...base, assets }, before === null ? [] : [before]);
  return { edit: assetEdit(step, [metaSwap(base, meta)]) };
}

/** The map without the files nothing uses, again until each left is used: a film nothing plays goes,
 *  and with it its poster and subtitles where nothing else uses them. */
export function removeUnusedAssets(map: MapContent): DocumentEdit {
  const base = map.meta;
  let next = base;
  for (;;) {
    const used = assetUses({ ...map, meta: next });
    const assets = next.assets.filter((asset) => used.has(asset.id));
    if (assets.length === next.assets.length) break;
    next = { ...next, assets };
  }
  const count = base.assets.length - next.assets.length;
  return assetEdit(assetStep('removeUnused', { count }), [metaSwap(base, next)]);
}

/** The map with file `id` labelled `wanted`, trimmed and cut to the format's length, or unlabelled
 *  when empty. The step names the new label, or `fallbackName` when cleared. */
export function renameAsset(
  map: MapContent,
  id: AssetId,
  wanted: string,
  fallbackName: string,
): DocumentEdit {
  const base = map.meta;
  const current = base.assets.find((each) => each.id === id);
  if (current === undefined) throw new Error(`assets: the map has no file ${id}`);
  const trimmed = clipText(wanted.trim(), MAX_LABEL_CHARS);
  const label = trimmed === '' ? undefined : trimmed;
  const step = assetStep('renameFile', { name: label ?? fallbackName });
  if (current.label === label) return assetEdit(step, []);
  const { label: _, ...without } = current;
  const updated: Asset = label === undefined ? without : { ...without, label };
  const assets = base.assets.map((each) => (each.id === id ? updated : each));
  return assetEdit(step, [metaSwap(base, { ...base, assets })]);
}

/**
 * The map with `asset` in place of its file `old`, named `name`, at every place that used it. The new
 * file takes the old one's place in the list (keeping the old file's label when it had one), or leaves
 * it when the map lists the new one already. `parts` enter with it, a new film's poster; a film keeps
 * the old one's subtitles, and the old one's poster and subtitles leave where nothing else uses them.
 * Refused for a file of another kind and past the caps.
 */
export function replaceAsset(
  map: MapContent,
  old: AssetId,
  asset: Asset,
  name: string,
  parts: readonly Asset[] = [],
): AssetEditResult {
  const base = map.meta;
  const replaced = base.assets.find((each) => each.id === old);
  if (replaced === undefined) throw new Error(`assets: the map has no file ${old}`);
  const expected = assetKindOf(replaced.type);
  if (assetKindOf(asset.type) !== expected) return { refused: { kind: 'otherType', expected } };
  const step = assetStep('replaceFile', { name });
  if (asset.id === old) return { edit: assetEdit(step, []) };
  const listed = base.assets.some((each) => each.id === asset.id);
  const entering = listed ? [] : [asset, ...parts];
  for (const each of entering) {
    const refused = fileCapRefusal(each);
    if (refused !== null) return { refused };
  }
  const kept = carried(replaced, asset);
  const meta = metaWith(base, old, listed ? null : kept, asset.id);
  const renamed = base.picture === old ? { ...meta, picture: asset.id } : meta;
  const extra = entering.slice(1).filter((each, at) => !listedIn(renamed, each, entering.slice(1), at));
  const next = withoutUnused(map, { ...renamed, assets: [...renamed.assets, ...extra] }, filmParts(replaced));
  // The caps count the map as it will stand, without the old file and the old film's poster.
  const fresh = new Set(
    entering.filter((each) => !base.assets.some((held) => held.id === each.id)).map((each) => each.id),
  );
  const refused = capRefusal(
    { ...next, assets: next.assets.filter((each) => !fresh.has(each.id)) },
    entering,
  );
  if (refused !== null) return { refused };
  const swaps = [metaSwap(base, next), ...briefingSwaps(map, old, asset), ...scriptSwaps(map, old, asset.id)];
  return { edit: assetEdit(step, swaps) };
}

/** `asset` as it takes `replaced`'s place: with its label where it had one, and a film with its
 *  subtitles where the new film has none. */
function carried(replaced: Asset, asset: Asset): Asset {
  const labelled = replaced.label !== undefined ? { ...asset, label: replaced.label } : asset;
  if (labelled.type !== 'video/webm' || replaced.type !== 'video/webm') return labelled;
  if (labelled.subtitles !== undefined || replaced.subtitles === undefined) return labelled;
  return { ...labelled, subtitles: replaced.subtitles };
}

function assetEdit(step: CatalogueText, swaps: readonly DocumentSwap[]): DocumentEdit {
  return { stage: 'texts', subMap: null, step, swaps };
}

function metaSwap(base: EditableMeta, next: EditableMeta): DocumentSwap {
  return { document: 'meta', base, next, parts: ASSET_PARTS };
}

/** `meta` with its file `id` taken out of the list, or put back as `asset` in its place, gone from
 *  the menu picture, from the music it played, which plays `music` instead, else the standard, and from
 *  the films it is the poster or subtitles of, which name `music` instead, a film's subtitles else
 *  left out in its languages. */
function metaWith(
  meta: EditableMeta,
  id: AssetId,
  asset: Asset | null,
  music: AssetId | null = null,
): EditableMeta {
  const assets = meta.assets.flatMap((each) =>
    each.id !== id ? [filmWith(each, id, music)] : asset === null ? [] : [asset],
  );
  const { picture: _, ...rest } = meta;
  let next: EditableMeta = meta.picture === id ? { ...rest, assets } : { ...meta, assets };
  if (meta.items !== undefined) {
    let changed = false;
    const items = meta.items.map((item): CustomItem => {
      let held = item;
      if (item.icon.kind === 'picture' && item.icon.asset === id) {
        held = {
          ...held,
          icon: asset === null ? { kind: 'good', good: item.base } : { kind: 'picture', asset: asset.id },
        };
      }
      if (item.ground?.kind === 'picture' && item.ground.asset === id) {
        if (asset === null) {
          const { ground: _ground, ...withoutGround } = held;
          held = withoutGround;
        } else {
          held = { ...held, ground: { kind: 'picture', asset: asset.id } };
        }
      }
      if (held !== item) changed = true;
      return held;
    });
    if (changed) next = { ...next, items };
  }
  if (meta.peoples !== undefined) {
    let changed = false;
    const peoples = meta.peoples.map((people) => {
      if (people.icon?.kind !== 'picture' || people.icon.asset !== id) return people;
      changed = true;
      if (asset === null) {
        const { icon: _icon, ...withoutIcon } = people;
        return withoutIcon;
      }
      return { ...people, icon: { kind: 'picture' as const, asset: asset.id } };
    });
    if (changed) next = { ...next, peoples };
  }
  const played = music === null ? null : { recording: music };
  for (const subMap of [null, ...meta.subMaps.map((each) => each.id)]) {
    const held = musicOf(meta, subMap);
    if (typeof held === 'object' && held?.recording === id) next = withMusic(next, subMap, played);
  }
  return next;
}

/** `asset` naming `to` where it is a film whose poster or subtitles are `from`, its subtitles left out
 *  in those languages without `to`; any other asset as it is. A film keeps a poster: no `to` leaves
 *  the one it has. */
function filmWith(asset: Asset, from: AssetId, to: AssetId | null): Asset {
  if (asset.type !== 'video/webm') return asset;
  const poster = asset.poster === from && to !== null ? to : asset.poster;
  const named = asset.subtitles === undefined ? null : recordWith(asset.subtitles, from, to);
  if (poster === asset.poster && named === null) return asset;
  const { subtitles: _, ...rest } = asset;
  const subtitles = named ?? asset.subtitles;
  return subtitles === undefined || Object.keys(subtitles).length === 0
    ? { ...rest, poster }
    : { ...rest, poster, subtitles };
}

/** The recording a stored music or sound choice names, else null. */
function recordingOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'recording' in value ? value.recording : null;
}

/** The swaps of every script whose rule lines play recording or film `from`, or whose questions show
 *  picture `from`, naming `to` there instead or left unfilled. */
function scriptSwaps(map: MapContent, from: AssetId, to: AssetId | null): DocumentSwap[] {
  const swaps: DocumentSwap[] = [];
  for (const { subMap, script } of [map.main, ...map.subMaps.values()]) {
    const next = scriptWith(script, from, to);
    if (next !== script) swaps.push({ document: 'script', subMap, base: script, next, parts: ASSET_PARTS });
  }
  return swaps;
}

function scriptWith(script: ScriptDocument, from: AssetId, to: AssetId | null): ScriptDocument {
  const folders = foldersWith(script.folders, from, to);
  const questions = questionsWith(script.questions, from, to);
  if (folders === script.folders && questions === script.questions) return script;
  return { ...script, folders, ...(questions === undefined ? {} : { questions }) };
}

/** `folders` with their rule lines playing `to` where they played `from`; the same list when none did. */
function foldersWith(
  folders: ScriptDocument['folders'],
  from: AssetId,
  to: AssetId | null,
): ScriptDocument['folders'] {
  let changed = false;
  const next = folders.map((folder) => {
    const rules = folder.rules.map((rule) => {
      const actions = rule.actions.map((line) => {
        const stored: Readonly<Record<string, unknown>> = line;
        let next = stored;
        for (const field of RESULT_FIELDS[line.kind]) {
          const value = stored[field.name];
          if (field.value === 'mapFilm') {
            if (value === from) next = { ...next, [field.name]: to };
            continue;
          }
          const played = field.value === 'music' || field.value === 'sound' ? recordingOf(value) : null;
          if (played !== from) continue;
          next = { ...next, [field.name]: to === null ? null : { recording: to } };
        }
        // A field keeps the kind of value its line's schema gives it, a recording, a film or none.
        return next === stored ? line : (next as typeof line);
      });
      if (actions.every((line, at) => line === rule.actions[at])) return rule;
      changed = true;
      return { ...rule, actions };
    });
    return rules.every((rule, at) => rule === folder.rules[at]) ? folder : { ...folder, rules };
  });
  return changed ? next : folders;
}

/** `questions` showing `to` where they showed picture `from`, or no picture without `to`; the same list
 *  when none showed `from`. */
function questionsWith(
  questions: ScriptDocument['questions'],
  from: AssetId,
  to: AssetId | null,
): ScriptDocument['questions'] {
  if (questions === undefined || !questions.some((question) => question.picture === from)) return questions;
  return questions.map((question) => {
    if (question.picture !== from) return question;
    const { picture: _, ...rest } = question;
    return to === null ? rest : { ...question, picture: to };
  });
}

/** The swaps of every briefing that names `from`, naming `to` there instead or nothing. */
function briefingSwaps(map: MapContent, from: AssetId, to: Asset | null): DocumentSwap[] {
  const swaps: DocumentSwap[] = [];
  for (const { subMap, briefing } of [map.main, ...map.subMaps.values()]) {
    const next = briefingWith(briefing, from, to);
    if (next !== briefing)
      swaps.push({ document: 'briefing', subMap, base: briefing, next, parts: ASSET_PARTS });
  }
  return swaps;
}

function briefingWith(briefing: BriefingDocument, from: AssetId, to: Asset | null): BriefingDocument {
  const pages = briefing.pages.map((page) => pageWith(page, from, to));
  return pages.every((page, at) => page === briefing.pages[at]) ? briefing : { ...briefing, pages };
}

/** `page` naming `to` where it named `from`. Without `to` a picture or film block leaves, and so does
 *  an editor page's recording with its language, the block once left with none, which the format
 *  refuses; a converted page's voice stays without a recording. The same page when it never named
 *  `from`. */
function pageWith(page: Page, from: AssetId, to: Asset | null): Page {
  if ('layout' in page) {
    let changed = false;
    const layout = page.layout.flatMap((block): PageBlock[] => {
      if ((block.kind === 'picture' || block.kind === 'film') && block.asset === from) {
        changed = true;
        return to === null ? [] : [{ ...block, asset: to.id }];
      }
      if (block.kind !== 'voice') return [block];
      const assets = recordWith(block.assets, from, to?.id ?? null);
      if (assets === null) return [block];
      changed = true;
      return Object.keys(assets).length === 0 ? [] : [{ ...block, assets }];
    });
    return changed ? { ...page, layout } : page;
  }
  let changed = false;
  const converted = Object.fromEntries(
    Object.entries(page.converted).map(([language, blocks]) => {
      const kept = (blocks ?? []).flatMap((block): ConvertedBlock[] => {
        if ((block.kind !== 'picture' && block.kind !== 'voice') || block.asset !== from) return [block];
        changed = true;
        if (block.kind === 'voice')
          return [to === null ? { kind: 'voice' } : { kind: 'voice', asset: to.id }];
        return to === null || !isPictureAsset(to) ? [] : [{ kind: 'picture', asset: to.id }];
      });
      return [language, kept];
    }),
  );
  return changed ? { ...page, converted } : page;
}

/** `record` with each value `from` set to `to`, or left out without one; null when none is `from`. */
function recordWith(
  record: Readonly<Partial<Record<string, AssetId>>>,
  from: AssetId,
  to: AssetId | null,
): Readonly<Record<string, AssetId>> | null {
  const entries = Object.entries(record);
  if (!entries.some(([, id]) => id === from)) return null;
  const kept: Record<string, AssetId> = {};
  for (const [key, id] of entries) {
    if (id === undefined) continue;
    if (id !== from) kept[key] = id;
    else if (to !== null) kept[key] = to;
  }
  return kept;
}
