import type { SubMapId } from '@open-northland/data';
import { assetUses } from '@open-northland/editor/assets';
import type { MapContent } from '@open-northland/editor/model';
import { type Asset, assetKindOf, isPictureAsset } from '@open-northland/map-format';
import { qualifiedId } from '../session/index.js';
import type { Found } from './thing-rows.js';
import { fileUsers, usedByText } from './uses.js';

const KIB = 1024;
const MIB = KIB * KIB;

/** `512 B`, `34.5 KiB`, `1.2 MiB`. */
function sizeText(bytes: number): string {
  if (bytes < KIB) return `${bytes} B`;
  return bytes < MIB ? `${(bytes / KIB).toFixed(1)} KiB` : `${(bytes / MIB).toFixed(1)} MiB`;
}

/** What a row says of a file past its size: a picture's sides, a film's poster and subtitles. */
function fileParts(asset: Asset): string {
  if (isPictureAsset(asset)) return `, ${asset.width}x${asset.height} px`;
  if (asset.type !== 'video/webm') return '';
  const languages = Object.keys(asset.subtitles ?? {});
  const subtitles = languages.length === 0 ? ', no subtitles' : `, subtitles ${languages.join(', ')}`;
  return `, poster ${asset.poster}${subtitles}`;
}

/** The map's files, whichever scope is read: a file belongs to the whole map, and its users are those
 *  of every scope. A rule of `scope` that plays one is what `uses_of` finds it by. */
export function files(map: MapContent, scope: SubMapId | null): Found[] {
  const uses = assetUses(map);
  return map.meta.assets.map((asset, at) => {
    const kind = assetKindOf(asset.type);
    const used = uses.get(asset.id) ?? [];
    const users = fileUsers(used, (subMap, id) => qualifiedId(map, subMap, id));
    const name = asset.label === undefined ? `no. ${at + 1}` : JSON.stringify(asset.label);
    const row = () =>
      `${asset.id} ${kind} ${name}, ${sizeText(asset.bytes)}${fileParts(asset)}. ${usedByText(users, (id) => id)}`;
    return {
      id: asset.id,
      kind: 'file',
      seats: null,
      node: null,
      words: (asset.label ?? '').toLowerCase(),
      users,
      members: 0,
      playedBy: used.flatMap((use) => (use.kind === 'rule' && use.subMap === scope ? [use.rule] : [])),
      row,
      bodies: () => [],
      full: () => ({ head: row(), rows: [] }),
      json: () => null,
    };
  });
}
