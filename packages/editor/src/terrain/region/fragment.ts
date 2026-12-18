import type { Language } from '@open-northland/data';
import {
  type Header,
  MAP_FORMAT_VERSION,
  type MapFileSuffix,
  MetaDocument,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import { createHistory } from '../../history/index.js';
import { LISTINGS_OF_KIND } from '../../io/copy.js';
import { type CopyStamp, storedTexts } from '../../io/index.js';
import { newMapDocuments } from '../../io/save-documents.js';
import { type MapContent, type MapModel, NO_OWNER, openMapModel, type Region } from '../../model/index.js';
import { carrierScope } from '../blank-map.js';
import type { GroundRules } from '../ground-rules.js';
import { copyRegion } from './copy.js';
import { commitRegionEdit, planRegionEdit, type RegionRefusal } from './plan.js';

type SeatEntry = ScriptDocument['seats'][number];

/** Who saves a fragment: the identity and name of the map that carries it, the language that map
 *  takes, and the roster the fragment's units and walls were copied under. */
export interface FragmentMaker {
  readonly stamp: CopyStamp & { readonly title: MetaDocument['title'] };
  readonly language: Language;
  readonly seats: readonly SeatEntry[];
}

/** The kind of map a fragment is carried by: one the menus list for a single player only. */
const CARRIER_KIND = 'scenario';

/** The cells a fragment of the selection `cells` takes: the selection, begun a row higher where it
 *  begins on an odd row. A map's first row is even, so only such a region is a map from its first cell
 *  to its last. */
export function fragmentCells(cells: CellBox): CellBox {
  return { ...cells, minRow: cells.minRow - (cells.minRow & 1) };
}

/** The roster rows of `seats` that `region` has a unit or a wall of, each without its names: the
 *  carrier holds no text. */
function carrierSeats(region: Region, seats: readonly SeatEntry[]): SeatEntry[] {
  const used = new Set<number>();
  for (const { unit } of region.units) if (unit.seat !== 'wild') used.add(unit.seat);
  for (const owner of region.nodes.objects.owner) if (owner !== NO_OWNER) used.add(owner);
  return seats
    .filter(({ seat }) => used.has(seat))
    .map(({ seat, control, tribe, color }) => ({ seat, control, tribe, color }));
}

/**
 * `region` as a map of its own, which a store keeps and a file carries as any map: a map of the
 * region's cells and nothing more, the region pasted on it whole, with the seats its units belong to.
 * A unit or wall of a seat `maker.seats` lacks stays behind, and the units lose what a paste leaves
 * out. The transition rule answers at the carrier's edge as at the edge of any map, so the overlays
 * within its reach of the region's border are the rule's. Refused as a paste of the region is. Throws
 * a RangeError for a region whose first row sits half a cell east ({@link fragmentCells}).
 */
export function fragmentMap(
  region: Region,
  rules: GroundRules,
  maker: FragmentMaker,
): MapModel | { readonly refused: RegionRefusal } {
  if (region.shift !== 0) throw new RangeError('fragment: its first row is no first row of a map');
  const { id } = maker.stamp;
  const ground = region.names.materials[region.vertices.materials[0] ?? 0] ?? '';
  const scope = carrierScope({ map: id }, { width: region.columns, height: region.rows }, ground, rules);
  const header: Header = { document: 'meta', format: MAP_FORMAT_VERSION, map: id };
  const model = openMapModel({
    meta: MetaDocument.parse({
      header,
      identity: { revision: 1, created: maker.stamp.made, saved: maker.stamp.made },
      title: maker.stamp.title,
      language: maker.language,
      checkedAgainst: { pack: maker.stamp.pack },
      origin: { kind: 'editor' },
      listing: { types: [...LISTINGS_OF_KIND[CARRIER_KIND]] },
      subMaps: [],
      assets: [],
    }),
    main: { ...scope, script: { ...scope.script, seats: carrierSeats(region, maker.seats) } },
    subMaps: new Map(),
  });
  const edit = planRegionEdit(
    model,
    null,
    { region, from: null, to: { u: 0, v: 0 }, objects: true },
    rules,
    // The carrier holds no unit the paste could put out of the way, so no start is asked about.
    () => false,
  );
  if ('refused' in edit) return edit;
  commitRegionEdit(model, createHistory(), rules, edit);
  return model;
}

/** The files a store keeps of `carrier`, a {@link fragmentMap}, by the suffix each is stored under:
 *  every document of the map and the editor's, as its first save writes them. */
export function fragmentTexts(carrier: MapModel, stamp: CopyStamp): Map<MapFileSuffix, string> {
  return storedTexts(newMapDocuments(carrier, stamp.made).stored);
}

/** The fragment `map` is: its main map from its first cell to its last, copied as a region. Any map
 *  reads so, one a fragment was saved as or not. */
export function fragmentRegion(map: MapContent, rules: GroundRules): Region {
  const { width, height } = map.main.terrain;
  return copyRegion(map.main, { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 }, rules);
}
