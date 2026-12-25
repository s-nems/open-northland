import type { CustomItem } from '@open-northland/data';

/** The local atlas stem of a custom item's ground picture asset. */
export function itemGroundAtlasStem(asset: string): string {
  return `map-item-ground-${asset}`;
}

/** The picture assets the map's custom items show when lying on the ground, each once. */
export function itemGroundPictureAssets(items: readonly CustomItem[] | undefined): readonly string[] {
  const seen = new Set<string>();
  for (const item of items ?? []) {
    if (item.ground?.kind === 'picture') seen.add(item.ground.asset);
  }
  return [...seen];
}
