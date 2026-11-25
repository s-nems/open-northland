import { briefingVoiceKey, type MapMeta, type MapProvenance, type MapScript } from '@open-northland/data';
import {
  Asset,
  type AssetId,
  assetIdOf,
  type BriefingDocument,
  type MapAssetFile,
  MapAssets,
  type MetaDocument,
  type StringsDocument,
} from '@open-northland/data/map-format';
import { briefingDocument, type ResolvedBriefing } from './briefing.js';
import { MapImportError } from './errors.js';
import type { MapFolder } from './folder.js';
import { liftMeta, type MapStringTables } from './meta.js';
import { type EncodedPicture, pictureAsset } from './pictures.js';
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
 * is left out with a warning, as a source without it would be; assets over a map's caps together
 * refuse the map as `too-large`.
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
  const listed = [...assets.values()].map(({ asset }) => asset);
  const total = MapAssets.safeParse(listed);
  if (!total.success) {
    throw new MapImportError(
      'too-large',
      `${folder.rel}: ${total.error.issues[0]?.message ?? 'assets over the caps'}`,
    );
  }

  const strings = liftStrings(source.mapId, source.tables, (message) => folder.warn(message));
  const briefing = briefingDocument(source.mapId, source.cutscenes, source.briefing?.pages ?? {}, (voice) =>
    recordings.get(briefingVoiceKey(voice)),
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
  const files = new Map(
    [...assets].map(([id, { asset, bytes }]) => [id, { type: asset.type, bytes }] as const),
  );
  return { documents: { meta, strings, briefing }, assets: files };
}
