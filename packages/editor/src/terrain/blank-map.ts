import type { Language } from '@open-northland/data';
import {
  BriefingDocument,
  type DecodedTerrain,
  type Header,
  MAP_FORMAT_VERSION,
  type MapDocumentKind,
  type MapDocuments,
  type MapId,
  type MapScope,
  MetaDocument,
  ScriptDocument,
  StringsDocument,
  type SubMapId,
} from '@open-northland/data/map-format';
import { LISTINGS_OF_KIND } from '../io/copy.js';
import type { CopyStamp } from '../io/index.js';
import { type CellSize, sideRefusal } from '../model/index.js';
import { EMPTY_LOBBY, type MapKind } from '../players/control.js';
import type { GroundRules } from './ground-rules.js';

/** Who makes a new map: its identity, the language every text of it must carry, and its kind. */
export interface BlankMapMaker {
  readonly stamp: CopyStamp & { readonly title: MetaDocument['title'] };
  readonly language: Language;
  readonly kind: MapKind;
}

/** The ending each kind of new map starts with (MAP-FORMAT.md "Meta document"). */
const KIND_ENDING: Readonly<Record<MapKind, MetaDocument['ending']['choice']>> = {
  skirmish: 'eliminate',
  scenario: 'ownRules',
};

/** The first folder of a new script (MAP-FORMAT.md "Script document"). */
const FIRST_FOLDER = 'f1';

/**
 * A new map of `size` cells and one ground, its main map a {@link blankScope}. Its kind writes
 * MAP-FORMAT.md's defaults: a skirmish an empty lobby table, „Ostatni na mapie” and both user lists; a
 * scenario „Własne reguły” and the single-player list. Throws as {@link blankScope} does.
 */
export function blankMap(
  size: CellSize,
  ground: string,
  rules: GroundRules,
  maker: BlankMapMaker,
): MapDocuments {
  const { id } = maker.stamp;
  const header = (document: MapDocumentKind): Header => ({ document, format: MAP_FORMAT_VERSION, map: id });
  const main = blankScope({ map: id }, size, ground, rules);
  return {
    meta: MetaDocument.parse({
      header: header('meta'),
      identity: { id, revision: 1, created: maker.stamp.made, saved: maker.stamp.made },
      title: maker.stamp.title,
      language: maker.language,
      kind: maker.kind,
      ending: { choice: KIND_ENDING[maker.kind] },
      checkedAgainst: { pack: maker.stamp.pack },
      origin: { kind: 'editor' },
      listing: { types: [...LISTINGS_OF_KIND[maker.kind]] },
      subMaps: [],
      assets: [],
      intended: [],
    }),
    main:
      maker.kind === 'skirmish'
        ? { ...main, script: ScriptDocument.parse({ ...main.script, lobby: EMPTY_LOBBY }) }
        : main,
    subMaps: new Map(),
  };
}

/** Whose documents a blank scope's headers name: the map, and the sub-map for a sub-map's. */
export interface BlankScopePlace {
  readonly map: MapId;
  readonly subMap?: SubMapId;
}

/**
 * The four documents of a blank main map or sub-map of `size` cells (MAP-FORMAT.md "Terrain document"):
 * every vertex holds the material `ground` and both triangles of each cell its pattern there, as a
 * stroke bakes it, so no transition lies anywhere; it stands flat at height 0, untinted, with nothing on
 * it. Its script holds no seat and one empty folder, its texts and briefing nothing. Throws a
 * RangeError for a side `sideRefusal` refuses or a ground no tool paints. It costs one pass over the
 * cells.
 */
export function blankScope(
  place: BlankScopePlace,
  size: CellSize,
  ground: string,
  rules: GroundRules,
): MapScope {
  for (const side of [size.width, size.height]) {
    const refused = sideRefusal(side);
    if (refused !== null) throw new RangeError(`blank map: a side of ${side} cells is refused (${refused})`);
  }
  const material = rules.materials.find(({ name }) => name === ground);
  if (material?.tool == null) throw new RangeError(`blank map: no tool paints ${ground}`);
  const owner = { map: place.map, ...(place.subMap === undefined ? {} : { subMap: place.subMap }) };
  const header = (document: MapDocumentKind): Header => ({ document, format: MAP_FORMAT_VERSION, ...owner });
  return {
    terrain: blankTerrain({ document: 'terrain', format: MAP_FORMAT_VERSION, ...owner }, size, rules, ground),
    script: ScriptDocument.parse({
      header: header('script'),
      seats: [],
      relations: [],
      relationLocks: [],
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      units: [],
      families: [],
      start: { papers: [], permissions: [], weather: [] },
      folders: [{ id: FIRST_FOLDER, rules: [] }],
      computer: [],
      modules: {},
      unparsed: [],
    }),
    strings: StringsDocument.parse({ header: header('strings'), texts: {} }),
    briefing: BriefingDocument.parse({ header: header('briefing'), pages: [] }),
  };
}

/** The terrain of {@link blankScope}: the material `ground` everywhere. */
function blankTerrain(
  header: DecodedTerrain['header'],
  { width, height }: CellSize,
  rules: GroundRules,
  ground: string,
): DecodedTerrain {
  const rank = rules.rankOf(ground);
  const cells = width * height;
  const patterns: string[] = [];
  const indexOf = new Map<string, number>();
  const pattern = new Uint16Array(cells);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const name = rules.patternAt(rank, column, row);
      let index = indexOf.get(name);
      if (index === undefined) {
        index = patterns.push(name) - 1;
        indexOf.set(name, index);
      }
      pattern[row * width + column] = index;
    }
  }
  const none = new Uint32Array(0);
  return {
    header,
    width,
    height,
    materials: { names: [ground], cells: new Uint16Array(cells) },
    ground: { patterns, a: pattern, b: pattern.slice() },
    transitions: {
      records: [],
      a1: new Uint16Array(cells),
      b1: new Uint16Array(cells),
      a2: new Uint16Array(cells),
      b2: new Uint16Array(cells),
    },
    elevation: new Uint8Array(cells),
    shade: { cells: none, values: new Uint8Array(0) },
    roughness: { nodes: none, values: new Uint8Array(0) },
    roads: { nodes: none },
    objects: {
      types: [],
      nodes: none,
      type: new Uint16Array(0),
      level: new Uint8Array(0),
      owners: { nodes: none, seats: new Uint8Array(0) },
    },
    fish: [],
    picks: { transitions: none },
  };
}
