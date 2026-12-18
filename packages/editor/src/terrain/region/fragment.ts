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
import {
  EDITOR_FORMAT,
  type MapContent,
  type MapModel,
  NO_OWNER,
  openMapModel,
  placeOfCells,
  type Region,
} from '../../model/index.js';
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

/** The cells of its carrier a fragment of `region`'s shape covers: a first row half a cell east lies on
 *  the carrier's second row, as only an odd row of a map sits so. */
function carrierCells(region: Region): CellBox {
  return {
    minCol: 0,
    maxCol: region.columns - 1,
    minRow: region.shift,
    maxRow: region.shift + region.rows - 1,
  };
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
 * region's cells and nothing more, the region pasted on it whole, with the seats its units belong to,
 * and an editor document that names the cells it covers. A unit or wall of a seat `maker.seats` lacks
 * stays behind, and the units lose what a paste leaves out. The transition rule answers at the
 * carrier's edge as at the edge of any map, so the overlays within its reach of the region's border are
 * the rule's. Refused as a paste of the region is.
 */
export function fragmentMap(
  region: Region,
  rules: GroundRules,
  maker: FragmentMaker,
): MapModel | { readonly refused: RegionRefusal } {
  const { id } = maker.stamp;
  const cells = carrierCells(region);
  const ground = region.names.materials[region.vertices.materials[0] ?? 0] ?? '';
  const scope = carrierScope({ map: id }, { width: region.columns, height: cells.maxRow + 1 }, ground, rules);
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
    editor: {
      editorFormat: EDITOR_FORMAT,
      kind: CARRIER_KIND,
      ending: { choice: 'ownRules' },
      intended: [],
      fragment: {
        cell: cells.minRow * region.columns + cells.minCol,
        width: region.columns,
        height: region.rows,
      },
    },
    main: { ...scope, script: { ...scope.script, seats: carrierSeats(region, maker.seats) } },
    subMaps: new Map(),
  });
  const edit = planRegionEdit(
    model,
    null,
    { region, from: null, to: placeOfCells(cells), objects: true },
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

/** The fragment `map` carries, copied off the cells its editor document names; null for a map that
 *  names none, or cells it does not hold. */
export function fragmentRegion(map: MapContent, rules: GroundRules): Region | null {
  const { fragment } = map.editor;
  if (fragment === undefined) return null;
  const { width, height } = map.main.terrain;
  const minCol = fragment.cell % width;
  const minRow = Math.floor(fragment.cell / width);
  const cells = {
    minCol,
    maxCol: minCol + fragment.width - 1,
    minRow,
    maxRow: minRow + fragment.height - 1,
  };
  if (cells.maxCol >= width || cells.maxRow >= height) return null;
  return copyRegion(map.main, cells, rules);
}
