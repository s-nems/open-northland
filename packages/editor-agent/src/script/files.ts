import { type Asset, assetKindOf, type LineField } from '@open-northland/map-format';

/** A file of the map and its place among the map's files from 1, which names one without a label as
 *  the editor's files list does; undefined for an id the map lacks. */
export function mapFile(
  assets: readonly Asset[],
  id: string,
): { readonly asset: Asset; readonly number: number } | undefined {
  const at = assets.findIndex((asset) => asset.id === id);
  const asset = assets[at];
  return asset === undefined ? undefined : { asset, number: at + 1 };
}

/** `Intro`, or `film no. 3` for a file without a label. */
export function fileName(assets: readonly Asset[], id: string): string | undefined {
  const found = mapFile(assets, id);
  if (found === undefined) return undefined;
  return found.asset.label ?? `${assetKindOf(found.asset.type)} no. ${found.number}`;
}

/** The file a line field plays and the kind it takes: a film's id, or the recording a sound or a music
 *  field holds as `{"recording": id}`; undefined for any other value. */
export function playedFile(
  field: LineField,
  value: unknown,
): { readonly id: string; readonly kind: 'film' | 'recording' } | undefined {
  if (field.value === 'mapFilm') return typeof value === 'string' ? { id: value, kind: 'film' } : undefined;
  if (field.value !== 'sound' && field.value !== 'music') return undefined;
  if (typeof value !== 'object' || value === null || !('recording' in value)) return undefined;
  return typeof value.recording === 'string' ? { id: value.recording, kind: 'recording' } : undefined;
}
