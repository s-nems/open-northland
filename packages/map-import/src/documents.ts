import { briefingVoiceKey, type MapMeta, type MapProvenance, type MapScript } from '@open-northland/data';
import {
  Asset,
  type AssetId,
  assetIdOf,
  type BriefingDocument,
  type GroupId,
  type MapAssetFile,
  MapAssets,
  type MetaDocument,
  placedTextDocument,
  type StringsDocument,
  TEXT_DOCUMENT_KINDS,
  type TextId,
} from '@open-northland/data/map-format';
import { briefingDocument, type ResolvedBriefing } from './briefing.js';
import { MapImportError } from './errors.js';
import type { MapFolder } from './folder.js';
import { MIB } from './limits.js';
import { liftMeta, type MapStringTables } from './meta.js';
import { type EncodedPicture, pictureAsset } from './pictures.js';
import { pageGroupKey } from './script/lift.js';
import { liftStrings } from './text.js';

/** A converted map's documents beside its terrain and script. */
export interface ConvertedDocuments {
  readonly meta: MetaDocument;
  readonly strings: StringsDocument;
  readonly briefing: BriefingDocument;
}

/** What one map folder converted to, before it is lifted into the format's documents. */
export interface MapDocumentSources {
  readonly mapId: string;
  /** The header's menu fields. */
  readonly meta: MapMeta;
  readonly provenance: MapProvenance;
  readonly script: MapScript | undefined;
  readonly tables: MapStringTables;
  /** The text ids the script document names. */
  readonly namedTexts: Iterable<TextId>;
  /** The script's group of each group the pages name, by `pageGroupKey`. */
  readonly pageGroups: ReadonlyMap<string, GroupId>;
  /** The cutscene ids the script opens, ascending. */
  readonly cutscenes: readonly number[];
  readonly briefing: ResolvedBriefing | undefined;
  /** The Ogg Opus recordings of the clips the pages speak, by `briefingVoiceKey`. */
  readonly recordings: ReadonlyMap<string, Uint8Array>;
  /** The authored menu picture. */
  readonly picture: EncodedPicture | undefined;
}

/**
 * The documents a map is served as, and the assets they name: its menu picture, its pages'
 * pictures and their recordings, in that order. A menu picture or a recording over its type's caps
 * is left out with a warning, as a source without it would be. While the assets together pass a
 * map's caps, recordings are left out, the largest first, each with a warning; a map whose pictures
 * alone pass them, or whose documents do not come out as the format's, is refused as
 * `decode-failed`, so the rest of its archive still converts.
 */
export function liftMapDocuments(
  source: MapDocumentSources,
  folder: MapFolder,
): { readonly documents: ConvertedDocuments; readonly assets: ReadonlyMap<AssetId, MapAssetFile> } {
  const assets = new Map<AssetId, { readonly asset: Asset; readonly bytes: Uint8Array }>();
  /** Lists `bytes` as `asset` and answers whether it fits its type's caps. */
  const keep = (asset: Asset, bytes: Uint8Array, what: string): boolean => {
    const fits = Asset.safeParse(asset).success;
    if (fits) assets.set(asset.id, { asset, bytes });
    else folder.warn(`${what} is over a map's caps for its kind; it is left out`);
    return fits;
  };
  const keepPicture = (picture: EncodedPicture, what: string): AssetId | undefined => {
    const asset = pictureAsset(picture);
    return keep(asset, picture.png, what) ? asset.id : undefined;
  };
  const menuPicture =
    source.picture === undefined ? undefined : keepPicture(source.picture, 'the menu picture');
  for (const picture of source.briefing?.pictures.values() ?? []) keepPicture(picture, 'a page picture');
  const recordings = new Map<string, AssetId>();
  for (const [key, ogg] of source.recordings) {
    const asset: Asset = { id: assetIdOf(ogg), type: 'audio/ogg', bytes: ogg.length };
    if (keep(asset, ogg, `recording ${key}`)) recordings.set(key, asset.id);
  }
  fitMapCaps(assets, recordings, folder);
  const listed = [...assets.values()].map(({ asset }) => asset);

  const strings = liftStrings(source.mapId, source.tables, source.namedTexts, (message) =>
    folder.warn(message),
  );
  const briefing = briefingDocument(
    source.mapId,
    source.cutscenes,
    source.briefing?.pages ?? {},
    {
      recordingOf: (voice) => recordings.get(briefingVoiceKey(voice)),
      groupOf: (group) => source.pageGroups.get(pageGroupKey(group)),
    },
    (message) => folder.warn(message),
  );
  const meta = liftMeta(
    {
      mapId: source.mapId,
      meta: source.meta,
      provenance: source.provenance,
      script: source.script,
      strings,
      picture: menuPicture,
      assets: listed,
    },
    (message) => folder.warn(message),
  );
  const documents = { meta, strings, briefing };
  for (const kind of TEXT_DOCUMENT_KINDS) {
    const read = placedTextDocument(kind, documents[kind], source.mapId);
    if (!read.ok) {
      throw new MapImportError(
        'decode-failed',
        `${folder.rel}: its ${kind} document does not convert: ${read.problem}`,
      );
    }
  }
  const files = new Map(
    [...assets].map(([id, { asset, bytes }]) => [id, { type: asset.type, bytes }] as const),
  );
  return { documents, assets: files };
}

/**
 * Leaves recordings out of `assets`, the largest first and equal sizes by id, until the assets fit
 * a map's caps; a clip whose recording goes out goes silent. Throws when the pictures alone do not
 * fit.
 */
function fitMapCaps(
  assets: Map<AssetId, { readonly asset: Asset }>,
  recordings: Map<string, AssetId>,
  folder: MapFolder,
): void {
  const fits = () => MapAssets.safeParse([...assets.values()].map(({ asset }) => asset));
  const largestFirst = [...assets.values()]
    .map(({ asset }) => asset)
    .filter((asset) => asset.type === 'audio/ogg')
    .sort((a, b) => b.bytes - a.bytes || (a.id < b.id ? -1 : 1));
  for (const asset of largestFirst) {
    if (fits().success) return;
    assets.delete(asset.id);
    const clips = [...recordings].filter(([, id]) => id === asset.id).map(([key]) => key);
    for (const key of clips) recordings.delete(key);
    const size = (asset.bytes / MIB).toFixed(2);
    folder.warn(`recording ${clips.join(', ')} (${size} MiB) is left out so the map's assets fit its caps`);
  }
  const total = fits();
  if (!total.success) {
    const reason = total.error.issues[0]?.message ?? 'assets over the caps';
    throw new MapImportError(
      'decode-failed',
      `${folder.rel}: its pictures alone pass a map's caps: ${reason}`,
    );
  }
}
