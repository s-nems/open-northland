import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import type { RankedRoomView } from '@open-northland/net-protocol';

/** The maps struck in the player's last ranked room, as far as this one has them and allows. */
export function rememberedStrikes({
  mapPool,
  vetoes,
}: Pick<RankedRoomView, 'mapPool' | 'vetoes'>): readonly string[] {
  return readStoredSettings()
    .rankedStrikes.filter((mapId) => mapPool.includes(mapId))
    .slice(0, vetoes);
}

export function rememberStrikes(struck: readonly string[]): void {
  patchStoredSettings({ rankedStrikes: struck });
}
