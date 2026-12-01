import {
  type ActionLine,
  type Asset,
  type AssetId,
  assetReferences,
  decodeTerrain,
  MapAssets,
  type MetaDocument,
  type ScriptDocument,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { ConvertedMap, ConvertedSubMap } from './convert.js';
import { mapsIndexEntry } from './index-entry.js';
import type { ConversionTables } from './tables.js';

/** The rules a source's maps join their sub-mission targets by. */
export interface SubMapJoinRules {
  /** The maps `parent`'s sub-mission pairs resolve among, as the game resolves them. */
  readonly poolOf: (parent: ConvertedMap) => readonly ConvertedMap[];
  /** Whether `target` may leave its place in the source to join `parent`; false for one the source
   *  lists on its own, such as a campaign stage. */
  readonly joinable: (parent: ConvertedMap, target: ConvertedMap) => boolean;
  /** The content rows a joined map's listing row lowers through. */
  readonly tables: ConversionTables;
  readonly onWarning?: (message: string) => void;
}

/** Where a joined target went: the map it became a sub-map of, and its sub-map id there. */
export interface SubMapPlace {
  readonly mapId: string;
  readonly subMap: SubMapId;
}

export interface JoinedSubMaps {
  /** The source's maps in their order, each parent with its targets joined, the targets left out. */
  readonly maps: readonly ConvertedMap[];
  /** Each joined target's place, by its id. */
  readonly joined: ReadonlyMap<string, SubMapPlace>;
}

type CampaignPair = { readonly campaign: number; readonly mission: number };
type SubMissionStart = Extract<ActionLine, { readonly kind: 'travelToMap' }>;

/** The listing type of a map only its campaign pair reaches: no menu lists it. */
const CAMPAIGN_LISTING = 'campaign';
/** The prefix of the sub-map ids a join numbers from 1. */
const SUB_MAP_PREFIX = 's';

const pairKey = ({ campaign, mission }: CampaignPair): string => `${campaign}/${mission}`;

function subMissionStarts(script: ScriptDocument): SubMissionStart[] {
  return script.folders.flatMap((folder) =>
    folder.rules.flatMap((rule) =>
      rule.actions.filter((line): line is SubMissionStart => line.kind === 'travelToMap'),
    ),
  );
}

/** The campaign pairs `script` starts sub-missions by, each once, in the order first named. */
function startedPairs(script: ScriptDocument): CampaignPair[] {
  const pairs = new Map<string, CampaignPair>();
  for (const { map } of subMissionStarts(script)) {
    if (typeof map === 'object' && map !== null && !pairs.has(pairKey(map))) pairs.set(pairKey(map), map);
  }
  return [...pairs.values()];
}

function listingPair(map: ConvertedMap): string | null {
  const pair = map.documents.meta.listing.campaignMission;
  return pair === undefined ? null : pairKey(pair);
}

/** Whether only a sub-mission reaches `map`: listed as a campaign map alone, which no menu shows. */
function reachedOnlyByPair(map: ConvertedMap): boolean {
  const { types } = map.documents.meta.listing;
  return types.length === 1 && types[0] === CAMPAIGN_LISTING;
}

/** Whether a join may change `map`: it starts a sub-mission by a pair, or only its pair reaches it.
 *  Converted without the rest of its source, such a map parts from its sub-maps or stands beside its
 *  parent. */
export function joinsSubMaps(map: ConvertedMap): boolean {
  return startedPairs(map.scriptDocument).length > 0 || (listingPair(map) !== null && reachedOnlyByPair(map));
}

/** The assets a sub-map's pages name, which the joined map lists; its menu picture goes with its menu. */
function pageAssets(map: ConvertedMap): readonly Asset[] {
  const named = new Set(
    assetReferences({ meta: {} }, [{ subMap: null, documents: map.documents }]).map(({ id }) => id),
  );
  return map.documents.meta.assets.filter((asset) => named.has(asset.id));
}

/**
 * Each map's sub-mission targets that join it, in the order its script first names them. A target
 * joins when its pair names exactly it among the maps the parent's pairs resolve among, no other
 * map's pair names it, it is no other map than its parent, it starts no sub-mission of its own, only
 * its pair reaches it, and the rules let it join. Every other target stays a separate map that its
 * pair reaches as before.
 */
function joinTargets(
  maps: readonly ConvertedMap[],
  rules: SubMapJoinRules,
): Map<ConvertedMap, ConvertedMap[]> {
  const namedBy = new Map<ConvertedMap, Set<ConvertedMap>>();
  const proposed = new Map<ConvertedMap, ConvertedMap[]>();
  for (const parent of maps) {
    for (const pair of startedPairs(parent.scriptDocument)) {
      const named = rules.poolOf(parent).filter((map) => listingPair(map) === pairKey(pair));
      for (const map of named) namedBy.set(map, (namedBy.get(map) ?? new Set()).add(parent));
      const [target] = named;
      if (named.length !== 1 || target === undefined || target === parent) continue;
      proposed.set(parent, [...(proposed.get(parent) ?? []), target]);
    }
  }
  const joins = new Map<ConvertedMap, ConvertedMap[]>();
  for (const [parent, targets] of proposed) {
    const joined = targets.filter(
      (target) =>
        namedBy.get(target)?.size === 1 &&
        subMissionStarts(target.scriptDocument).length === 0 &&
        reachedOnlyByPair(target) &&
        rules.joinable(parent, target),
    );
    if (joined.length > 0) joins.set(parent, joined);
  }
  return joins;
}

/**
 * `parent` with `targets` joined as its sub-maps `s1`, `s2`, ... in that order, each target's four
 * documents re-headed into it and its title, description and music moved to `meta.subMaps`; the
 * parent's starts of a joined target name its sub-map id. A target whose pages' assets would take
 * the joined map past a map's caps stays separate, with a warning.
 */
function joinedMap(
  parent: ConvertedMap,
  targets: readonly ConvertedMap[],
  rules: SubMapJoinRules,
): { readonly map: ConvertedMap; readonly joined: ReadonlyMap<ConvertedMap, SubMapId> } {
  const listed = new Map<AssetId, Asset>(parent.documents.meta.assets.map((asset) => [asset.id, asset]));
  const assets = new Map(parent.assets);
  const joined: ConvertedMap[] = [];
  for (const target of targets) {
    const added = pageAssets(target).filter((asset) => !listed.has(asset.id));
    if (!MapAssets.safeParse([...listed.values(), ...added]).success) {
      rules.onWarning?.(
        `${target.id} stays a separate map: joined, ${parent.id}'s assets would pass a map's caps`,
      );
      continue;
    }
    for (const asset of added) {
      const file = target.assets.get(asset.id);
      if (file === undefined) throw new Error(`${target.id} lists asset ${asset.id} without its file`);
      listed.set(asset.id, asset);
      assets.set(asset.id, file);
    }
    joined.push(target);
  }
  const ids = new Map(joined.map((target, at) => [target, `${SUB_MAP_PREFIX}${at + 1}` as const]));
  const idOfPair = new Map(
    joined.flatMap((target) => {
      const pair = listingPair(target);
      const id = ids.get(target);
      return pair === null || id === undefined ? [] : [[pair, id] as const];
    }),
  );
  const subMaps = new Map<SubMapId, ConvertedSubMap>();
  const listing: MetaDocument['subMaps'][number][] = [];
  for (const [target, id] of ids) {
    const header = <Header extends { readonly map: string }>(header: Header) => ({
      ...header,
      map: parent.id,
      subMap: id,
    });
    const { terrainDocument, scriptDocument, documents } = target;
    subMaps.set(id, {
      terrainDocument: { ...terrainDocument, header: header(terrainDocument.header) },
      scriptDocument: { ...scriptDocument, header: header(scriptDocument.header) },
      strings: { ...documents.strings, header: header(documents.strings.header) },
      briefing: { ...documents.briefing, header: header(documents.briefing.header) },
    });
    const { title, description, listing: own } = documents.meta;
    listing.push({
      id,
      title,
      ...(description === undefined ? {} : { description }),
      ...(own.music === undefined ? {} : { music: own.music }),
    });
  }
  const { provenance } = parent.index;
  if (provenance === undefined) throw new Error(`${parent.id}: a converted map's row names its provenance`);
  const scriptDocument = withSubMapStarts(parent.scriptDocument, idOfPair);
  const meta: MetaDocument = { ...parent.documents.meta, subMaps: listing, assets: [...listed.values()] };
  const documents = { ...parent.documents, meta };
  const map: ConvertedMap = {
    ...parent,
    scriptDocument,
    documents,
    assets,
    subMaps,
    index: {
      ...mapsIndexEntry({
        provenance,
        terrain: decodeTerrain(parent.terrainDocument),
        script: scriptDocument,
        documents,
        subMaps: [...subMaps].map(([id, subMap]) => ({
          id,
          terrain: decodeTerrain(subMap.terrainDocument),
          script: subMap.scriptDocument,
        })),
        content: rules.tables.lowering,
        minimap: parent.index.minimap,
      }),
      joined: {
        mainFingerprint: parent.index.fingerprint,
        subMaps: [...ids].map(([target, id]) => ({ id, mapId: target.id, folder: target.folder })),
      },
    },
  };
  return { map, joined: ids };
}

/** `script` with each start of a pair `ids` holds naming its sub-map id instead. */
function withSubMapStarts(script: ScriptDocument, ids: ReadonlyMap<string, SubMapId>): ScriptDocument {
  return {
    ...script,
    folders: script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => ({
        ...rule,
        actions: rule.actions.map((line) => {
          if (line.kind !== 'travelToMap' || typeof line.map !== 'object' || line.map === null) return line;
          const id = ids.get(pairKey(line.map));
          return id === undefined ? line : { ...line, map: id };
        }),
      })),
    })),
  };
}

/**
 * The maps of one source with every sub-mission target that may join its parent joined into it
 * (MAP-FORMAT.md "Import of original maps", Sub-maps). The game then starts it inside its parent's map;
 * a target that stays separate keeps its listing, and its parent's start keeps its pair.
 */
export function joinSubMaps(maps: readonly ConvertedMap[], rules: SubMapJoinRules): JoinedSubMaps {
  const places = new Map<string, SubMapPlace>();
  const replaced = new Map<ConvertedMap, ConvertedMap>();
  for (const [parent, targets] of joinTargets(maps, rules)) {
    const { map, joined } = joinedMap(parent, targets, rules);
    replaced.set(parent, map);
    for (const [target, subMap] of joined) places.set(target.id, { mapId: parent.id, subMap });
  }
  return {
    maps: maps.filter((map) => !places.has(map.id)).map((map) => replaced.get(map) ?? map),
    joined: places,
  };
}
