import { basename } from 'node:path';
import type { MapsIndexEntry } from '@open-northland/data';
import {
  isMapFileSuffix,
  type MapDocuments,
  type MapFileSuffix,
  type MapScope,
  type MetaDocument,
  storedMapOf,
  validateMap,
} from '@open-northland/map-format';
import {
  type ConvertedMap,
  mapFiles,
  type ServedMapParts,
  type SubMapPlace,
} from '@open-northland/map-import';
import type { SourceCorrection } from '../../corrections.js';
import { DATA_MAP_REPLACEMENTS_DIR, type SourceRoots } from '../../roots.js';
import type { StringCorrection } from '../../string-corrections.js';
import {
  type CheckedPackMap,
  checkPackMap,
  type FormatMapContent,
  readPackMaps,
  refusalText,
  refuserOf,
  shippedPackMap,
} from './format-maps.js';

const ZIP_EXTENSION = '.zip';

/** A fixed copy of a shipped map, `maps/replacements/<id>.zip`, checked against this run's content. */
export interface MapReplacement {
  /** The id of the map it replaces, which its file is named after. */
  readonly replaces: string;
  /** Its file in the base tree. */
  readonly source: string;
  /** The copy shipped in place of the map `original` describes; throws when the game would refuse it
   *  there. */
  place(original: MetaDocument): ShippedMap;
}

/** A shipped map as `maps/` serves it and `maps-index.json` lists it. */
export type ShippedMap = ServedMapParts & { readonly index: MapsIndexEntry };
/** What a replacement reads of the shipped map it takes the place of. */
type ReplaceableMap = Pick<ShippedMap, 'id'> & {
  readonly documents: Pick<ShippedMap['documents'], 'meta'>;
  readonly index: Pick<MapsIndexEntry, 'joined'>;
};

/**
 * Reads every fixed copy of a shipped map the pack carries, in path order: each a zip as the map
 * editor exports a copy of map `<id>`, under the copy's own id, checked as a map the pack carries in
 * the format is. Fails the run naming every file that does not ship and why.
 */
export function readMapReplacements(
  roots: SourceRoots,
  content: FormatMapContent,
): Promise<MapReplacement[]> {
  return readPackMaps(
    roots,
    DATA_MAP_REPLACEMENTS_DIR,
    'fixed copies of shipped maps the data pack carries do not ship',
    async (rel, bytes) => {
      const replaces = basename(rel, ZIP_EXTENSION);
      const copy = await checkPackMap(DATA_MAP_REPLACEMENTS_DIR, rel, bytes, content, () => {});
      const copied = copy.map.meta.origin.copyOf?.map;
      if (copied !== replaces)
        refuserOf(rel)(
          `map ${copy.mapId} is no copy of map ${replaces}: its origin names ${copied ?? 'no map it copies'}`,
        );
      return { replaces, source: rel, place: (original) => placedCopy(copy, original, content) };
    },
  );
}

/** `copy` shipped under the id and in the place of the map `original` describes, checked as the game
 *  reads it there. */
function placedCopy(copy: CheckedPackMap, original: MetaDocument, content: FormatMapContent): ShippedMap {
  const { served, index } = shippedPackMap(copy, placed(copy.map, original), content.lowering);
  const texts = new Map<MapFileSuffix, string>();
  for (const [name, data] of mapFiles(served)) {
    const suffix = name.slice(served.id.length);
    if (typeof data === 'string' && isMapFileSuffix(suffix)) texts.set(suffix, data);
  }
  const checked = validateMap({ copy: 'whole', ...storedMapOf(texts), assets: served.assets }, content.names);
  if (!checked.ok) refuserOf(copy.source)(`map ${served.id} ${refusalText(checked)} in its place`);
  return { ...served, index };
}

/**
 * `maps` with each map a replacement names served from its fixed copy, in the map's place
 * ({@link placedMeta}); its row keeps the sub-maps the original joined, which name their source
 * folders as shipped. Fails the run naming each replacement whose map the pack does not ship as a
 * map of its own; `joined` names the sub-maps joined into another map.
 */
export function replaceShippedMaps<Shipped extends ReplaceableMap>(
  maps: readonly Shipped[],
  joined: ReadonlySet<string>,
  replacements: readonly MapReplacement[],
): (Shipped | ShippedMap)[] {
  const shipped = new Set(maps.map((map) => map.id));
  const strays = replacements.flatMap(({ replaces, source }) =>
    shipped.has(replaces)
      ? []
      : [
          `${source}: replaces map ${replaces}, which ${joined.has(replaces) ? 'ships joined into another map as a sub-map' : 'the pack does not ship'}`,
        ],
  );
  if (strays.length > 0)
    throw new Error(`fixed copies of shipped maps replace no map:\n  ${strays.join('\n  ')}`);
  const byId = new Map(replacements.map((replacement) => [replacement.replaces, replacement]));
  return maps.map((map) => {
    const copy = byId.get(map.id)?.place(map.documents.meta);
    if (copy === undefined) return map;
    const { joined: kept } = map.index;
    return kept === undefined ? copy : { ...copy, index: { ...copy.index, joined: kept } };
  });
}

/** `copy`'s documents under the id of the map `original` describes, with {@link placedMeta}. */
function placed(copy: MapDocuments, original: MetaDocument): MapDocuments {
  const id = original.header.map;
  const under = <Document extends { readonly header: { readonly map: string } }>(document: Document) => ({
    ...document,
    header: { ...document.header, map: id },
  });
  const scope = ({ terrain, script, texts, briefing }: MapScope): MapScope => ({
    terrain: under(terrain),
    script: under(script),
    texts: under(texts),
    briefing: under(briefing),
  });
  return {
    meta: placedMeta(copy.meta, original),
    main: scope(copy.main),
    subMaps: new Map([...copy.subMaps].map(([subMap, documents]) => [subMap, scope(documents)])),
  };
}

/**
 * The meta document of a fixed copy shipped in place of the map `original` describes. The map keeps
 * what makes it that map in the game: its id, identity, origin, title, author and its place in the
 * menus and its campaign (listing types, campaign slot, multiplayer-only, mode and traits). The rest is
 * the copy's: description, language, music, room defaults, picture, sub-maps and assets.
 */
export function placedMeta(copy: MetaDocument, original: MetaDocument): MetaDocument {
  const { checkedAgainst: _checked, author: _author, ...own } = copy;
  const {
    campaignMission: _slot,
    multiplayerOnly: _only,
    mode: _mode,
    traits: _traits,
    ...listing
  } = copy.listing;
  const { types, campaignMission, multiplayerOnly, mode, traits } = original.listing;
  return {
    ...own,
    header: original.header,
    identity: original.identity,
    title: original.title,
    ...(original.author === undefined ? {} : { author: original.author }),
    ...(original.checkedAgainst === undefined ? {} : { checkedAgainst: original.checkedAgainst }),
    origin: original.origin,
    listing: {
      ...listing,
      types,
      ...(campaignMission === undefined ? {} : { campaignMission }),
      ...(multiplayerOnly === undefined ? {} : { multiplayerOnly }),
      ...(mode === undefined ? {} : { mode }),
      ...(traits === undefined ? {} : { traits }),
    },
  };
}

/** The file every briefing of a map folder is read from, `text/<language>/briefings/briefings.txt`. */
const BRIEFINGS_FILE = '/briefings.txt';
/** A correction of a `map.dat`'s placed objects, the terrain the copy carries. */
const MAP_DAT_FORMAT = 'mapdat';

/**
 * Fails the run naming each fix of a replaced map's original that no longer reaches the game, as the
 * copy carries the map's terrain, briefings and texts and those of each sub-map joined into it: a
 * correction of a briefing or a `map.dat`, and a map string correction of a string that is not the
 * map's title. The original still gives the map its title and place, so the corrections of its title
 * and script header and its translation overlays stay read. `converted` is every converted map, base
 * and campaign, joined sub-maps included; `joined` places each joined sub-map in its map.
 */
export function assertReplacedOriginalsUncorrected(
  replacements: readonly Pick<MapReplacement, 'replaces'>[],
  converted: readonly (Pick<ConvertedMap, 'id' | 'folder'> & {
    readonly documents: { readonly meta: Pick<MetaDocument, 'title'> };
  })[],
  joined: ReadonlyMap<string, Pick<SubMapPlace, 'mapId'>>,
  fixes: {
    readonly corrections: readonly Pick<SourceCorrection, 'id' | 'file' | 'format'>[];
    readonly mapStrings: readonly Pick<StringCorrection, 'lang' | 'scope' | 'id' | 'to'>[];
  },
): void {
  const replaced = new Set(replacements.map((replacement) => replacement.replaces));
  const originals = converted.filter((map) => replaced.has(joined.get(map.id)?.mapId ?? map.id));
  const folders = originals.map((map) => `${map.folder.toLowerCase()}/`);
  const titles = new Map(
    originals.map((map) => [map.id, new Set(Object.values(map.documents.meta.title))] as const),
  );
  const files = fixes.corrections
    .filter(({ file, format }) => {
      const path = file.toLowerCase();
      return (
        (path.endsWith(BRIEFINGS_FILE) || format === MAP_DAT_FORMAT) &&
        folders.some((folder) => path.startsWith(folder))
      );
    })
    .map((correction) => `correction ${correction.id}`);
  const strings = fixes.mapStrings
    .filter(({ scope, to }) => titles.get(scope)?.has(to) === false)
    .map(({ scope, lang, id }) => `map string correction ${scope} ${lang} ${id}`);
  const unread = [...files, ...strings];
  if (unread.length > 0)
    throw new Error(
      `fixes of replaced maps' originals are never read, as the fixed copy carries that text and ` +
        `terrain; delete them: ${unread.join(', ')}`,
    );
}
