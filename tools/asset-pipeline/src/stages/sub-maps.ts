import {
  type ConversionTables,
  type ConvertedMap,
  type JoinedSubMaps,
  joinSubMaps,
  type ServedMapParts,
} from '@open-northland/map-import';
import { reportNote } from '../report.js';
import { type ConvertedCampaign, isCampaignStage } from './campaigns.js';
import { type MapReplacement, replaceShippedMaps, type ShippedMap, writeMapTree } from './maps/index.js';
import { campaignMissionMap } from './pack-campaigns.js';

/**
 * Joins the shipped maps' sub-mission targets into the maps that start them. A pair resolves among
 * the maps the game resolves it among: a campaign map's among its campaign's maps, a base map's among
 * every shipped map. A target joins only a parent of its own campaign, or a base parent when it is a
 * base map, and never when a stage shows it on the campaign screen.
 */
function joinShippedSubMaps(
  base: readonly ConvertedMap[],
  campaigns: readonly ConvertedCampaign[],
  tables: ConversionTables,
): JoinedSubMaps {
  const campaignOf = new Map(campaigns.flatMap((campaign) => campaign.maps.map((map) => [map, campaign])));
  const shipped = [...base, ...campaigns.flatMap((campaign) => campaign.maps)];
  return joinSubMaps(shipped, {
    poolOf: (parent) => campaignOf.get(parent)?.maps ?? shipped,
    joinable: (parent, target) => {
      const campaign = campaignOf.get(target);
      return (
        campaignOf.get(parent) === campaign &&
        (campaign === undefined || !isCampaignStage(campaign.source, target))
      );
    },
    tables,
    onWarning: reportNote,
  });
}

/** The converted maps joined as they ship, and every map as `maps/` serves it: those a replacement
 *  names from their fixed copies. */
export interface ShippedMaps extends JoinedSubMaps {
  readonly served: readonly ShippedMap[];
}

/** Joins the shipped sub-maps, serves each map a replacement names from its fixed copy and writes
 *  every shipped map into `<outDir>/maps/`: the converted ones, base maps first, then the maps the
 *  pack carries in the format, which join nothing. A converted map `missions` names ships as a
 *  campaign's mission. */
export async function writeShippedMaps(
  outDir: string,
  base: readonly ConvertedMap[],
  campaigns: readonly ConvertedCampaign[],
  formatMaps: readonly ServedMapParts[],
  tables: ConversionTables,
  replacements: readonly MapReplacement[] = [],
  missions: ReadonlySet<string> = new Set(),
): Promise<ShippedMaps> {
  const shipped = joinShippedSubMaps(base, campaigns, tables);
  const served = replaceShippedMaps(shipped.maps, new Set(shipped.joined.keys()), replacements).map((map) =>
    missions.has(map.id) ? campaignMissionMap<ShippedMap>(map) : map,
  );
  await writeMapTree(outDir, [...served, ...formatMaps]);
  return { ...shipped, served };
}
