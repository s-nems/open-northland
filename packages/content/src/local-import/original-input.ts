import { HOIX_MARKER } from '@open-northland/formats/mapdat/container';
import { MAP_ID_LENGTH, MapId } from '@open-northland/map-format';
import { DEFAULT_ROOT_NAME, MAP_DAT_FILE, mapIdFromFolderName } from '@open-northland/map-import/input';
import type { LocalMapInput } from './input.js';
import { pickedBytes } from './picked-bytes.js';

/** The bytes a `map.dat` opens with: its first chunk's `hoix` marker. */
const MAP_DAT_MARKER_BYTES = 4;

/** What a picked file or folder is to the conversion's entrance: the input the conversion reads,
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
  const head = new DataView((await pickedBytes(input.file.slice(0, MAP_DAT_MARKER_BYTES))).buffer);
  if (head.byteLength < MAP_DAT_MARKER_BYTES || head.getUint32(0, true) !== HOIX_MARKER)
    return { input, lone: false };
  const files = [{ path: MAP_DAT_FILE, file: input.file }];
  return { input: { kind: 'folder', name: DEFAULT_ROOT_NAME, files }, lone: true };
}
