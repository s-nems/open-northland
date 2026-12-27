import type { AssetId } from '@open-northland/data';
import type { Asset } from '@open-northland/map-format';

/** What an undo or a redo changed in the list of files: the row of a file, the name of one, or the place
 *  of one that went. */
export type ChangedFile =
  | { readonly kind: 'row'; readonly id: AssetId }
  | { readonly kind: 'name'; readonly id: AssetId }
  | { readonly kind: 'place'; readonly at: number };

/** The film whose row stands for file `id`, its poster or subtitles; undefined for any other file. */
const filmOf = (assets: readonly Asset[], id: AssetId): Asset | undefined =>
  assets.find(
    (asset) =>
      asset.type === 'video/webm' &&
      asset.id !== id &&
      (asset.poster === id || Object.values(asset.subtitles ?? {}).includes(id)),
  );

/** What of the list of files changed from `before` to `assets`; the first place where nothing did. */
export function changedFile(before: readonly Asset[], assets: readonly Asset[]): ChangedFile {
  const was = new Map(before.map((asset) => [asset.id, asset]));
  const came = assets.find((asset) => !was.has(asset.id));
  if (came !== undefined) return { kind: 'row', id: filmOf(assets, came.id)?.id ?? came.id };
  // A film whose subtitles changed is another object: its row shows them.
  const film = assets.find((asset) => asset.type === 'video/webm' && was.get(asset.id) !== asset);
  if (film !== undefined) return { kind: 'row', id: film.id };
  const kept = new Set(assets.map((asset) => asset.id));
  const gone = before.findIndex((asset) => !kept.has(asset.id));
  const goneAsset = before[gone];
  if (goneAsset !== undefined) {
    const itsFilm = filmOf(assets, goneAsset.id);
    return itsFilm === undefined ? { kind: 'place', at: gone } : { kind: 'row', id: itsFilm.id };
  }
  const renamed = assets.find((asset) => was.get(asset.id)?.label !== asset.label);
  return renamed === undefined ? { kind: 'place', at: 0 } : { kind: 'name', id: renamed.id };
}
