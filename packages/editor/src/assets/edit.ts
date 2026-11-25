import {
  ASSET_MAX_BYTES,
  type Asset,
  type AssetId,
  type BriefingDocument,
  convertedPictureFile,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  type MetaDocument,
  type Page,
  type PageBlock,
} from '@open-northland/data/map-format';
import type { DocumentEdit, DocumentSwap } from '../history/index.js';
import type { CatalogueText, MapContent } from '../model/index.js';
import { assetUses } from './uses.js';

/** The undo steps of the map's files, each a key under `texts.steps` of the editor catalogue. */
export type AssetStep = 'newFile' | 'removeFile' | 'removeUnused' | 'replaceFile' | 'mapPicture';

function assetStep(step: AssetStep): CatalogueText {
  return { key: `texts.steps.${step}`, params: {} };
}

/** Why a file does not enter the map: one file over its type's cap, a map at the count cap, a map
 *  whose files would hold more than the byte cap, or a file of the other type than its place takes. */
export type AssetRefusal =
  | {
      readonly kind: 'fileTooLarge';
      readonly type: Asset['type'];
      readonly bytes: number;
      readonly max: number;
    }
  | { readonly kind: 'full'; readonly max: number }
  | { readonly kind: 'budget'; readonly used: number; readonly bytes: number; readonly max: number }
  | { readonly kind: 'otherType'; readonly expected: Asset['type'] };

export type AssetEditResult = { readonly edit: DocumentEdit } | { readonly refused: AssetRefusal };

/** Where an added file goes besides the list of the map's files. */
export type AssetPlace = 'list' | 'mapPicture';

/** The parts of the map model an edit of the map's files touches. */
const ASSET_PARTS = ['assets'] as const;

/** How many files the map holds and their bytes together, against the format's caps. */
export function assetBudget(meta: MetaDocument): {
  readonly count: number;
  readonly bytes: number;
  readonly maxCount: number;
  readonly maxBytes: number;
} {
  const bytes = meta.assets.reduce((total, asset) => total + asset.bytes, 0);
  return { count: meta.assets.length, bytes, maxCount: MAX_MAP_ASSETS, maxBytes: MAX_MAP_ASSET_BYTES };
}

/**
 * The map with `asset` among its files, and with it as the menu picture when `place` says so, in one
 * step. Equal bytes are one asset: a file the map lists already is not listed again. Refused past
 * the caps of the format's "Assets", and for a recording as the menu picture.
 */
export function addAsset(map: MapContent, asset: Asset, place: AssetPlace): AssetEditResult {
  if (place === 'mapPicture' && asset.type !== 'image/png') {
    return { refused: { kind: 'otherType', expected: 'image/png' } };
  }
  const max = ASSET_MAX_BYTES[asset.type];
  if (asset.bytes > max)
    return { refused: { kind: 'fileTooLarge', type: asset.type, bytes: asset.bytes, max } };
  const base = map.meta;
  const listed = base.assets.some((each) => each.id === asset.id);
  if (!listed) {
    const budget = assetBudget(base);
    if (budget.count >= budget.maxCount) return { refused: { kind: 'full', max: budget.maxCount } };
    if (budget.bytes + asset.bytes > budget.maxBytes) {
      return { refused: { kind: 'budget', used: budget.bytes, bytes: asset.bytes, max: budget.maxBytes } };
    }
  }
  const assets = listed ? base.assets : [...base.assets, asset];
  const placed = place === 'list' || base.picture === asset.id;
  const next =
    listed && placed
      ? base
      : place === 'mapPicture'
        ? { ...base, assets, picture: asset.id }
        : { ...base, assets };
  return { edit: assetEdit(place === 'mapPicture' ? 'mapPicture' : 'newFile', [metaSwap(base, next)]) };
}

/** The map with `picture`, one of its files, as its menu picture, or with none. */
export function setMapPicture(map: MapContent, picture: AssetId | null): DocumentEdit {
  const base = map.meta;
  const { picture: _, ...rest } = base;
  const next = (base.picture ?? null) === picture ? base : picture === null ? rest : { ...base, picture };
  return assetEdit('mapPicture', [metaSwap(base, next)]);
}

/** The map without its file `id`: every place that used it is left empty. */
export function removeAsset(map: MapContent, id: AssetId): DocumentEdit {
  const meta = metaWith(map.meta, id, null);
  return assetEdit('removeFile', [metaSwap(map.meta, meta), ...briefingSwaps(map, id, null)]);
}

/** The map without the files nothing uses (UI.md „Usuń nieużywane”). */
export function removeUnusedAssets(map: MapContent): DocumentEdit {
  const base = map.meta;
  const used = assetUses(map);
  const assets = base.assets.filter((asset) => used.has(asset.id));
  const next = assets.length === base.assets.length ? base : { ...base, assets };
  return assetEdit('removeUnused', [metaSwap(base, next)]);
}

/**
 * The map with `asset` in place of its file `old` at every place that used it. The new file takes
 * the old one's place in the list, or leaves it when the map lists the new one already. Refused for
 * a file of the other type and past the caps.
 */
export function replaceAsset(map: MapContent, old: AssetId, asset: Asset): AssetEditResult {
  const base = map.meta;
  const replaced = base.assets.find((each) => each.id === old);
  if (replaced === undefined) throw new Error(`assets: the map has no file ${old}`);
  if (replaced.type !== asset.type) return { refused: { kind: 'otherType', expected: replaced.type } };
  const max = ASSET_MAX_BYTES[asset.type];
  if (asset.bytes > max)
    return { refused: { kind: 'fileTooLarge', type: asset.type, bytes: asset.bytes, max } };
  if (asset.id === old) return { edit: assetEdit('replaceFile', []) };
  const listed = base.assets.some((each) => each.id === asset.id);
  const budget = assetBudget(base);
  const used = budget.bytes - replaced.bytes;
  if (!listed && used + asset.bytes > budget.maxBytes) {
    return { refused: { kind: 'budget', used, bytes: asset.bytes, max: budget.maxBytes } };
  }
  const meta = metaWith(base, old, listed ? null : asset);
  const renamed = base.picture === old ? { ...meta, picture: asset.id } : meta;
  return { edit: assetEdit('replaceFile', [metaSwap(base, renamed), ...briefingSwaps(map, old, asset)]) };
}

function assetEdit(step: AssetStep, swaps: readonly DocumentSwap[]): DocumentEdit {
  return { stage: 'texts', subMap: null, step: assetStep(step), swaps };
}

function metaSwap(base: MetaDocument, next: MetaDocument): DocumentSwap {
  return { document: 'meta', base, next, parts: ASSET_PARTS };
}

/** `meta` with its file `id` taken out of the list, or put back as `asset` in its place, and gone
 *  from the menu picture. */
function metaWith(meta: MetaDocument, id: AssetId, asset: Asset | null): MetaDocument {
  const assets = meta.assets.flatMap((each) => (each.id !== id ? [each] : asset === null ? [] : [asset]));
  const { picture: _, ...rest } = meta;
  return meta.picture === id ? { ...rest, assets } : { ...meta, assets };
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

/** `page` naming `to` where it named `from`, a converted picture block with the new picture's size;
 *  without `to` a picture block leaves, and so does a recording with its language, the block or the
 *  voices of a page left with none, which the format refuses. The same page when it never named
 *  `from`. */
function pageWith(page: Page, from: AssetId, to: Asset | null): Page {
  if ('layout' in page) {
    let changed = false;
    const layout = page.layout.flatMap((block): PageBlock[] => {
      if (block.kind === 'picture' && block.asset === from) {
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
  const file = convertedPictureFile(from);
  let changed = false;
  const converted = Object.fromEntries(
    Object.entries(page.converted).map(([language, blocks]) => {
      const kept = blocks.flatMap((block) => {
        if (block.kind !== 'picture' || block.file !== file) return [block];
        changed = true;
        if (to?.type !== 'image/png') return [];
        return [{ ...block, file: convertedPictureFile(to.id), width: to.width, height: to.height }];
      });
      return [language, kept];
    }),
  );
  const voices = Object.entries(page.voices ?? {}).flatMap(([language, clips]) => {
    const kept = recordWith(clips, from, to?.id ?? null);
    if (kept !== null) changed = true;
    const left = kept ?? clips;
    return Object.keys(left).length === 0 ? [] : [[language, left] as const];
  });
  if (!changed) return page;
  const { voices: _, ...rest } = page;
  return { ...rest, converted, ...(voices.length === 0 ? {} : { voices: Object.fromEntries(voices) }) };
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
