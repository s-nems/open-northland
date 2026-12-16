import type { ConversionNotes } from '@open-northland/editor/check';
import type { CopyStamp } from '@open-northland/editor/io';
import { HOIX_MARKER } from '@open-northland/formats/mapdat/container';
import { MAP_ID_LENGTH, MapId, type MetaDocument } from '@open-northland/map-format';
import {
  DEFAULT_ROOT_NAME,
  MAP_DAT_FILE,
  MapImportError,
  mapIdFromFolderName,
} from '@open-northland/map-import/input';
import type { LocalImportOptions } from '../../content/local-import/client.js';
import type { PreparedLocalImport } from '../../content/local-import/convert.js';
import type { LocalMapInput } from '../../content/local-import/input.js';
import type { ConvertedOutcome } from '../library/client.js';
import type { ConvertedFiles, ImportedMap, ImportFailure } from '../library/protocol.js';

/** The bytes a `map.dat` opens with: its first chunk's `hoix` marker. */
const MAP_DAT_MARKER_BYTES = 4;

/** What a picked file or folder is to the original-format entrance: the input the conversion reads,
 *  and whether it is a lone `map.dat`, which converts as a folder holding nothing else. */
export interface OriginalInput {
  readonly input: LocalMapInput;
  readonly lone: boolean;
}

/** The name a picked folder converts under, which the id of a map at its top is slugged from: its own
 *  where that slugs to an id, else its slug cut to an id's length, else the importer's stand-in. */
function folderName(name: string): string {
  const slug = mapIdFromFolderName(name);
  if (MapId.safeParse(slug).success) return name;
  const cut = slug.slice(0, MAP_ID_LENGTH);
  return cut === '' ? DEFAULT_ROOT_NAME : cut;
}

/** `input` as the conversion reads it: a file that opens as a `map.dat` becomes a folder of it alone
 *  under the importer's stand-in name, a folder takes a name it converts under, and an archive stays
 *  as it was picked; so the name of a lone file or a folder never refuses its map. */
export async function originalInput(input: LocalMapInput): Promise<OriginalInput> {
  if (input.kind === 'folder') return { input: { ...input, name: folderName(input.name) }, lone: false };
  if (input.file.size < MAP_DAT_MARKER_BYTES) return { input, lone: false };
  const head = new DataView(await input.file.slice(0, MAP_DAT_MARKER_BYTES).arrayBuffer());
  if (head.byteLength < MAP_DAT_MARKER_BYTES || head.getUint32(0, true) !== HOIX_MARKER)
    return { input, lone: false };
  const files = [{ path: MAP_DAT_FILE, file: input.file }];
  return { input: { kind: 'folder', name: DEFAULT_ROOT_NAME, files }, lone: true };
}

/** One map of a picked file or folder as it ended: in the library, or not with why. */
export type LoadedMap =
  | { readonly kind: 'stored'; readonly map: ImportedMap; readonly notes: ConversionNotes }
  | { readonly kind: 'notStored'; readonly folder: string; readonly failure: ImportFailure }
  /** A map folder whose map the conversion could not read. */
  | { readonly kind: 'unconverted'; readonly folder: string };

/** How loading an original-format map ended. */
export type OriginalLoad =
  /** The file or folder held one map, now in the library. */
  | { readonly kind: 'one'; readonly map: ImportedMap; readonly notes: ConversionNotes }
  /** It held several, each listed; those the author left out are not. */
  | { readonly kind: 'several'; readonly maps: readonly LoadedMap[] }
  /** The author chose no map of several. */
  | { readonly kind: 'none' }
  /** It held one map, which the library did not take. */
  | { readonly kind: 'notStored'; readonly failure: ImportFailure };

export interface OriginalLoadDeps {
  /** The game's local import of `input` in its worker. */
  readonly convert: (input: LocalMapInput, options: LocalImportOptions) => Promise<PreparedLocalImport>;
  /** Which of several converted maps go into the library, by their place in `prepared.maps`; an empty
   *  list for none. */
  readonly choose: (prepared: PreparedLocalImport) => Promise<readonly number[]>;
  /** Stores one converted map in the library as the new map `copy`, its title clear of `taken`. */
  readonly store: (
    converted: ConvertedFiles,
    copy: CopyStamp,
    taken: readonly MetaDocument['title'][],
  ) => Promise<ConvertedOutcome>;
  /** A new identity for each map stored. */
  readonly copyStamp: () => CopyStamp;
  /** The titles a copy keeps clear of. */
  readonly takenTitles: () => Promise<readonly MetaDocument['title'][]>;
  /** Told once the conversion is done and the library starts to take the maps. */
  readonly saving: () => void;
}

/**
 * Converts `input` with the game's local import and stores each map the author keeps as a new map of
 * the library, the maps' copy titles clear of each other. Nothing is stored until the conversion is
 * done, so a cancel through `options.signal` before then leaves the library as it was; the
 * conversion's refusal is thrown as the game's local import throws it.
 */
export async function loadOriginal(
  input: LocalMapInput,
  deps: OriginalLoadDeps,
  options: LocalImportOptions,
): Promise<OriginalLoad> {
  const prepared = await deps.convert(input, options);
  options.signal?.throwIfAborted();
  // A map of the editor has no converted source: the library's own file reader takes it instead.
  if (prepared.source === null) throw new MapImportError('no-map', 'the file holds an editor map');
  const chosen = prepared.maps.length > 1 ? await deps.choose(prepared) : prepared.maps.map((_, at) => at);
  if (chosen.length === 0) return { kind: 'none' };
  deps.saving();
  const taken = [...(await deps.takenTitles())];
  const loaded: LoadedMap[] = [];
  for (const at of chosen) {
    const map = prepared.maps[at];
    const report = prepared.scriptReports[at];
    if (map === undefined || report === undefined) continue;
    const converted = { mapId: map.record.mapId, files: map.files, report };
    const outcome = await deps.store(converted, deps.copyStamp(), taken);
    const folder = prepared.source?.record.maps[at]?.folder ?? map.record.mapId;
    if (outcome.imported) {
      taken.push(outcome.map.title);
      loaded.push({ kind: 'stored', map: outcome.map, notes: outcome.notes });
    } else loaded.push({ kind: 'notStored', folder, failure: outcome.failure });
  }
  const [only] = loaded;
  if (prepared.maps.length === 1 && prepared.skipped.length === 0 && only !== undefined) {
    if (only.kind === 'stored') return { kind: 'one', map: only.map, notes: only.notes };
    if (only.kind === 'notStored') return { kind: 'notStored', failure: only.failure };
  }
  return {
    kind: 'several',
    maps: [...loaded, ...prepared.skipped.map((folder) => ({ kind: 'unconverted' as const, folder }))],
  };
}
