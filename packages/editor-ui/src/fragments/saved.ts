import type { CopyStamp } from '@open-northland/editor/io';
import { openMapModel, type Region } from '@open-northland/editor/model';
import {
  type FragmentMaker,
  fragmentMap,
  fragmentRegion,
  fragmentTexts,
  type GroundRules,
  type RegionRefusal,
} from '@open-northland/editor/terrain';
import {
  MAP_DOCUMENT_SUFFIXES,
  MAX_TITLE_CHARS,
  type MapContentNames,
  type MapFileSuffix,
  MetaDocument,
  storedMapOf,
  validateMap,
  writeMapDocument,
} from '@open-northland/map-format';
import { mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import type { FragmentEntry } from './store.js';

/** A fragment's name as the map that carries it takes it for its title: its ends trimmed, cut to the
 *  longest title, `fallback` for an empty one. */
export function fragmentName(typed: string, fallback: string): string {
  const name = typed.trim().slice(0, MAX_TITLE_CHARS).trim();
  return name === '' ? fallback : name;
}

const zipOf = (id: string, texts: ReadonlyMap<MapFileSuffix, string>): Uint8Array<ArrayBuffer> => {
  const encoder = new TextEncoder();
  return mapZip(id, new Map([...texts].map(([suffix, text]) => [suffix, encoder.encode(text)])));
};

/** Who saves a fragment, and under which name. */
export interface FragmentSave extends Pick<FragmentMaker, 'language' | 'seats'> {
  readonly name: string;
  readonly stamp: CopyStamp;
  readonly rules: GroundRules;
}

/**
 * `region` as a fragment to store: the zip of the map that carries it (`fragmentMap`), titled `name` in
 * the saver's language, and the entry a list shows. Refused as a paste of the region is.
 */
export function savedFragment(
  region: Region,
  save: FragmentSave,
):
  | { readonly entry: FragmentEntry; readonly zip: Uint8Array<ArrayBuffer> }
  | { readonly refused: RegionRefusal } {
  const stamp = { ...save.stamp, title: { [save.language]: save.name } };
  const carrier = fragmentMap(region, save.rules, { stamp, language: save.language, seats: save.seats });
  if ('refused' in carrier) return carrier;
  const zip = zipOf(stamp.id, fragmentTexts(carrier, stamp));
  return {
    zip,
    entry: {
      id: stamp.id,
      name: save.name,
      columns: region.columns,
      rows: region.rows,
      madeAt: Date.parse(stamp.made.at),
      size: zip.byteLength,
    },
  };
}

/** A fragment read from its zip: the id of the map that carries it, its name and the region. */
export interface ReadFragment {
  readonly id: string;
  readonly name: string;
  readonly region: Region;
  /** The seats of the map that carries it, which its units belong to. */
  readonly seats: FragmentMaker['seats'];
}

/**
 * The fragment `zip` holds, read as hostile input and against the running content's names, an older
 * map format lifted: the main map of the zip's map, whole. Null for a zip of no map or of a map this
 * build does not read.
 */
export async function fragmentOfZip(
  zip: Uint8Array,
  rules: GroundRules,
  names: MapContentNames,
): Promise<ReadFragment | null> {
  const files = await readMapZip(zip);
  if (!files.ok) return null;
  const { map } = validateMap({ copy: 'whole', ...storedMapOf(files.texts), assets: files.assets }, names);
  if (map === null) return null;
  try {
    const model = openMapModel(map);
    const region = fragmentRegion(model, rules);
    return {
      id: files.mapId,
      name: map.meta.title[map.meta.language] ?? '',
      region,
      seats: model.main.script.seats,
    };
  } catch {
    // A map in a language the editor does not know opens in no model.
    return null;
  }
}

/** `zip`, a fragment's, with the map that carries it titled `name` in its own language; null for a zip
 *  whose meta document does not read. Every other file stays byte for byte. */
export async function renamedFragmentZip(
  zip: Uint8Array,
  name: string,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const files = await readMapZip(zip);
  if (!files.ok) return null;
  const suffix = MAP_DOCUMENT_SUFFIXES.meta;
  let meta: MetaDocument;
  try {
    meta = MetaDocument.parse(JSON.parse(files.texts.get(suffix) ?? ''));
  } catch {
    return null;
  }
  const renamed = writeMapDocument(MetaDocument, {
    ...meta,
    title: { ...meta.title, [meta.language]: name },
  });
  return zipOf(files.mapId, new Map([...files.texts, [suffix, renamed]]));
}
