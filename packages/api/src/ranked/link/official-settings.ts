import type { RankedSettingsFile } from '@open-northland/data';
import type { OfficialSettings } from '@open-northland/net-protocol';

/** The operator's settings as the relays take them. */
export function officialSettings(file: RankedSettingsFile): OfficialSettings {
  return {
    accepting: file.accepting,
    closesAt: file.closesAt === null ? null : Date.parse(file.closesAt),
    pool: file.pool.map(({ map, pairs, peaceMinutes = file.peaceMinutes }) => ({
      mapId: map,
      pairs,
      peace: peaceMinutes,
    })),
    nations: file.nations,
    vetoes: file.vetoes,
    speeds: file.speeds,
  };
}
