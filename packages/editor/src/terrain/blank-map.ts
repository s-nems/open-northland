import type { Language, SubMapId } from '@open-northland/data';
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
  TextsDocument,
} from '@open-northland/map-format';
import { LISTINGS_OF_KIND } from '../io/copy.js';
import type { CopyStamp } from '../io/index.js';
import {
  type CellSize,
  EDITOR_FORMAT,
  type EditableMeta,
  type EditorDocument,
  sideRefusal,
} from '../model/index.js';
import { EMPTY_LOBBY, type MapKind } from '../players/control.js';
import type { GroundRules } from './ground-rules.js';
import { ruledTransitions } from './transition-bake.js';
import { triangleRankA, triangleRankB } from './triangles.js';

/** Who makes a new map: its identity, the language every text of it must carry, and its kind. */
export interface BlankMapMaker {
  readonly stamp: CopyStamp & { readonly title: MetaDocument['title'] };
  readonly language: Language;
  readonly kind: MapKind;
}

/** The ending each kind of new map starts with. */
const KIND_ENDING: Readonly<Record<MapKind, EditorDocument['ending']['choice']>> = {
  skirmish: 'eliminate',
  scenario: 'ownRules',
};

/** The first folder of a new script (MAP-FORMAT.md "Script document"). */
const FIRST_FOLDER = 'f1';

/** The ground a new map starts with: the materials `names` and, cell by cell row by row, the index
 *  into `names` of the one the cell holds. */
export interface GroundPlan {
  readonly size: CellSize;
  readonly names: readonly string[];
  readonly cells: Uint8Array;
}

/** The most materials a plan names: a cell holds its index in a byte. */
const MOST_PLAN_GROUNDS = 0x100;

/** The plan of `size` cells all of `ground`. Throws a RangeError for a side `sideRefusal` refuses,
 *  before it allocates the cells. */
function uniformPlan(size: CellSize, ground: string): GroundPlan {
  refuseSides(size);
  return { size, names: [ground], cells: new Uint8Array(size.width * size.height) };
}

function refuseSides(size: CellSize): void {
  for (const side of [size.width, size.height]) {
    const refused = sideRefusal(side);
    if (refused !== null) throw new RangeError(`blank map: a side of ${side} cells is refused (${refused})`);
  }
}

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
): MapDocuments & { readonly meta: EditableMeta; readonly editor: EditorDocument } {
  return plannedMap(uniformPlan(size, ground), rules, maker);
}

/** A new map of the ground `plan` lays, with the defaults of {@link blankMap}; its main map is a
 *  {@link plannedScope}. Throws as that does. */
export function plannedMap(
  plan: GroundPlan,
  rules: GroundRules,
  maker: BlankMapMaker,
): MapDocuments & { readonly meta: EditableMeta; readonly editor: EditorDocument } {
  const { id } = maker.stamp;
  const header = (document: MapDocumentKind): Header => ({ document, format: MAP_FORMAT_VERSION, map: id });
  const main = plannedScope({ map: id }, plan, rules);
  return {
    meta: {
      ...MetaDocument.parse({
        header: header('meta'),
        identity: { revision: 1, created: maker.stamp.made, saved: maker.stamp.made },
        title: maker.stamp.title,
        language: maker.language,
        checkedAgainst: { pack: maker.stamp.pack },
        origin: { kind: 'editor' },
        listing: { types: [...LISTINGS_OF_KIND[maker.kind]] },
        subMaps: [],
        assets: [],
      }),
      language: maker.language,
    },
    editor: {
      editorFormat: EDITOR_FORMAT,
      kind: maker.kind,
      ending: { choice: KIND_ENDING[maker.kind] },
      intended: [],
    },
    main:
      maker.kind === 'skirmish'
        ? { ...main, script: ScriptDocument.parse({ ...main.script, lobby: EMPTY_LOBBY }) }
        : main,
    subMaps: new Map(),
  };
}

/** Whose documents a blank scope's headers name: the map, and the sub-map for a sub-map's. */
interface BlankScopePlace {
  readonly map: MapId;
  readonly subMap?: SubMapId;
}

/** The four documents of a blank main map or sub-map of `size` cells all of `ground`, a
 *  {@link plannedScope}, where no transition lies. Throws as that does. */
export function blankScope(
  place: BlankScopePlace,
  size: CellSize,
  ground: string,
  rules: GroundRules,
): MapScope {
  return plannedScope(place, uniformPlan(size, ground), rules);
}

/**
 * The four documents of a new main map or sub-map of the ground `plan` lays, a {@link scopeOfPlan}.
 * Throws a RangeError for a side `sideRefusal` refuses, a material no tool paints, more than
 * {@link MOST_PLAN_GROUNDS} names, or cells that do not cover the size with indexes into `names`.
 */
function plannedScope(place: BlankScopePlace, plan: GroundPlan, rules: GroundRules): MapScope {
  refuseSides(plan.size);
  for (const ground of plan.names) {
    const material = rules.materials.find(({ name }) => name === ground);
    if (material?.tool == null) throw new RangeError(`blank map: no tool paints ${ground}`);
  }
  return scopeOfPlan(place, plan, rules);
}

/**
 * The four documents of a scope that only carries a saved fragment: `size` cells all of `ground`, a
 * {@link scopeOfPlan} of any side the format takes and of any material, one no tool paints too.
 */
export function carrierScope(
  place: BlankScopePlace,
  size: CellSize,
  ground: string,
  rules: GroundRules,
): MapScope {
  return scopeOfPlan(
    place,
    { size, names: [ground], cells: new Uint8Array(size.width * size.height) },
    rules,
  );
}

/**
 * The four documents of a scope of the ground `plan` lays (MAP-FORMAT.md "Terrain document"): each
 * vertex holds its cell's material and each triangle the pattern of the lowest-priority material among
 * its corners, with the transition rule's overlays where grounds meet, as a fill of the whole map with
 * each material leaves them; it stands flat at height 0, untinted, with nothing on it. Its script holds
 * no seat and one empty folder, its texts and briefing nothing. Throws a RangeError for no name or more
 * than {@link MOST_PLAN_GROUNDS}, or cells that do not cover the size with indexes into `names`. It
 * costs a few passes over the cells.
 */
function scopeOfPlan(place: BlankScopePlace, plan: GroundPlan, rules: GroundRules): MapScope {
  if (plan.names.length === 0 || plan.names.length > MOST_PLAN_GROUNDS)
    throw new RangeError(`blank map: a plan of ${plan.names.length} grounds`);
  if (plan.cells.length !== plan.size.width * plan.size.height)
    throw new RangeError(
      `blank map: ${plan.cells.length} planned cells for ${plan.size.width} x ${plan.size.height}`,
    );
  const owner = { map: place.map, ...(place.subMap === undefined ? {} : { subMap: place.subMap }) };
  const header = (document: MapDocumentKind): Header => ({ document, format: MAP_FORMAT_VERSION, ...owner });
  return {
    terrain: plannedTerrain({ document: 'terrain', format: MAP_FORMAT_VERSION, ...owner }, plan, rules),
    script: ScriptDocument.parse({
      header: header('script'),
      seats: [],
      victory: [],
      relations: [],
      relationFlags: [],
      start: { papers: [], bans: [], weather: [] },
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      folders: [{ id: FIRST_FOLDER, rules: [] }],
      computer: [],
      units: [],
      families: [],
    }),
    texts: TextsDocument.parse({ header: header('texts'), texts: {} }),
    briefing: BriefingDocument.parse({ header: header('briefing'), pages: [] }),
  };
}

/** The terrain of {@link plannedScope}. Throws a RangeError for a cell whose index `plan.names` lacks. */
function plannedTerrain(
  header: DecodedTerrain['header'],
  plan: GroundPlan,
  rules: GroundRules,
): DecodedTerrain {
  const { width, height } = plan.size;
  const ranks = plan.names.map((name) => rules.rankOf(name));
  const cells = width * height;
  for (let cell = 0; cell < cells; cell++) {
    if ((plan.cells[cell] ?? 0) >= ranks.length)
      throw new RangeError(`blank map: cell ${cell} names no planned ground`);
  }
  const patterns: string[] = [];
  const indexOf = new Map<string, number>();
  const patternOf = (rank: number, column: number, row: number): number => {
    const name = rules.patternAt(rank, column, row);
    let index = indexOf.get(name);
    if (index === undefined) {
      index = patterns.push(name) - 1;
      indexOf.set(name, index);
    }
    return index;
  };
  const a = new Uint16Array(cells);
  const b = new Uint16Array(cells);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const rankA = triangleRankA(plan.cells, ranks, width, height, column, row);
      const rankB = triangleRankB(plan.cells, ranks, width, height, column, row);
      a[cell] = patternOf(rankA, column, row);
      b[cell] = rankB === rankA ? (a[cell] ?? 0) : patternOf(rankB, column, row);
    }
  }
  const ground = { names: patterns, a, b };
  const none = new Uint32Array(0);
  return {
    header,
    width,
    height,
    materials: { names: [...plan.names], cells: Uint16Array.from(plan.cells) },
    ground,
    transitions:
      plan.names.length === 1
        ? {
            names: [],
            layers: [
              { a: new Uint16Array(cells), b: new Uint16Array(cells) },
              { a: new Uint16Array(cells), b: new Uint16Array(cells) },
            ],
          }
        : ruledTransitions(width, height, ground, rules.transitions),
    elevation: new Uint8Array(cells),
    shade: { cells: none, values: new Uint8Array(0) },
    roughness: { nodes: none, values: new Uint8Array(0) },
    roads: { nodes: none },
    objects: {
      names: [],
      nodes: none,
      types: new Uint16Array(0),
      levels: new Uint8Array(0),
      owners: { nodes: none, seats: new Uint8Array(0) },
      chests: [],
    },
    fish: [],
    picks: { transitions: none },
  };
}
